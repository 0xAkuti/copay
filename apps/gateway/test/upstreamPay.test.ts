import { describe, expect, it } from "vitest";
import { decodePaymentSignatureHeader, encodePaymentRequiredHeader, encodePaymentResponseHeader } from "@x402/core/http";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { Catalog, Upstream, UpstreamPayments, type Fetcher, type Resource } from "../src/upstream.ts";
import { BASE, basePayOptions, baseUpstreamScheme, paidUpstreamFetch } from "../src/upstreamPay.ts";

const HEDERA_USDC = { network: "hedera:testnet", asset: "0.0.429274", label: "USDC (0.0.429274)", toUsd: (a: bigint) => a, maxAtomic: 2_000_000n };
/** Hedera USDC first, then Base USDC; $2 for curated/submitted, $0.25 for auto-imported. */
const pay = () => new UpstreamPayments([HEDERA_USDC, ...basePayOptions("mainnet", 2_000_000n)], 2_000_000n, 250_000n);

const baseReq = (amount: string, asset = BASE.mainnet.usdc) => ({
  scheme: "exact",
  network: BASE.mainnet.caip2,
  asset,
  amount,
  payTo: "0x1111111111111111111111111111111111111111",
  maxTimeoutSeconds: 60,
  extra: { name: "USD Coin", version: "2" },
});
const listing = (url: string, amount: string, o: { asset?: string; desc?: string } = {}) => ({
  resource: url,
  description: o.desc ?? "Current weather by city: temperature, wind, humidity",
  accepts: [baseReq(amount, o.asset)],
  extensions: { bazaar: { info: { input: { method: "GET", queryParams: { city: "Lisbon" } } } } },
});

describe("upstreams on Base", () => {
  it("lists Base USDC endpoints (any address checksum) and gives curated ones the higher cap", () => {
    const c = new Catalog();
    const p = pay();
    const n = c.addListings(
      [
        { ...listing("https://weather.example.com/v1/current", "2000", { asset: BASE.mainnet.usdc.toLowerCase() }), ttlSeconds: 600, tags: ["weather"] },
        listing("https://search.example.com/v1/search", "1500000", { desc: "Web search results for a query, with snippets" }), // $1.50: fine when curated
        listing("https://pricey.example.com/v1/x", "2500000", { desc: "Premium market data snapshot for a symbol" }), // above $2
      ],
      { pay: p, source: "curated:Base" },
    );
    expect(n).toBe(2);
    expect(c.get("weather-current")).toMatchObject({ cost: 2000n, upstreamNetwork: "eip155:8453", ttlMs: 600_000, tags: ["weather"], source: "curated:Base" });
    // The same $1.50 listing found by an automatic bazaar import is over the $0.25 auto cap.
    expect(p.choose(listing("https://search.example.com/v1/search", "1500000").accepts, p.autoMaxCost)).toEqual({ reason: "price $1.5 (in USDC on Base) is above CoPay's cap of $0.25" });
  });

  it("pays a Base endpoint with a signed EIP-3009 authorization, and never more than the listing price", async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    const p = pay();
    let price = "2000";
    const seen: Array<{ network: string; from?: string; value?: string }> = [];
    // The x402 fetch wrapper calls with Request objects; plain calls with (url, init).
    const provider = (async (input: string | Request, init?: RequestInit) => {
      const req = new Request(input, init);
      const url = req.url;
      const sig = req.headers.get("payment-signature");
      if (!sig) {
        const pr = { x402Version: 2, error: "payment_required", resource: { url, description: "weather", mimeType: "application/json" }, accepts: [baseReq(price)] };
        return Response.json(pr, { status: 402, headers: { "payment-required": encodePaymentRequiredHeader(pr as never) } });
      }
      const payload = decodePaymentSignatureHeader(sig) as { accepted: { network: string }; payload: { authorization?: { from: string; value: string } } };
      seen.push({ network: payload.accepted.network, from: payload.payload.authorization?.from, value: payload.payload.authorization?.value });
      return Response.json({ tempC: 18 }, { headers: { "payment-response": encodePaymentResponseHeader({ success: true, transaction: "0xabc", network: BASE.mainnet.caip2, payer: account.address } as never) } });
    }) as Fetcher;
    const up = new Upstream(paidUpstreamFetch({ schemes: [await baseUpstreamScheme("mainnet", account)], pay: p, baseFetch: provider }), provider, p);
    const r = new Catalog();
    r.addListings([listing("https://weather.example.com/v1/current", "2000")], { pay: p, source: "curated:Base" });
    const res = r.get("weather-current") as Resource;

    const out = await up.fetch(res, { method: "GET", url: res.url, query: { city: "Lisbon" } });
    expect(out).toMatchObject({ status: 200, cost: 2000n, tx: "0xabc" });
    expect(seen).toEqual([{ network: "eip155:8453", from: account.address, value: "2000" }]);

    // The provider quietly raises its price 10×: CoPay refuses to pay (and so never charges agents).
    price = "20000";
    await expect(up.fetch(res, { method: "GET", url: res.url, query: { city: "Lisbon" } })).rejects.toThrow();
    expect(seen).toHaveLength(1);
  });
});
