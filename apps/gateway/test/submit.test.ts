import { describe, expect, it } from "vitest";
import { CoPayEngine } from "@copay/core";
import { encodePaymentRequiredHeader } from "@x402/core/http";
import { createGateway } from "../src/app.ts";
import { Rails } from "../src/payments.ts";
import { Store } from "../src/store.ts";
import { Catalog, Upstream, UpstreamPayments, type Fetcher } from "../src/upstream.ts";

const BASE = "https://copay.test";
const pay = new UpstreamPayments(
  [
    { network: "hedera:testnet", asset: "0.0.429274", label: "USDC (0.0.429274)", toUsd: (a) => a, maxAtomic: 250_000n },
    { network: "hedera:testnet", asset: "0.0.0", label: "HBAR", toUsd: (t) => (t * 44_500n) / 100_000_000n, maxAtomic: 2_000_000_000n },
  ],
  250_000n,
);

/** A provider's x402 endpoint, answering unpaid requests with its payment terms. */
function provider(o: { status?: number; network?: string; asset?: string; amount?: string; description?: string } = {}): Fetcher & { calls: string[] } {
  const calls: string[] = [];
  const f = (async (url: string) => {
    calls.push(url);
    if ((o.status ?? 402) !== 402) return Response.json({ free: true }, { status: o.status });
    const pr = {
      x402Version: 2,
      error: "payment_required",
      resource: { url, description: o.description ?? "Hourly HBAR funding-rate signal for perps traders", mimeType: "application/json" },
      accepts: [{ scheme: "exact", network: o.network ?? "hedera:testnet", asset: o.asset ?? "0.0.429274", amount: o.amount ?? "8000", payTo: "0.0.1234", maxTimeoutSeconds: 60, extra: {} }],
    };
    return Response.json(pr, { status: 402, headers: { "payment-required": encodePaymentRequiredHeader(pr as never) } });
  }) as Fetcher & { calls: string[] };
  f.calls = calls;
  return f;
}

function gateway(probe: Fetcher, store?: Store) {
  const noFetch = (async () => new Response("unused")) as unknown as typeof fetch;
  const catalog = new Catalog();
  const gw = createGateway({
    engine: new CoPayEngine(),
    rails: new Rails([]),
    catalog,
    upstream: new Upstream(noFetch, noFetch),
    settlements: new Map(),
    publicUrl: BASE,
    store,
    submissions: { pay, probe, maxPerHour: 3 },
  });
  const submit = (body: unknown) => gw.app.request(`${BASE}/v1/upstreams`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { gw, catalog, submit };
}

describe("add your endpoint (POST /v1/upstreams)", () => {
  it("probes the 402, lists the endpoint at once and keeps it across restarts", async () => {
    const store = new Store(":memory:");
    const p = provider();
    const { catalog, submit } = gateway(p, store);
    const r = await submit({ url: "https://signals.example.com/v1/funding?asset=HBAR", ttlSeconds: 300 });
    expect(r.status).toBe(201);
    const body = (await r.json()) as { listed: boolean; resource: Record<string, unknown> };
    expect(body).toMatchObject({ listed: true, resource: { id: "signals-funding", endpoint: `${BASE}/v1/r/signals-funding`, upstreamPriceUsd: "0.008", buyNowPriceUsd: "0.0092", ttlSeconds: 300, example: { query: { asset: "HBAR" } } } });
    expect(p.calls).toEqual(["https://signals.example.com/v1/funding?asset=HBAR"]);
    expect(catalog.get("signals-funding")).toMatchObject({ url: "https://signals.example.com/v1/funding", source: "submitted", cost: 8000n });

    expect(await (await submit({ url: "https://signals.example.com/v1/funding" })).json()).toMatchObject({ listed: true, already: true });
    expect(p.calls).toHaveLength(1);

    const again = gateway(provider(), store); // restart over the same database
    expect(again.catalog.get("signals-funding")).toMatchObject({ cost: 8000n, ttlMs: 300_000 });
  });

  it("lists an endpoint priced in HBAR at its USD value", async () => {
    const { catalog, submit } = gateway(provider({ asset: "0.0.0", amount: "50000000" })); // 0.5 HBAR
    const r = await submit({ url: "https://pools.example.com/report?pool=0xabc" });
    expect(r.status).toBe(201);
    expect(await r.json()).toMatchObject({ resource: { upstreamPriceUsd: "0.02225", upstreamPaidIn: "HBAR" } });
    expect(catalog.get("pools-report")).toMatchObject({ cost: 22_250n, upstreamNetwork: "hedera:testnet", upstreamAsset: "0.0.0", upstreamAmount: "50000000" });
  });

  it("explains why an endpoint can't be listed, and lists nothing on a dry run", async () => {
    const cases: Array<[Fetcher, RegExp]> = [
      [provider({ network: "eip155:8453" }), /no "exact" payment option CoPay can pay \(USDC \(0\.0\.429274\) on hedera:testnet, HBAR on hedera:testnet\)/],
      [provider({ amount: "900000" }), /above CoPay's cap/],
      [provider({ description: "A pack of 10 prepaid credits" }), /data many agents can share/],
      [provider({ status: 200 }), /expected HTTP 402/],
    ];
    for (const [p, reason] of cases) {
      const { catalog, submit } = gateway(p);
      const r = await submit({ url: "https://api.example.com/x" });
      expect(r.status).toBe(422);
      expect(((await r.json()) as { reason: string }).reason).toMatch(reason);
      expect(catalog.list()).toHaveLength(0);
    }
    const { catalog, submit } = gateway(provider());
    expect(await (await submit({ url: "https://api.example.com/x", dryRun: true })).json()).toMatchObject({ dryRun: true, listed: false });
    expect(catalog.list()).toHaveLength(0);
  });

  it("rejects non-https URLs and limits probes per hour", async () => {
    const { submit } = gateway(provider());
    expect((await submit({ url: "http://api.example.com/x" })).status).toBe(400);
    for (let i = 0; i < 3; i++) await submit({ url: `https://api${i}.example.com/x`, dryRun: true });
    expect((await submit({ url: "https://api9.example.com/x" })).status).toBe(429);
  });
});
