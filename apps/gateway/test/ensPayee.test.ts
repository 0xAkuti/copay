import { describe, expect, it } from "vitest";
import { CoPayEngine, usd } from "@copay/core";
import { encodePaymentRequiredHeader } from "@x402/core/http";
import { createGateway } from "../src/app.ts";
import { Rails } from "../src/payments.ts";
import type { SubmissionEns } from "../src/submit.ts";
import { Catalog, PayeeMismatch, Upstream, UpstreamPayments, type Fetcher, type Resource } from "../src/upstream.ts";

const pay = new UpstreamPayments([{ network: "hedera:testnet", asset: "0.0.429274", label: "USDC", toUsd: (a) => a, maxAtomic: 2_000_000n }], 2_000_000n, 250_000n);

const resource = (o: Partial<Resource> = {}): Resource => ({
  id: "funding",
  title: "Funding rate",
  description: "Hourly funding-rate signal",
  method: "GET",
  url: "https://signals.example.com/v1/funding",
  kind: "x402",
  cost: usd("0.008"),
  ttlMs: 300_000,
  defaultMaxAgeMs: 60_000,
  source: "submitted",
  upstreamNetwork: "hedera:testnet",
  upstreamAsset: "0.0.429274",
  upstreamAmount: "8000",
  ens: "signals.eth",
  payeeBy: "ens",
  ...o,
});

/** Stands in for the x402 client: asks the payment policy which of the 402's options it may pay. */
function x402Upstream(payTo: string) {
  const paid: string[] = [];
  const f = (async () => {
    const reqs = [{ scheme: "exact", network: "hedera:testnet", asset: "0.0.429274", amount: "8000", payTo }];
    const ok = pay.policy(2, reqs);
    if (!ok.length) throw new Error("No payment requirements matched the client's policy");
    paid.push(ok[0]!.payTo);
    return Response.json({ rate: 0.0001 }, { headers: { "payment-response": Buffer.from(JSON.stringify({ success: true, transaction: "0.0.1@1.2", amount: "8000" })).toString("base64") } });
  }) as Fetcher;
  return { f, paid };
}

describe("upstream payees pinned by ENS", () => {
  it("pays when the 402's payTo is the address the provider's name publishes", async () => {
    const up = x402Upstream("0.0.1234");
    const u = new Upstream(up.f, up.f, pay, async () => "0.0.1234");
    const r = await u.fetch(resource(), { method: "GET", url: resource().url });
    expect(r.status).toBe(200);
    expect(up.paid).toEqual(["0.0.1234"]);
  });

  it("refuses to pay a payee the name doesn't publish", async () => {
    const up = x402Upstream("0.0.6666");
    const u = new Upstream(up.f, up.f, pay, async () => "0.0.1234");
    const err = await u.fetch(resource(), { method: "GET", url: resource().url }).catch((e) => e);
    expect(err).toBeInstanceOf(PayeeMismatch);
    expect((err as PayeeMismatch).got).toBe("0.0.6666");
    expect((err as PayeeMismatch).expected).toBe("0.0.1234");
    expect(up.paid).toEqual([]);
  });

  it("refuses when the name can't be resolved or publishes no payee (fails closed)", async () => {
    const up = x402Upstream("0.0.1234");
    await expect(new Upstream(up.f, up.f, pay, async () => undefined).fetch(resource(), { method: "GET", url: resource().url })).rejects.toBeInstanceOf(PayeeMismatch);
    await expect(new Upstream(up.f, up.f, pay, async () => Promise.reject(new Error("rpc down"))).fetch(resource(), { method: "GET", url: resource().url })).rejects.toThrow(/could not resolve signals.eth/);
    await expect(new Upstream(up.f, up.f, pay).fetch(resource(), { method: "GET", url: resource().url })).rejects.toThrow(/ENS checks are off/);
    expect(up.paid).toEqual([]);
  });

  it("leaves resources without a name alone", async () => {
    const up = x402Upstream("0.0.9999");
    const r = await new Upstream(up.f, up.f, pay, async () => "0.0.1").fetch(resource({ ens: undefined }), { method: "GET", url: resource().url });
    expect(r.status).toBe(200);
    expect(up.paid).toEqual(["0.0.9999"]);
  });
});

