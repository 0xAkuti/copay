import { describe, expect, it } from "vitest";
import { Catalog, UpstreamPayments, buildRequest, freshnessFor, isShareable, slugFor } from "../src/upstream.ts";

/** USDC 1:1, HBAR at a mutable rate (micro-USD per HBAR; 44_500 = $0.0445). */
function payments(rate: { microsPerHbar: bigint | undefined } = { microsPerHbar: 44_500n }) {
  const pay = new UpstreamPayments(
    [
      { network: "hedera:testnet", asset: "0.0.429274", label: "USDC (0.0.429274)", toUsd: (a) => a, maxAtomic: 250_000n },
      { network: "hedera:testnet", asset: "0.0.0", label: "HBAR", toUsd: (t) => (rate.microsPerHbar ? (t * rate.microsPerHbar) / 100_000_000n : undefined), maxAtomic: 2_000_000_000n },
    ],
    250_000n,
  );
  return { pay, rate };
}

const item = (i: number, o: Partial<{ network: string; asset: string; amount: string; url: string; desc: string }> = {}) => ({
  resource: o.url ?? `https://svc${i}.example.com/v1/price`,
  description: o.desc ?? `Price feed ${i}`,
  accepts: [{ scheme: "exact", network: o.network ?? "hedera:testnet", asset: o.asset ?? "0.0.429274", amount: o.amount ?? "3200", payTo: "0.0.1" }],
  extensions: { bazaar: { info: { input: { method: "GET", queryParams: { pair: "HBAR-USDC" } } } } },
});

