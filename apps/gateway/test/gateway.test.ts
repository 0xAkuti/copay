import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { x402Client } from "@x402/core/client";
import { decodePaymentRequiredHeader } from "@x402/core/http";
import { ExactEvmScheme } from "@x402/evm/exact/client";
import { wrapFetchWithPayment } from "@x402/fetch";
import type { Hex } from "viem";
import type { PrivateKeyAccount } from "viem/accounts";
import { usd } from "@copay/core";
import { TACHI_CHAIN_ID, randomNonce, signAuthorization } from "@copay/rails";
import { agentAuthMessage } from "../src/app.ts";
import { BASE, startHarness, type Harness } from "./harness.ts";

let h: Harness;

function payer(a: PrivateKeyAccount) {
  // tUSD is not an x402 default asset: agents opt in explicitly, with a per-payment cap.
  const client = x402Client.fromConfig({
    schemes: [{ network: "eip155:*", client: new ExactEvmScheme(a) }],
    spendControls: { allowedAssets: [{ network: `eip155:${TACHI_CHAIN_ID}`, asset: h.rail.token, maxAmountPerPayment: "1000000" }] },
  });
  return wrapFetchWithPayment(h.appFetch, client);
}

const receipt = (r: Response) => JSON.parse(r.headers.get("copay-receipt") ?? "{}");

beforeAll(async () => {
  h = await startHarness(["alice", "bob", "carol", "dave", "erin"]);
}, 90_000);

afterAll(() => h?.stop());