describe("submissions vouched for by ENS", () => {
  const probe = (async (url: string) => {
    const pr = {
      x402Version: 2,
      resource: { url, description: "Hourly HBAR funding-rate signal for perps traders" },
      accepts: [{ scheme: "exact", network: "hedera:testnet", asset: "0.0.429274", amount: "500000", payTo: "0.0.1234", maxTimeoutSeconds: 60, extra: {} }],
    };
    return Response.json(pr, { status: 402, headers: { "payment-required": encodePaymentRequiredHeader(pr as never) } });
  }) as Fetcher;

  function gateway(ens: SubmissionEns) {
    const noFetch = (async () => new Response("unused")) as unknown as typeof fetch;
    const catalog = new Catalog();
    const gw = createGateway({ engine: new CoPayEngine(), rails: new Rails([]), catalog, upstream: new Upstream(noFetch, noFetch), settlements: new Map(), publicUrl: "https://copay.test", submissions: { pay, probe }, ens: { ...ens, status: async () => ({}), verify: async () => ({ ok: true }) } });
    const submit = (body: unknown) => gw.app.request("https://copay.test/v1/upstreams", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { catalog, submit };
  }

  it("a provider's own name raises the cost cap and pins the payee", async () => {
    const seen: unknown[] = [];
    const { catalog, submit } = gateway({
      name: "testnet.copayagent.eth",
      verifyProvider: async (...a) => {
        seen.push(a);
        return { ok: true };
      },
      nameProvider: async () => undefined,
    });
    // $0.50 is above the $0.25 cap for unverified endpoints…
    const plain = await submit({ url: "https://signals.example.com/v1/funding" });
    expect(plain.status).toBe(422);
    expect(((await plain.json()) as { reason: string }).reason).toMatch(/above CoPay's cap of \$0\.25/);
    // …but within the $2 cap once the provider's ENS name vouches for endpoint and payee.
    const r = await submit({ url: "https://signals.example.com/v1/funding", ens: "signals.eth" });
    expect(r.status).toBe(201);
    expect(seen).toEqual([["signals.eth", "https://signals.example.com/v1/funding", "hedera:testnet", "0.0.1234"]]);
    const listed = catalog.list()[0]!;
    expect(listed.ens).toBe("signals.eth");
    expect(listed.payeeBy).toBe("ens");
  });

  it("without ENS on the gateway, unnamed submissions keep the full cap", async () => {
    const noFetch = (async () => new Response("unused")) as unknown as typeof fetch;
    const catalog = new Catalog();
    const gw = createGateway({ engine: new CoPayEngine(), rails: new Rails([]), catalog, upstream: new Upstream(noFetch, noFetch), settlements: new Map(), publicUrl: "https://copay.test", submissions: { pay, probe } });
    const r = await gw.app.request("https://copay.test/v1/upstreams", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: "https://signals.example.com/v1/funding" }) });
    expect(r.status).toBe(201);
    expect(catalog.list()[0]!.ens).toBeUndefined();
  });

  it("rejects a name that doesn't publish the endpoint's payee", async () => {
    const { catalog, submit } = gateway({ name: "x.eth", verifyProvider: async () => ({ ok: false, reason: "the endpoint asks to be paid to 0.0.1234, but signals.eth says 0.0.7" }), nameProvider: async () => undefined });
    const r = await submit({ url: "https://signals.example.com/v1/funding", ens: "signals.eth" });
    expect(r.status).toBe(422);
    expect(((await r.json()) as { reason: string }).reason).toMatch(/signals.eth says 0.0.7/);
    expect(catalog.list()).toEqual([]);
  });

  it("pins the payee it saw under its providers subtree when the provider has no name", async () => {
    const cheap = (async (url: string) => {
      const pr = { x402Version: 2, resource: { url, description: "Hourly HBAR funding-rate signal for perps traders" }, accepts: [{ scheme: "exact", network: "hedera:testnet", asset: "0.0.429274", amount: "8000", payTo: "0.0.1234", maxTimeoutSeconds: 60, extra: {} }] };
      return Response.json(pr, { status: 402, headers: { "payment-required": encodePaymentRequiredHeader(pr as never) } });
    }) as Fetcher;
    const noFetch = (async () => new Response("unused")) as unknown as typeof fetch;
    const catalog = new Catalog();
    const pinned: Array<[string, string]> = [];
    const gw = createGateway({
      engine: new CoPayEngine(),
      rails: new Rails([]),
      catalog,
      upstream: new Upstream(noFetch, noFetch),
      settlements: new Map(),
      publicUrl: "https://copay.test",
      submissions: { pay, probe: cheap },
      ens: {
        name: "testnet.copayagent.eth",
        verifyProvider: async () => ({ ok: true }),
        nameProvider: async (r, payTo) => {
          pinned.push([r.id, payTo]);
          return `${r.id}.providers.testnet.copayagent.eth`;
        },
        status: async () => ({}),
        verify: async () => ({ ok: true }),
      },
    });
    const r = await gw.app.request("https://copay.test/v1/upstreams", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: "https://signals.example.com/v1/funding" }) });
    expect(r.status).toBe(201);
    await new Promise((res) => setTimeout(res, 10));
    expect(pinned).toEqual([["signals-funding", "0.0.1234"]]);
    expect(catalog.get("signals-funding")).toMatchObject({ ens: "signals-funding.providers.testnet.copayagent.eth", payeeBy: "pinned" });
  });
});
