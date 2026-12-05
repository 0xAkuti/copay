import { spawn, type ChildProcess } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { x402Client } from "@x402/core/client";
import { decodePaymentRequiredHeader } from "@x402/core/http";
import { ExactEvmScheme } from "@x402/evm/exact/client";
import { wrapFetchWithPayment } from "@x402/fetch";
import { encodeFunctionData, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { CoPayEngine, usd } from "@copay/core";
import {
  SettlementClient,
  TACHI_CHAIN_ID,
  TestUSDAbi,
  ViemTransport,
  deploySettlement,
  deployTestUSD,
  encodePermit,
  randomNonce,
  signAuthorization,
  signPermit,
  type RailConfig,
} from "@copay/rails";
import { agentAuthMessage, createGateway } from "../src/app.ts";
import { EvmExactRail, Rails } from "../src/payments.ts";
import { Catalog, Upstream, type Resource } from "../src/upstream.ts";

const ANVIL_KEY0 = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" as Hex;
const PORT = 19_545 + Math.floor(Math.random() * 1000);
const RPC = `http://127.0.0.1:${PORT}`;
const BASE = "http://copay.test";

let anvil: ChildProcess;
let relayer: ViemTransport;
let rail: RailConfig;
let settlement: SettlementClient;
let gw: ReturnType<typeof createGateway>;
let t = Date.now();
let upstreamCalls = 0;
let upstreamFails = false;
const A: Record<string, PrivateKeyAccount> = {};

const resource: Resource = {
  id: "btc-risk",
  title: "BTC risk signal",
  description: "Risk score for an asset over a window",
  method: "GET",
  url: "https://upstream.example/risk/:asset",
  kind: "http",
  cost: usd("0.05"),
  ttlMs: 300_000,
  defaultMaxAgeMs: 60_000,
  source: "test",
};

async function waitForRpc(url: string) {
  for (let i = 0; i < 75; i++) {
    try {
      const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' });
      if (r.ok) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("anvil did not start");
}

const appFetch = (input: RequestInfo | URL, init?: RequestInit) =>
  Promise.resolve(gw.app.request(input instanceof Request ? input : String(input), init));

function payer(a: PrivateKeyAccount) {
  // tUSD is not an x402 default asset: agents opt in explicitly, with a per-payment cap.
  const client = x402Client.fromConfig({
    schemes: [{ network: "eip155:*", client: new ExactEvmScheme(a) }],
    spendControls: { allowedAssets: [{ network: `eip155:${TACHI_CHAIN_ID}`, asset: rail.token, maxAmountPerPayment: "1000000" }] },
  });
  return wrapFetchWithPayment(appFetch as typeof fetch, client);
}

const bal = (a: PrivateKeyAccount) => settlement.tokenBalance(a.address);
const receipt = (r: Response) => JSON.parse(r.headers.get("copay-receipt") ?? "{}");

beforeAll(async () => {
  anvil = spawn("anvil", ["--port", String(PORT), "--chain-id", String(TACHI_CHAIN_ID), "--hardfork", "cancun", "--silent"], { stdio: "ignore" });
  await waitForRpc(RPC);
  relayer = new ViemTransport({ name: "tachi-local", rpcUrl: RPC, chainId: TACHI_CHAIN_ID, privateKey: ANVIL_KEY0 });
  const usdT = await deployTestUSD(relayer, relayer.address);
  const st = await deploySettlement(relayer, { token: usdT.address, treasury: relayer.address, relayer: relayer.address, owner: relayer.address });
  rail = { id: "tachi", chainId: TACHI_CHAIN_ID, settlement: st.address, token: usdT.address, tokenSymbol: "tUSD", decimals: 6 };
  settlement = new SettlementClient(rail, relayer);

  for (const n of ["alice", "bob", "carol", "dave", "erin"]) {
    const a = privateKeyToAccount(generatePrivateKey());
    A[n] = a;
    await relayer.send({ to: rail.token, data: encodeFunctionData({ abi: TestUSDAbi, functionName: "faucet", args: [a.address, 10_000_000n] }) });
    const p = await signPermit(a, { address: rail.token, chainId: rail.chainId, name: "CoPay Test USD", nonce: 0n }, rail.settlement, 100_000_000n, BigInt(Math.floor(Date.now() / 1000) + 3600));
    await relayer.send({ to: rail.token, data: encodePermit(a.address, rail.settlement, p) });
  }

  const fakeUpstream = (async (input: string) => {
    upstreamCalls++;
    if (upstreamFails) return new Response("boom", { status: 500 });
    return Response.json({ url: input, risk: 0.42, n: upstreamCalls });
  }) as unknown as typeof fetch;

  const engine = new CoPayEngine({ now: () => t, fireLeadMs: 2_000 });
  gw = createGateway({
    engine,
    rails: new Rails([new EvmExactRail({ id: "tachi", chainId: TACHI_CHAIN_ID, token: rail.token, tokenName: "CoPay Test USD", tokenSymbol: "tUSD", transport: relayer })]),
    catalog: new Catalog([resource]),
    upstream: new Upstream(fakeUpstream, fakeUpstream),
    settlements: new Map([["tachi", settlement]]),
    publicUrl: BASE,
    now: () => t,
  });
}, 90_000);

afterAll(() => anvil?.kill());

describe("gateway over x402 (Tachi stand-in, standard x402 EVM client)", () => {
  it("quotes with 402 + PAYMENT-REQUIRED and explains the decision", async () => {
    const r = await gw.app.request(`${BASE}/v1/r/btc-risk?asset=BTC`);
    expect(r.status).toBe(402);
    const pr = decodePaymentRequiredHeader(r.headers.get("payment-required")!);
    expect(pr.accepts[0]).toMatchObject({ scheme: "exact", network: `eip155:${TACHI_CHAIN_ID}`, amount: "57500" });
    const body = (await r.json()) as { extensions: { copay: { decisions: Record<string, { decision: string }> } } };
    expect(body.extensions.copay.decisions.tachi!.decision).toBe("BUY_NOW");
  });

  it("BUY-NOW: alice pays full price, upstream called once", async () => {
    const before = await bal(A.alice!);
    const r = await payer(A.alice!)(`${BASE}/v1/r/btc-risk?asset=BTC`);
    expect(r.status).toBe(200);
    expect(((await r.json()) as { risk: number }).risk).toBe(0.42);
    expect(receipt(r)).toMatchObject({ decision: "BUY_NOW", paidUsd: "0.0575" });
    expect(r.headers.get("payment-response")).toBeTruthy();
    expect(upstreamCalls).toBe(1);
    expect(before - (await bal(A.alice!))).toBe(57_500n);
  });

  it("HIT: bob gets the same response for half price; alice is rebated", async () => {
    t += 20_000;
    const r = await payer(A.bob!)(`${BASE}/v1/r/btc-risk?asset=BTC`, { headers: { "CoPay-Max-Age": "60" } });
    expect(r.status).toBe(200);
    expect(receipt(r)).toMatchObject({ decision: "HIT", position: 2, paidUsd: "0.02875" });
    expect(upstreamCalls).toBe(1);
    const acct = (await (await gw.app.request(`${BASE}/v1/account/${A.alice!.address}`)).json()) as { creditsUsd: Record<string, string> };
    expect(acct.creditsUsd.tachi).toBe("0.025");
  });

  it("stale for a strict agent: maxAge 10s forces a new purchase", async () => {
    const r = await payer(A.carol!)(`${BASE}/v1/r/btc-risk?asset=BTC`, { headers: { "CoPay-Max-Age": "10" } });
    expect(receipt(r)).toMatchObject({ decision: "BUY_NOW" });
    expect(upstreamCalls).toBe(2);
  });

  it("OWNED: alice asking again is served free (payment verified but not settled)", async () => {
    const before = await bal(A.alice!);
    const r = await payer(A.alice!)(`${BASE}/v1/r/btc-risk?asset=BTC`, { headers: { "CoPay-Max-Age": "60" } });
    expect(r.status).toBe(200);
    expect(receipt(r).decision).toBe("OWNED");
    expect(await bal(A.alice!)).toBe(before);
  });

  it("credits: a signed agent spends its rebate credit before paying", async () => {
    const path = "/v1/r/btc-risk?asset=ETH";
    const ts = String(Math.floor(t / 1000));
    const sig = await A.alice!.signMessage({ message: agentAuthMessage("GET", path, ts) });
    const headers = { "CoPay-Agent": A.alice!.address, "CoPay-Timestamp": ts, "CoPay-Signature": sig };
    const q = await gw.app.request(`${BASE}${path}`, { headers });
    expect(q.status).toBe(402);
    const pr = decodePaymentRequiredHeader(q.headers.get("payment-required")!);
    expect(pr.accepts[0]!.amount).toBe(String(57_500 - 25_000));
  });

  it("upstream failure: payment verified but never settled", async () => {
    upstreamFails = true;
    const before = await bal(A.erin!);
    const r = await payer(A.erin!)(`${BASE}/v1/r/btc-risk?asset=SOL`).finally(() => (upstreamFails = false));
    expect(r.status).toBe(502);
    expect(((await r.json()) as { charged: boolean }).charged).toBe(false);
    expect(await bal(A.erin!)).toBe(before);
  });

  it("JOIN: two pledges pool into one purchase and one atomic settlement", async () => {
    const path = "/v1/r/btc-risk?asset=DOGE";
    const q = await gw.app.request(`${BASE}${path}`, { headers: { "CoPay-Max-Wait": "30", "CoPay-Max-Price": "0.03" } });
    expect(q.status).toBe(402);
    const pr = (await q.json()) as { accepts: Array<{ scheme: string; extra: { message: { key: Hex } } }> };
    const pledgeReq = pr.accepts.find((a) => a.scheme === "copay-pledge")!;
    expect(pledgeReq).toBeTruthy();
    const key = pledgeReq.extra.message.key;

    const before = await Promise.all([A.carol!, A.dave!].map(bal));
    const calls = upstreamCalls;
    const pledged = [A.carol!, A.dave!].map(async (a) => {
      const auth = await signAuthorization(a, rail, { key, maxAmount: usd("0.03"), deadline: BigInt(Math.floor(t / 1000) + 120), nonce: randomNonce() });
      const header = Buffer.from(JSON.stringify({ rail: "tachi", authorization: auth }, (_k, v) => (typeof v === "bigint" ? v.toString() : v))).toString("base64");
      return gw.app.request(`${BASE}${path}`, { headers: { "CoPay-Max-Wait": "30", "CoPay-Pledge": header } });
    });
    await new Promise((r) => setTimeout(r, 300)); // let both pledges register
    await gw.runPools();
    expect(gw.pledges.size).toBe(2); // feasible, but waiting for more members
    t += 29_000; // earliest deadline within lead time
    await gw.runPools();
    const rs = await Promise.all(pledged);
    for (const r of rs) {
      expect(r.status).toBe(200);
      expect(receipt(r)).toMatchObject({ decision: "JOIN", groupSize: 2, paidUsd: "0.02875" });
    }
    expect(upstreamCalls).toBe(calls + 1);
    const after = await Promise.all([A.carol!, A.dave!].map(bal));
    expect(after.map((x, i) => before[i]! - x)).toEqual([28_750n, 28_750n]);
  });

  it("JOIN with too few agents lapses: nobody is charged", async () => {
    const path = "/v1/r/btc-risk?asset=PEPE";
    const q = await gw.app.request(`${BASE}${path}`, { headers: { "CoPay-Max-Wait": "10", "CoPay-Max-Price": "0.01" } });
    const key = ((await q.json()) as { accepts: Array<{ scheme: string; extra: { message: { key: Hex } } }> }).accepts.find((a) => a.scheme === "copay-pledge")!.extra.message.key;
    const before = await bal(A.erin!);
    const auth = await signAuthorization(A.erin!, rail, { key, maxAmount: usd("0.01"), deadline: BigInt(Math.floor(t / 1000) + 120), nonce: randomNonce() });
    const header = Buffer.from(JSON.stringify({ rail: "tachi", authorization: auth }, (_k, v) => (typeof v === "bigint" ? v.toString() : v))).toString("base64");
    const pending = gw.app.request(`${BASE}${path}`, { headers: { "CoPay-Max-Wait": "10", "CoPay-Pledge": header } });
    await new Promise((r) => setTimeout(r, 200));
    t += 11_000;
    await gw.runPools();
    const r = await pending;
    expect(r.status).toBe(408);
    expect(((await r.json()) as { charged: boolean }).charged).toBe(false);
    expect(await bal(A.erin!)).toBe(before);
  });

  it("stats show books and savings", async () => {
    const s = (await (await gw.app.request(`${BASE}/v1/stats`)).json()) as { rails: Array<{ books: { cashIn: string; profit: string } ; savingsUsd: string }>; consumers: number };
    expect(Number(s.rails[0]!.books.cashIn)).toBeGreaterThan(0);
    expect(Number(s.rails[0]!.savingsUsd)).toBeGreaterThan(0);
    expect(s.consumers).toBeGreaterThanOrEqual(5);
  });

  it("serves llms.txt and a service descriptor for agents", async () => {
    expect(await (await gw.app.request(`${BASE}/llms.txt`)).text()).toContain("CoPay-Max-Age");
    const root = (await (await gw.app.request(`${BASE}/`)).json()) as { endpoints: Record<string, string> };
    expect(root.endpoints.catalog).toBe(`${BASE}/v1/catalog`);
  });
});