describe("gateway over x402 (Tachi stand-in, standard x402 EVM client)", () => {
  it("quotes with 402 + PAYMENT-REQUIRED and explains the decision", async () => {
    const r = await h.gw.app.request(`${BASE}/v1/r/btc-risk?asset=BTC`);
    expect(r.status).toBe(402);
    const pr = decodePaymentRequiredHeader(r.headers.get("payment-required")!);
    expect(pr.accepts[0]).toMatchObject({ scheme: "exact", network: `eip155:${TACHI_CHAIN_ID}`, amount: "57500" });
    const body = (await r.json()) as { extensions: { copay: { decisions: Record<string, { decision: string }> } } };
    expect(body.extensions.copay.decisions.tachi!.decision).toBe("BUY_NOW");
    // listed in x402 bazaars under one stable URL, with how to call it
    expect(pr.resource).toMatchObject({ url: `${BASE}/v1/r/btc-risk`, mimeType: "application/json" });
    expect(pr.extensions?.bazaar).toMatchObject({ info: { input: { type: "http", method: "GET" } }, schema: { required: ["input"] } });
  });

  it("BUY-NOW: alice pays full price, upstream called once", async () => {
    const before = await h.bal(h.A.alice!);
    const r = await payer(h.A.alice!)(`${BASE}/v1/r/btc-risk?asset=BTC`);
    expect(r.status).toBe(200);
    expect(((await r.json()) as { risk: number }).risk).toBe(0.42);
    expect(receipt(r)).toMatchObject({ decision: "BUY_NOW", paidUsd: "0.0575" });
    expect(r.headers.get("payment-response")).toBeTruthy();
    expect(h.up.calls).toBe(1);
    expect(before - (await h.bal(h.A.alice!))).toBe(57_500n);
  });

  it("HIT: bob gets the same response for half price; alice is rebated", async () => {
    h.clock.t += 20_000;
    const r = await payer(h.A.bob!)(`${BASE}/v1/r/btc-risk?asset=BTC`, { headers: { "CoPay-Max-Age": "60" } });
    expect(r.status).toBe(200);
    expect(receipt(r)).toMatchObject({ decision: "HIT", position: 2, paidUsd: "0.02875" });
    expect(h.up.calls).toBe(1);
    const acct = (await (await h.gw.app.request(`${BASE}/v1/account/${h.A.alice!.address}`)).json()) as { creditsUsd: Record<string, string> };
    expect(acct.creditsUsd.tachi).toBe("0.025");
  });

  it("stale for a strict agent: maxAge 10s forces a new purchase", async () => {
    const r = await payer(h.A.carol!)(`${BASE}/v1/r/btc-risk?asset=BTC`, { headers: { "CoPay-Max-Age": "10" } });
    expect(receipt(r)).toMatchObject({ decision: "BUY_NOW" });
    expect(h.up.calls).toBe(2);
  });

  it("OWNED: alice asking again is served free (payment verified but not settled)", async () => {
    const before = await h.bal(h.A.alice!);
    const r = await payer(h.A.alice!)(`${BASE}/v1/r/btc-risk?asset=BTC`, { headers: { "CoPay-Max-Age": "60" } });
    expect(r.status).toBe(200);
    expect(receipt(r).decision).toBe("OWNED");
    expect(await h.bal(h.A.alice!)).toBe(before);
  });

  it("credits: a signed agent spends its rebate credit before paying", async () => {
    const path = "/v1/r/btc-risk?asset=ETH";
    const ts = String(Math.floor(h.clock.t / 1000));
    const sig = await h.A.alice!.signMessage({ message: agentAuthMessage("GET", path, ts) });
    const headers = { "CoPay-Agent": h.A.alice!.address, "CoPay-Timestamp": ts, "CoPay-Signature": sig };
    const q = await h.gw.app.request(`${BASE}${path}`, { headers });
    expect(q.status).toBe(402);
    const pr = decodePaymentRequiredHeader(q.headers.get("payment-required")!);
    expect(pr.accepts[0]!.amount).toBe(String(57_500 - 25_000));
  });

  it("upstream failure: payment verified but never settled", async () => {
    h.up.fail = true;
    const before = await h.bal(h.A.erin!);
    const r = await payer(h.A.erin!)(`${BASE}/v1/r/btc-risk?asset=SOL`).finally(() => (h.up.fail = false));
    expect(r.status).toBe(502);
    expect(((await r.json()) as { charged: boolean }).charged).toBe(false);
    expect(await h.bal(h.A.erin!)).toBe(before);
  });

  it("JOIN: two pledges pool into one purchase and one atomic settlement", async () => {
    const path = "/v1/r/btc-risk?asset=DOGE";
    const q = await h.gw.app.request(`${BASE}${path}`, { headers: { "CoPay-Max-Wait": "30", "CoPay-Max-Price": "0.03" } });
    expect(q.status).toBe(402);
    const pr = (await q.json()) as { accepts: Array<{ scheme: string; extra: { message: { key: Hex } } }> };
    const pledgeReq = pr.accepts.find((a) => a.scheme === "copay-pledge")!;
    expect(pledgeReq).toBeTruthy();
    const key = pledgeReq.extra.message.key;

    const before = await Promise.all([h.A.carol!, h.A.dave!].map(h.bal));
    const calls = h.up.calls;
    const pledged = [h.A.carol!, h.A.dave!].map(async (a) => {
      const auth = await signAuthorization(a, h.rail, { key, maxAmount: usd("0.03"), deadline: BigInt(Math.floor(h.clock.t / 1000) + 120), nonce: randomNonce() });
      const header = Buffer.from(JSON.stringify({ rail: "tachi", authorization: auth }, (_k, v) => (typeof v === "bigint" ? v.toString() : v))).toString("base64");
      return h.gw.app.request(`${BASE}${path}`, { headers: { "CoPay-Max-Wait": "30", "CoPay-Pledge": header } });
    });
    await new Promise((r) => setTimeout(r, 300)); // let both pledges register
    await h.gw.runPools();
    expect(h.gw.pledges.size).toBe(2); // feasible, but waiting for more members
    h.clock.t += 29_000; // earliest deadline within lead time
    await h.gw.runPools();
    const rs = await Promise.all(pledged);
    for (const r of rs) {
      expect(r.status).toBe(200);
      expect(receipt(r)).toMatchObject({ decision: "JOIN", groupSize: 2, paidUsd: "0.02875" });
    }
    expect(h.up.calls).toBe(calls + 1);
    const after = await Promise.all([h.A.carol!, h.A.dave!].map(h.bal));
    expect(after.map((x, i) => before[i]! - x)).toEqual([28_750n, 28_750n]);
  });

  it("JOIN with too few agents lapses: nobody is charged", async () => {
    const path = "/v1/r/btc-risk?asset=PEPE";
    const q = await h.gw.app.request(`${BASE}${path}`, { headers: { "CoPay-Max-Wait": "10", "CoPay-Max-Price": "0.01" } });
    const key = ((await q.json()) as { accepts: Array<{ scheme: string; extra: { message: { key: Hex } } }> }).accepts.find((a) => a.scheme === "copay-pledge")!.extra.message.key;
    const before = await h.bal(h.A.erin!);
    const auth = await signAuthorization(h.A.erin!, h.rail, { key, maxAmount: usd("0.01"), deadline: BigInt(Math.floor(h.clock.t / 1000) + 120), nonce: randomNonce() });
    const header = Buffer.from(JSON.stringify({ rail: "tachi", authorization: auth }, (_k, v) => (typeof v === "bigint" ? v.toString() : v))).toString("base64");
    const pending = h.gw.app.request(`${BASE}${path}`, { headers: { "CoPay-Max-Wait": "10", "CoPay-Pledge": header } });
    await new Promise((r) => setTimeout(r, 200));
    h.clock.t += 11_000;
    await h.gw.runPools();
    const r = await pending;
    expect(r.status).toBe(408);
    expect(((await r.json()) as { charged: boolean }).charged).toBe(false);
    expect(await h.bal(h.A.erin!)).toBe(before);
  });

  it("waiting pledges switch to a purchase made meanwhile (no duplicate upstream buy)", async () => {
    const path = "/v1/r/btc-risk?asset=LINK";
    const q = await h.gw.app.request(`${BASE}${path}`, { headers: { "CoPay-Max-Wait": "30" } });
    const key = ((await q.json()) as { accepts: Array<{ scheme: string; extra: { message: { key: Hex } } }> }).accepts.find((a) => a.scheme === "copay-pledge")!.extra.message.key;
    const pledgers = [h.A.carol!, h.A.dave!];
    const before = await Promise.all(pledgers.map(h.bal));
    const pending = pledgers.map(async (a) => {
      const auth = await signAuthorization(a, h.rail, { key, maxAmount: usd("0.0575"), deadline: BigInt(Math.floor(h.clock.t / 1000) + 120), nonce: randomNonce() });
      const header = Buffer.from(JSON.stringify({ rail: "tachi", authorization: auth }, (_k, v) => (typeof v === "bigint" ? v.toString() : v))).toString("base64");
      return h.gw.app.request(`${BASE}${path}`, { headers: { "CoPay-Max-Wait": "30", "CoPay-Pledge": header } });
    });
    await new Promise((r) => setTimeout(r, 200));
    const calls = h.up.calls;
    const bought = await payer(h.A.erin!)(`${BASE}${path}`);
    expect(receipt(bought).decision).toBe("BUY_NOW");
    await h.gw.runPools();
    const rs = await Promise.all(pending);
    expect(rs.map((r) => receipt(r))).toMatchObject([
      { decision: "HIT", via: "pledge", position: 2, paidUsd: "0.02875" },
      { decision: "HIT", via: "pledge", position: 3, paidUsd: "0.019167" },
    ]);
    expect(h.up.calls).toBe(calls + 1);
    const after = await Promise.all(pledgers.map(h.bal));
    expect(after.map((x, i) => before[i]! - x)).toEqual([28_750n, 19_167n]);
  });

  it("stats show books and savings", async () => {
    const s = (await (await h.gw.app.request(`${BASE}/v1/stats`)).json()) as { rails: Array<{ books: { cashIn: string; profit: string } ; savingsUsd: string }>; consumers: number };
    expect(Number(s.rails[0]!.books.cashIn)).toBeGreaterThan(0);
    expect(Number(s.rails[0]!.savingsUsd)).toBeGreaterThan(0);
    expect(s.consumers).toBeGreaterThanOrEqual(5);
  });

  it("serves llms.txt and a service descriptor for agents", async () => {
    expect(await (await h.gw.app.request(`${BASE}/llms.txt`)).text()).toContain("CoPay-Max-Age");
    const root = (await (await h.gw.app.request(`${BASE}/`)).json()) as { endpoints: Record<string, string> };
    expect(root.endpoints.catalog).toBe(`${BASE}/v1/catalog`);
    const skill = await (await h.gw.app.request(`${BASE}/SKILL.md`)).text();
    expect(skill).toMatch(/^---\nname: copay\n/);
    expect(skill).toContain("| `btc-risk` | BTC risk signal | $0.0575 | 1min | 5min |");
    const spec = (await (await h.gw.app.request(`${BASE}/openapi.json`)).json()) as { openapi: string; paths: Record<string, unknown> };
    expect(spec.openapi).toBe("3.1.0");
    expect(Object.keys(spec.paths)).toContain("/v1/r/{id}");
  });
  it("suspends an upstream after repeated failures and retries it after the cooldown", async () => {
    h.up.fail = true;
    const calls = h.up.calls;
    try {
      for (const a of ["F1", "F2", "F3"]) expect((await payer(h.A.erin!)(`${BASE}/v1/r/btc-risk?asset=${a}`)).status).toBe(502);
      const r = await h.gw.app.request(`${BASE}/v1/r/btc-risk?asset=F4`);
      expect(r.status).toBe(503);
      expect(await r.json()).toMatchObject({ error: "upstream_unavailable", charged: false });
      expect(h.up.calls).toBe(calls + 3);
      const cat = (await (await h.gw.app.request(`${BASE}/v1/catalog`)).json()) as { resources: unknown[] };
      expect(cat.resources).toHaveLength(0);
    } finally {
      h.up.fail = false;
    }
    h.clock.t += 31 * 60_000;
    expect((await h.gw.app.request(`${BASE}/v1/r/btc-risk?asset=F4`)).status).toBe(402);
  });
});
