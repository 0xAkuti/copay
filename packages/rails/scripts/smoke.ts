/**
 * Smoke test on a deployed network: two gasless agents (ALICE, BOB) buy the same request.
 * BUY-NOW then HIT, each settled on-chain; prints explorer links and the HBAR/sats cost per step.
 *
 *   node --env-file=../.secrets/keys.env --import tsx packages/rails/scripts/smoke.ts hedera-testnet
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createPublicClient, encodeFunctionData, http, keccak256, toBytes, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { CoPayEngine, formatUsd, usd } from "@copay/core";
import { TestUSDAbi } from "../src/artifacts.ts";
import { networkByName, transportFor, type Deployment } from "../src/networks.ts";
import { TachiTransport } from "../src/tachiTransport.ts";
import { SettlementClient, encodePermit, signAuthorization, signPermit, toCharge } from "../src/settlement.ts";

const net = networkByName(process.argv[2] ?? "hedera-testnet");
const dep = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../../deployments", `${net.name}.json`), "utf8"),
) as Deployment;
const t = transportFor(net, process.env.COPAY_PRIVATE_KEY as Hex);
const rail = { id: dep.rail, chainId: dep.chainId, settlement: dep.settlement, token: dep.token, tokenSymbol: dep.tokenSymbol, decimals: 6 };
const client = new SettlementClient(rail, t);
const alice = privateKeyToAccount(process.env.ALICE_PRIVATE_KEY as Hex);
const bob = privateKeyToAccount(process.env.BOB_PRIVATE_KEY as Hex);
const nowSec = () => BigInt(Math.floor(Date.now() / 1000));

const pub = net.kind === "viem" ? createPublicClient({ transport: http(net.rpcUrl) }) : undefined;
// Native balance in the chain's display unit: HBAR/ETH (18 decimals) on viem chains, sats on Tachi.
const unit = t instanceof TachiTransport ? { name: "sats", decimals: 0, digits: 0 } : { name: "native", decimals: 18, digits: 4 };
const native = async () =>
  t instanceof TachiTransport ? await t.balanceSats() : pub ? await pub.getBalance({ address: t.address }) : 0n;
async function step<T>(label: string, fn: () => Promise<T & { hash?: Hex; gasUsed?: bigint }>): Promise<T> {
  const before = await native();
  const r = await fn();
  const spent = before - (await native());
  console.log(
    `${label.padEnd(22)} gas ${String(r.gasUsed ?? "-").padStart(7)}  cost ${(Number(spent) / 10 ** unit.decimals).toFixed(unit.digits)} ${unit.name}  ${r.hash ? net.explorerTx(r.hash) : ""}`,
  );
  return r;
}

console.log(`smoke on ${net.name}: settlement ${dep.settlement}, token ${dep.token} (${dep.tokenSymbol})`);
for (const a of [alice, bob]) {
  if ((await client.tokenBalance(a.address)) < 1_000_000n && dep.tokenIsTestUSD) {
    await step(`faucet ${a.address.slice(0, 8)}`, () =>
      t.send({ to: dep.token, data: encodeFunctionData({ abi: TestUSDAbi, functionName: "faucet", args: [a.address, 10_000_000n] }) }),
    );
  }
  if ((await client.allowance(a.address)) < 1_000_000n) {
    // Real USDC has no permit: approve the settlement contract first (gaslessly via POST /v1/onboard/<rail>).
    if (!dep.tokenIsTestUSD) throw new Error(`${a.address} has not approved ${dep.settlement} for ${dep.tokenSymbol}; onboard it first`);
    const nonceData = encodeFunctionData({ abi: TestUSDAbi, functionName: "nonces", args: [a.address] });
    const nonce = BigInt((await t.call({ to: dep.token, data: nonceData })).data);
    const p = await signPermit(a, { address: dep.token, chainId: dep.chainId, name: "CoPay Test USD", nonce }, dep.settlement, 100_000_000n, nowSec() + 3600n);
    await step(`permit ${a.address.slice(0, 8)}`, () => t.send({ to: dep.token, data: encodePermit(a.address, dep.settlement, p) }));
  }
}

const engine = new CoPayEngine();
const key = keccak256(toBytes(`GET https://api.copay.dev/smoke?ts=${Date.now()}`));
const cost = usd("0.05");

const d1 = engine.decide({ agent: alice.address, rail: dep.rail, key, cost, maxAgeMs: 60_000, maxWaitMs: 0 });
if (d1.kind !== "BUY_NOW") throw new Error(d1.kind);
const a1 = await signAuthorization(alice, rail, { key, maxAmount: d1.due, deadline: nowSec() + 300n, nonce: BigInt(Date.now()) });
const r1 = await step("settle BUY-NOW alice", () => client.settle(keccak256(toBytes(`buy-${key}`)), key, d1.due, [toCharge(a1, d1.due)]));
const p = engine.commitBuyNow({ agent: alice.address, rail: dep.rail, key, cost }, { cash: d1.due, credit: 0n, tx: r1.hash });

const d2 = engine.decide({ agent: bob.address, rail: dep.rail, key, cost, maxAgeMs: 60_000, maxWaitMs: 0 });
if (d2.kind !== "HIT") throw new Error(d2.kind);
const a2 = await signAuthorization(bob, rail, { key, maxAmount: d2.due, deadline: nowSec() + 300n, nonce: BigInt(Date.now()) });
await step("settle HIT bob", () => client.settle(keccak256(toBytes(`hit-${key}`)), key, d2.due, [toCharge(a2, d2.due)]));
engine.commitHit(bob.address, p.id, { cash: d2.due, credit: 0n });

const b = engine.ledger.books(dep.rail);
console.log(`alice paid $${formatUsd(d1.due)}, bob paid $${formatUsd(d2.due)}, alice rebate credit $${formatUsd(engine.ledger.creditOf(alice.address, dep.rail))}`);
console.log(`books: cashIn $${formatUsd(b.cashIn)} costs $${formatUsd(b.costs)} liabilities $${formatUsd(b.liabilities)} profit $${formatUsd(b.profit)}`);
