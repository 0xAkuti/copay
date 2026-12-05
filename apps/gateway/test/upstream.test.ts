import { describe, expect, it } from "vitest";
import { Catalog, buildRequest, freshnessFor, isShareable, slugFor } from "../src/upstream.ts";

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
    const n = await c.ingestBazaar("https://fac.example.com/", { network: "hedera:testnet", usdcAsset: "0.0.429274", maxCost: 250_000n, fetcher });
    expect(calls).toHaveLength(2);
    expect(n).toBe(120);
    const r = c.get("svc0-price")!;
    expect(r).toMatchObject({ kind: "x402", cost: 3200n, ttlMs: 120_000, defaultMaxAgeMs: 30_000, example: { query: { pair: "HBAR-USDC" } } });
  });

  it("derives slugs, freshness and upstream requests", () => {
    expect(slugFor("https://api.usevouch.fly.dev/v1/price")).toBe("usevouch-price");
    expect(slugFor("https://x.io/v2/pools/:id")).toBe("x-pools-by-id");
    expect(slugFor("https://da2e2808fc5ae0583f5882963ab8665bf80e6d71-8080.dstack.example/snapshot", "One Sealcell Hedera DeFi snapshot (testnet): oracles")).toBe("sealcell-hedera-defi-snapshot");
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