describe("bazaar ingest", () => {
  it("pages through discovery and keeps only cheap USDC listings on our network", async () => {
    const all = [
      ...Array.from({ length: 120 }, (_, i) => item(i)),
      item(900, { network: "eip155:8453" }),
      item(901, { asset: "0.0.999" }),
      item(902, { amount: "900000" }),
      item(903, { url: "http://insecure.example.com/x" }),
      item(904, { desc: "trapped-demo 1.0.0: one sealed run (0.01 USDC)" }),
      item(905, { desc: "A pack of 10 inference credits" }),
    ];
    const calls: string[] = [];
    const fetcher = async (u: string) => {
      calls.push(u);
      const q = new URL(u).searchParams;
      const off = Number(q.get("offset"));
      const lim = Number(q.get("limit"));
      if (lim > 100) return new Response("limit must not be greater than 100", { status: 400 });
      return Response.json({ items: all.slice(off, off + lim), pagination: { limit: lim, offset: off, total: all.length } });
    };
    const c = new Catalog();
    const n = await c.ingestBazaar("https://fac.example.com/", { pay: payments().pay, fetcher });
    expect(calls).toHaveLength(2);
    expect(n).toBe(120);
    const r = c.get("svc0-price")!;
    // Reusable for 24 h (agents choose freshness within it); prices default to 30 s for agents that don't say.
    expect(r).toMatchObject({ kind: "x402", cost: 3200n, ttlMs: 86_400_000, defaultMaxAgeMs: 30_000, example: { query: { pair: "HBAR-USDC" } } });
  });

  it("caps every resource's reuse window at the catalog's maximum", () => {
    const c = new Catalog([], Date.now, 3_600_000);
    const base = { title: "t", description: "", method: "GET" as const, kind: "x402" as const, cost: 1n, source: "t" };
    c.add({ ...base, id: "long", url: "https://a.io/x", ttlMs: 86_400_000, defaultMaxAgeMs: 7_200_000 });
    c.add({ ...base, id: "short", url: "https://a.io/y", ttlMs: 60_000, defaultMaxAgeMs: 30_000 });
    expect(c.get("long")).toMatchObject({ ttlMs: 3_600_000, defaultMaxAgeMs: 3_600_000 });
    expect(c.get("short")).toMatchObject({ ttlMs: 60_000, defaultMaxAgeMs: 30_000 });
  });

  it("pays in HBAR at the exchange rate when USDC isn't offered, and reprices as the rate moves", async () => {
    const hbar = (amount: string) => ({ scheme: "exact", network: "hedera:testnet", asset: "0.0.0", amount, payTo: "0.0.1" });
    const both = { ...item(1, { url: "https://both.example.com/v1/signal" }), accepts: [hbar("1000000"), item(1).accepts[0]!] };
    const only = { ...item(2, { url: "https://spread.example.com/v1/signal" }), accepts: [hbar("1000000")] };
    const dear = { ...item(3, { url: "https://dear.example.com/v1/report" }), accepts: [hbar("1000000000")] }; // 10 HBAR = $0.445
    const fetcher = async () => Response.json({ items: [both, only, dear], pagination: { limit: 100, offset: 0, total: 3 } });
    const { pay, rate } = payments();
    expect(pay.summary()).toBe("USDC (0.0.429274) or HBAR on hedera:testnet");
    const c = new Catalog();
    expect(await c.ingestBazaar("https://fac.example.com/", { pay, fetcher })).toBe(2);
    expect(c.get("both-signal")).toMatchObject({ cost: 3200n, upstreamAsset: "0.0.429274", upstreamAmount: "3200" }); // USDC preferred
    expect(c.get("spread-signal")).toMatchObject({ cost: 445n, upstreamAsset: "0.0.0", upstreamAmount: "1000000" }); // 0.01 HBAR
    expect(c.get("dear-report")).toBeUndefined();

    rate.microsPerHbar = 89_000n;
    c.reprice(pay);
    expect(c.get("spread-signal")!.cost).toBe(890n);
    expect(c.get("both-signal")!.cost).toBe(3200n);
    rate.microsPerHbar = undefined; // rate unavailable: keep the last price
    c.reprice(pay);
    expect(c.get("spread-signal")!.cost).toBe(890n);

    // The x402 client policy: payable requirements only, preferred asset first, USD cap at the live rate.
    rate.microsPerHbar = 44_500n;
    const reqs = [hbar("1000000"), { ...hbar("1000000"), network: "hedera:mainnet" }, item(1).accepts[0]!, hbar("1000000000")];
    expect(pay.policy(2, reqs).map((r) => r.asset)).toEqual(["0.0.429274", "0.0.0"]);
    expect(pay.choose([hbar("1000000000")])).toEqual({ reason: "price $0.445 (in HBAR) is above CoPay's cap of $0.25" });
  });

  it("derives slugs, freshness and upstream requests", () => {
    expect(slugFor("https://api.usevouch.fly.dev/v1/price")).toBe("usevouch-price");
    expect(slugFor("https://x.io/v2/pools/:id")).toBe("x-pools-by-id");
    expect(slugFor("https://da2e2808fc5ae0583f5882963ab8665bf80e6d71-8080.dstack.example/snapshot", "One Sealcell Hedera DeFi snapshot (testnet): oracles")).toBe("sealcell-hedera-defi-snapshot");
    expect(slugFor("https://134.209.89.233.sslip.io/report", "Health report on a thin SaucerSwap V2 pool (Hedera testnet)")).toBe("health-report-on-a-thin-saucerswap-v2-pool");
    expect(isShareable("Verified multi-source market price feed")).toBe(true);
    expect(isShareable("video-cut 1.0.0: one prepaid sealed run")).toBe(false);
    expect(isShareable("https://x.io/price")).toBe(false);
    expect(isShareable("One DeepSeek V4.1 Flash request (OpenAI format), sealed, 0.00 MB")).toBe(false);
    expect(isShareable("One Sealcell Hedera DeFi snapshot: oracle prices, signed by a sealed machine")).toBe(true);
    expect(freshnessFor("Sentiment signal", "https://a.b/s").maxAgeMs).toBe(300_000);
    const spec = buildRequest({ id: "r", title: "", description: "", method: "GET", url: "https://x.io/pools/:id", kind: "http", cost: 1n, ttlMs: 1, defaultMaxAgeMs: 1, source: "t" }, { id: "a b", chain: "1" });
    expect(spec).toMatchObject({ url: "https://x.io/pools/a%20b", query: { chain: "1" } });
  });
});
