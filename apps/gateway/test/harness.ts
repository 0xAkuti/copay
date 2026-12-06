import { spawn } from "node:child_process";
import { encodeFunctionData, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { CoPayEngine, usd, type SettleGas } from "@copay/core";
import {
  SettlementClient,
  TACHI_CHAIN_ID,
  TestUSDAbi,
  ViemTransport,
  deploySettlement,
  deployTestUSD,
  deployX402,
  encodePermit,
  signPermit,
  type RailConfig,
} from "@copay/rails";
import { createGateway } from "../src/app.ts";
import { EvmExactRail, Rails, type PaymentRail } from "../src/payments.ts";
import { X402SchemeRails } from "../src/x402Schemes.ts";
import type { Store } from "../src/store.ts";
import { Catalog, Upstream, type Resource } from "../src/upstream.ts";

const ANVIL_KEY0 = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" as Hex;
export const BASE = "http://copay.test";

export const riskResource: Resource = {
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

/**
 * Anvil with Tachi's chain id + TestUSD + CoPaySettlement + a gateway with one EVM exact rail
 * ("tachi") and a fake upstream. Agents are funded and have approved the settlement contract.
 */
export async function startHarness(
  agentNames: string[],
  opts: { store?: Store; settleGas?: SettleGas; gasCostPerSettle?: bigint; dailySpendCap?: bigint; x402Schemes?: boolean } = {},
) {
  const port = 19_545 + Math.floor(Math.random() * 20_000);
  const rpc = `http://127.0.0.1:${port}`;
  const anvil = spawn("anvil", ["--port", String(port), "--chain-id", String(TACHI_CHAIN_ID), "--hardfork", "cancun", "--silent"], { stdio: "ignore" });
  await waitForRpc(rpc);
  const relayer = new ViemTransport({ name: "tachi-local", rpcUrl: rpc, chainId: TACHI_CHAIN_ID, privateKey: ANVIL_KEY0 });
  const usdT = await deployTestUSD(relayer, relayer.address);
  const st = await deploySettlement(relayer, { token: usdT.address, treasury: relayer.address, relayer: relayer.address, owner: relayer.address });
  const rail: RailConfig = { id: "tachi", chainId: TACHI_CHAIN_ID, settlement: st.address, token: usdT.address, tokenSymbol: "tUSD", decimals: 6 };
  const settlement = new SettlementClient(rail, relayer);

  const A: Record<string, PrivateKeyAccount> = {};
  for (const n of agentNames) {
    const a = privateKeyToAccount(generatePrivateKey());
    A[n] = a;
    await relayer.send({ to: rail.token, data: encodeFunctionData({ abi: TestUSDAbi, functionName: "faucet", args: [a.address, 10_000_000n] }) });
    const p = await signPermit(a, { address: rail.token, chainId: rail.chainId, name: "CoPay Test USD", nonce: 0n }, rail.settlement, 100_000_000n, BigInt(Math.floor(Date.now() / 1000) + 3600));
    await relayer.send({ to: rail.token, data: encodePermit(a.address, rail.settlement, p) });
  }

  // Optional: x402 batch-settlement + auth-capture on the same rail (facet-split contracts, as on Tachi).
  const schemes = opts.x402Schemes
    ? await X402SchemeRails.create({
        id: "tachi",
        chainId: TACHI_CHAIN_ID,
        token: rail.token,
        tokenName: "CoPay Test USD",
        tokenSymbol: "tUSD",
        transport: relayer,
        authorizer: privateKeyToAccount(ANVIL_KEY0),
        deployment: await deployX402(relayer, { network: "local", token: rail.token }),
        holdMs: 1_500,
      })
    : undefined;

  const clock = { t: Date.now() };
  const up = { calls: 0, fail: false };
  const fakeUpstream = (async (input: string) => {
    up.calls++;
    if (up.fail) return new Response("boom", { status: 500 });
    return Response.json({ url: input, risk: 0.42, n: up.calls });
  }) as unknown as typeof fetch;

  const tachiRail = (): PaymentRail => {
    const exact = new EvmExactRail({ id: "tachi", chainId: TACHI_CHAIN_ID, token: rail.token, tokenName: "CoPay Test USD", tokenSymbol: "tUSD", transport: relayer, now: () => clock.t });
    return schemes ? schemes.wrap(exact) : exact;
  };

  /** A gateway process over the same chain, clock and upstream (call again to simulate a restart). */
  const build = (store?: Store) => {
    const engine = new CoPayEngine({ now: () => clock.t, fireLeadMs: 2_000, settleGas: () => opts.settleGas });
    const gw = createGateway({
      engine,
      rails: new Rails([tachiRail()]),
      catalog: new Catalog([riskResource], () => clock.t),
      upstream: new Upstream(fakeUpstream, fakeUpstream),
      settlements: new Map([["tachi", settlement]]),
      onboarding: new Map([["tachi", { tokenName: "CoPay Test USD", faucet: true, maxPerHour: 2 }]]),
      gasCost: () => opts.gasCostPerSettle,
      dailySpendCap: opts.dailySpendCap,
      store,
      publicUrl: BASE,
      now: () => clock.t,
    });
    const appFetch = ((input: RequestInfo | URL, init?: RequestInit) =>
      Promise.resolve(gw.app.request(input instanceof Request ? input : String(input), init))) as typeof fetch;
    return { gw, engine, appFetch };
  };
  const { gw, appFetch } = build(opts.store);

  return {
    gw,
    rail,
    settlement,
    relayer,
    schemes,
    A,
    clock,
    up,
    appFetch,
    build,
    bal: (a: PrivateKeyAccount) => settlement.tokenBalance(a.address),
    stop: () => {
      void schemes?.stop();
      anvil.kill();
    },
  };
}

export type Harness = Awaited<ReturnType<typeof startHarness>>;
