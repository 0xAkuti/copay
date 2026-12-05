import { spawn, type ChildProcess } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { encodeFunctionData, keccak256, toBytes, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { CoPayEngine, usd, type PricingPolicy } from "@copay/core";
import {
  SettlementClient,
  SettlementRejected,
  TACHI_CHAIN_ID,
  TestUSDAbi,
  ViemTransport,
  deploySettlement,
  deployTestUSD,
  encodePermit,
  signAuthorization,
  signPermit,
  toCharge,
  type RailConfig,
} from "../src/index.ts";

/**
 * Local E2E on anvil acting as a Tachi stand-in (same chain id, Cancun rules): real contracts,
 * real engine, agents that only sign (no gas).
 */
const ANVIL_KEY0 = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" as Hex;
const PORT = 18_545 + Math.floor(Math.random() * 1000);
const RPC = `http://127.0.0.1:${PORT}`;
const P: PricingPolicy = { feeBps: 1500, feeMin: 1_000n, priceFloor: 2_000n };
const COST = usd("0.05");
const KEY = keccak256(toBytes("GET https://api.example/btc/risk?window=5m"));

let anvil: ChildProcess;
let relayer: ViemTransport;
let rail: RailConfig;
let client: SettlementClient;
const agents: Record<string, PrivateKeyAccount> = {};

async function waitForRpc(url: string, ms = 15_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' });
      if (r.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("anvil did not start");
}

const nowSec = () => BigInt(Math.floor(Date.now() / 1000));

beforeAll(async () => {
  anvil = spawn("anvil", ["--port", String(PORT), "--chain-id", String(TACHI_CHAIN_ID), "--hardfork", "cancun", "--silent"], { stdio: "ignore" });
  await waitForRpc(RPC);
  relayer = new ViemTransport({ name: "tachi-local", rpcUrl: RPC, chainId: TACHI_CHAIN_ID, privateKey: ANVIL_KEY0 });

  const usdT = await deployTestUSD(relayer, relayer.address);
  const st = await deploySettlement(relayer, { token: usdT.address, treasury: relayer.address, relayer: relayer.address, owner: relayer.address });
  rail = { id: "tachi", chainId: TACHI_CHAIN_ID, settlement: st.address, token: usdT.address, tokenSymbol: "tUSD", decimals: 6 };
  client = new SettlementClient(rail, relayer);

  for (const name of ["alice", "bob", "carol", "dave"]) {
    const a = privateKeyToAccount(generatePrivateKey());
    agents[name] = a;
    // faucet + gasless approval: the agent only signs a permit, the relayer submits it
    await relayer.send({ to: rail.token, data: encodeFunctionData({ abi: TestUSDAbi, functionName: "faucet", args: [a.address, 10_000_000n] }) });
    const permit = await signPermit(a, { address: rail.token, chainId: rail.chainId, name: "CoPay Test USD", nonce: 0n }, rail.settlement, 2n ** 255n, nowSec() + 3600n);
    const r = await relayer.send({ to: rail.token, data: encodePermit(a.address, rail.settlement, permit) });
    expect(r.status).toBe("success");
  }
}, 60_000);

afterAll(() => {
  anvil?.kill();
});

describe("local E2E (Tachi stand-in)", () => {
  it("agents hold no gas and approved via permit", async () => {
    expect(await client.allowance(agents.alice!.address)).toBe(2n ** 255n);
    expect(await client.tokenBalance(agents.alice!.address)).toBe(10_000_000n);
  });

  it("BUY-NOW → HIT: one upstream purchase, two buyers, rebate credited, books balance", async () => {
    let t = Date.now();
    const engine = new CoPayEngine({ policy: P, now: () => t });
    const alice = agents.alice!;
    const bob = agents.bob!;

    const d1 = engine.decide({ agent: alice.address, rail: "tachi", key: KEY, cost: COST, maxAgeMs: 60_000, maxWaitMs: 0 });
    if (d1.kind !== "BUY_NOW") throw new Error(d1.kind);
    const a1 = await signAuthorization(alice, rail, { key: KEY, maxAmount: d1.due, deadline: nowSec() + 60n, nonce: 1n });
    const r1 = await client.settle(keccak256(toBytes("buy-1")), KEY, d1.due, [toCharge(a1, d1.due)]);
    expect(r1.status).toBe("success");
    const purchase = engine.commitBuyNow({ agent: alice.address, rail: "tachi", key: KEY, cost: COST }, { cash: d1.due, credit: 0n, tx: r1.hash });

    t += 20_000;
    const d2 = engine.decide({ agent: bob.address, rail: "tachi", key: KEY, cost: COST, maxAgeMs: 60_000, maxWaitMs: 0 });
    if (d2.kind !== "HIT") throw new Error(d2.kind);
    const a2 = await signAuthorization(bob, rail, { key: KEY, maxAmount: d2.due, deadline: nowSec() + 60n, nonce: 1n });
    await client.settle(keccak256(toBytes("hit-1")), KEY, d2.due, [toCharge(a2, d2.due)]);
    engine.commitHit(bob.address, purchase.id, { cash: d2.due, credit: 0n });

    expect(await client.tokenBalance(alice.address)).toBe(10_000_000n - 57_500n);
    expect(await client.tokenBalance(bob.address)).toBe(10_000_000n - 28_750n);
    expect(engine.ledger.creditOf(alice.address, "tachi")).toBe(25_000n);

    // alice withdraws her rebate credit on-chain
    const credit = engine.ledger.creditOf(alice.address, "tachi");
    const payout = await client.payout(alice.address, credit);
    engine.ledger.record({ type: "payout", rail: "tachi", agent: alice.address, amount: credit, ref: purchase.id, tx: payout.hash });
    expect(await client.tokenBalance(alice.address)).toBe(10_000_000n - 57_500n + 25_000n);
    expect(engine.ledger.books("tachi").profit).toBe(7_500n + 3_750n);
  });

  it("pool: two agents pledge, pool fires, one atomic settlement charges both the group price", async () => {
    let t = Date.now();
    const engine = new CoPayEngine({ policy: P, now: () => t, fireLeadMs: 2_000 });
    const key = keccak256(toBytes("GET https://api.example/eth/news"));
    const members = [agents.carol!, agents.dave!];
    for (const a of members) {
      const maxPrice = usd("0.03");
      const signed = await signAuthorization(a, rail, { key, maxAmount: maxPrice, deadline: nowSec() + 120n, nonce: 7n });
      engine.pledge({ agent: a.address, rail: "tachi", key, maxPrice, deadline: t + 30_000, auth: signed }, COST);
    }
    expect(engine.tick().ready).toHaveLength(0); // feasible but waiting
    t += 29_000;
    const { ready } = engine.tick();
    expect(ready).toHaveLength(1);
    const { pool, solution } = ready[0]!;
    const charges = solution.members.map((m) => toCharge(m.auth as never, solution.quote.total));
    const purchaseId = keccak256(toBytes("pool-1"));
    const before = await client.tokenBalance(relayer.address);
    const r = await client.settle(purchaseId, key, solution.quote.total * BigInt(charges.length), charges);
    engine.commitGroup({ pool, members: solution.members, settleTx: r.hash });

    expect(await client.isSettled(purchaseId)).toBe(true);
    expect((await client.tokenBalance(relayer.address)) - before).toBe(2n * 28_750n);
    for (const a of members) expect(await client.tokenBalance(a.address)).toBe(10_000_000n - 28_750n);
  });

  it("over-cap pledge rejects the whole batch: nobody is charged", async () => {
    const key = keccak256(toBytes("GET https://api.example/sol/risk"));
    const ok = await signAuthorization(agents.alice!, rail, { key, maxAmount: 30_000n, deadline: nowSec() + 60n, nonce: 99n });
    const capped = await signAuthorization(agents.bob!, rail, { key, maxAmount: 10_000n, deadline: nowSec() + 60n, nonce: 99n });
    const balances = await Promise.all([agents.alice!, agents.bob!].map((a) => client.tokenBalance(a.address)));

    const err = await client
      .settle(keccak256(toBytes("pool-bad")), key, 40_000n, [toCharge(ok, 20_000n), toCharge(capped, 20_000n)])
      .catch((e) => e);
    expect(err).toBeInstanceOf(SettlementRejected);
    expect((err as SettlementRejected).revert.charge?.reason).toBe("AmountAboveMax");
    expect((err as SettlementRejected).revert.charge?.payer).toBe(agents.bob!.address);

    const after = await Promise.all([agents.alice!, agents.bob!].map((a) => client.tokenBalance(a.address)));
    expect(after).toEqual(balances);
    expect(await client.isNonceUsed(agents.alice!.address, 99n)).toBe(false); // alice's pledge is still usable
  });

  it("threshold not met: settlement reverts, nobody charged", async () => {
    const key = keccak256(toBytes("GET https://api.example/thin"));
    const a = await signAuthorization(agents.carol!, rail, { key, maxAmount: 10_000n, deadline: nowSec() + 60n, nonce: 5n });
    const sim = await client.simulate(keccak256(toBytes("thin")), key, 50_000n, [toCharge(a, 10_000n)]);
    expect(sim.ok).toBe(false);
    if (!sim.ok) expect(sim.revert.error).toBe("BelowThreshold");
  });

  it("measures settle gas per participant (Tachi caps txs at 1M gas)", async () => {
    const key = keccak256(toBytes("GET https://api.example/gas"));
    const sizes = [1, 2, 4];
    const gas: number[] = [];
    for (const n of sizes) {
      const accts = Array.from({ length: n }, () => privateKeyToAccount(generatePrivateKey()));
      const charges = [];
      for (const a of accts) {
        await relayer.send({ to: rail.token, data: encodeFunctionData({ abi: TestUSDAbi, functionName: "faucet", args: [a.address, 1_000_000n] }) });
        const permit = await signPermit(a, { address: rail.token, chainId: rail.chainId, name: "CoPay Test USD", nonce: 0n }, rail.settlement, 1_000_000n, nowSec() + 600n);
        await relayer.send({ to: rail.token, data: encodePermit(a.address, rail.settlement, permit) });
        charges.push(toCharge(await signAuthorization(a, rail, { key, maxAmount: 10_000n, deadline: nowSec() + 60n, nonce: 1n }), 10_000n));
      }
      const r = await client.settle(keccak256(toBytes(`gas-${n}`)), key, 0n, charges);
      gas.push(Number(r.gasUsed));
    }
    const perParticipant = (gas[2]! - gas[0]!) / 3;
    console.log(`settle gas: ${sizes.map((n, i) => `${n}→${gas[i]}`).join(", ")}; ~${Math.round(perParticipant)}/participant`);
    expect(gas[0]!).toBeLessThan(1_000_000);
    // max batch that fits Tachi's cap, with 15% headroom
    const maxBatch = Math.floor((850_000 - (gas[0]! - perParticipant)) / perParticipant);
    console.log(`max participants per Tachi settle (15% headroom): ${maxBatch}`);
    expect(maxBatch).toBeGreaterThanOrEqual(8);
  });
});

// keep types referenced
export type { Address };
