/**
 * Demo fleet: a few buyer agents with different freshness/patience needs share one CoPay gateway.
 * Prints every decision and, at the end, what each agent paid vs. buying alone.
 *
 *   node --env-file=../.secrets/keys.env --import tsx agents/src/fleet.ts [--url http://localhost:8402] [--rounds 6] [--rail tachi]
 *
 * Agents: ALICE/BOB/CAROL(/DEPLOYER) keys from env. Hedera payments use <NAME>_HEDERA_ACCOUNT when set.
 */
import { parseArgs } from "node:util";
import { CoPay, toMicros, type CatalogEntry, type CoPayResult } from "@copay/sdk";
import { createPayer, type PayerConfig } from "@copay/sdk/payers";
import { privateKeyToAccount } from "viem/accounts";
import type { Hex } from "viem";

const { values: args } = parseArgs({
  options: { url: { type: "string", default: "http://localhost:8402" }, rounds: { type: "string", default: "6" }, rail: { type: "string" }, gap: { type: "string", default: "4" } },
});

interface Persona {
  name: string;
  env: string;
  role: string;
  /** Freshness as a multiple of the resource's default max age. */
  freshness: number;
  /** Seconds the agent is willing to wait for a pool. */
  patience: number;
  /** Most it pays as a fraction of the buy-now price (1 = will buy alone). */
  budget: number;
  tags: string[];
}

const PERSONAS: Persona[] = [
  { name: "alice", env: "ALICE", role: "latency-sensitive trader", freshness: 0.5, patience: 0, budget: 1, tags: ["market-data"] },
  { name: "bob", env: "BOB", role: "portfolio rebalancer", freshness: 2, patience: 8, budget: 1, tags: ["market-data", "defi"] },
  { name: "carol", env: "CAROL", role: "research agent", freshness: 6, patience: 20, budget: 0.6, tags: ["market-data", "news", "defi"] },
  { name: "dave", env: "DEPLOYER", role: "dashboard bot", freshness: 4, patience: 10, budget: 0.8, tags: ["market-data", "news"] },
];

const url = args.url!;
const descriptor = (await (await fetch(url)).json()) as { name: string; rails: Array<{ id: string; network: string; asset: string; token: string }> };
const catalog = (await new CoPay({ url }).catalog()).filter((r) => r.method === "GET" && r.example?.query);
if (!catalog.length) throw new Error("catalog has no GET resources with examples");
console.log(`${descriptor.name} at ${url}: rails ${descriptor.rails.map((r) => r.id).join(", ")}; ${catalog.length} resources\n`);

interface Agent {
  p: Persona;
  copay: CoPay;
  tasks: CatalogEntry[];
  paid: bigint;
  direct: bigint;
  log: Record<string, number>;
}

const agents: Agent[] = [];
for (const p of PERSONAS) {
  const key = process.env[`${p.env}_PRIVATE_KEY`] as Hex | undefined;
  if (!key) continue;
  const account = privateKeyToAccount(key);
  const evmTokens = descriptor.rails
    .filter((r) => r.network.startsWith("eip155:"))
    .map((r) => ({ chainId: Number(r.network.split(":")[1]), token: r.asset }));
  const hederaRail = descriptor.rails.find((r) => r.network.startsWith("hedera:"));
  const hederaAccount = process.env[`${p.env}_HEDERA_ACCOUNT`];
  const cfg: PayerConfig = {
    evm: evmTokens.length ? { account, tokens: evmTokens } : undefined,
    hedera: hederaRail && hederaAccount ? { accountId: hederaAccount, privateKeyHex: key, network: hederaRail.network.split(":")[1] as "testnet" } : undefined,
    maxPerPaymentAtomic: "500000",
  };
  if (!cfg.evm && !cfg.hedera) continue;
  // With --rail, only agents that can pay on that rail take part.
  const forced = args.rail ? descriptor.rails.find((r) => r.id === args.rail || r.network === args.rail) : undefined;
  if (forced && !(forced.network.startsWith("hedera:") ? cfg.hedera : cfg.evm)) continue;
  const tasks = catalog.filter((r) => r.tags?.some((t) => p.tags.includes(t)));
  agents.push({ p, copay: new CoPay({ url, account, x402: await createPayer(cfg) }), tasks: tasks.length ? tasks : catalog, paid: 0n, direct: 0n, log: {} });
}
if (!agents.length) throw new Error("no agent keys in env (ALICE_PRIVATE_KEY, ...)");

const usd = (m: bigint) => `$${(Number(m) / 1e6).toFixed(4)}`;
const rounds = Number(args.rounds);
const gapMs = Number(args.gap) * 1000;

async function step(a: Agent, round: number) {
  // Everyone tends to look at the same popular resources: that is where pooling pays off.
  const r = a.tasks[round % Math.min(a.tasks.length, 2)]!;
  const buyNow = toMicros(r.buyNowPriceUsd);
  const opts = {
    maxAgeSeconds: Math.max(5, Math.round(r.defaultMaxAgeSeconds * a.p.freshness)),
    maxWaitSeconds: a.p.patience,
    maxPriceUsd: (Number(buyNow) * a.p.budget / 1e6).toFixed(6),
    rail: args.rail,
  };
  const t0 = Date.now();
  let res: CoPayResult;
  try {
    res = await a.copay.fetch(r.id, r.example!.query!, opts);
  } catch (e) {
    console.log(`  ${a.p.name.padEnd(6)} ${r.id.padEnd(22)} error: ${(e as Error).message.slice(0, 120)}`);
    return;
  }
  // Cash actually sent: the price minus whatever rebate credits covered.
  const paid = res.receipt?.paidUsd ? toMicros(res.receipt.paidUsd) - toMicros(res.receipt.creditUsedUsd ?? "0") : 0n;
  const kind = res.receipt?.decision ?? (res.status === 408 ? "NO_POOL" : `HTTP_${res.status}`);
  // Re-reading data you already own is free either way, so it doesn't count toward "alone".
  if (res.ok && kind !== "OWNED") {
    a.paid += paid;
    a.direct += buyNow;
  }
  a.log[kind] = (a.log[kind] ?? 0) + 1;
  console.log(`  ${a.p.name.padEnd(6)} ${r.id.padEnd(22)} ${String(Date.now() - t0).padStart(5)}ms  ${res.summary}`);
}

for (let i = 0; i < rounds; i++) {
  console.log(`round ${i + 1}/${rounds}`);
  await Promise.all(agents.map((a, j) => new Promise((ok) => setTimeout(ok, j * 300)).then(() => step(a, i))));
  if (i < rounds - 1) await new Promise((ok) => setTimeout(ok, gapMs));
}

// Net cost = cash sent − credits still held (withdrawable). Saved is vs. every agent buying alone.
console.log("\nagent   role                         cash      alone     saved   credits     decisions");
for (const a of agents) {
  const acct = await a.copay.account().catch(() => ({ creditsUsd: {} as Record<string, string> }));
  const credits = Object.values(acct.creditsUsd).reduce((s, v) => s + toMicros(v), 0n);
  const saved = a.direct ? Number(((a.direct - (a.paid - credits)) * 1000n) / a.direct) / 10 : 0;
  console.log(
    `${a.p.name.padEnd(7)} ${a.p.role.padEnd(28)} ${usd(a.paid).padStart(8)}  ${usd(a.direct).padStart(8)}  ${`${saved.toFixed(1)}%`.padStart(6)}  ${usd(credits).padStart(8)}   ${JSON.stringify(a.log)}`,
  );
}
const stats = (await (await fetch(`${url}/v1/stats`)).json()) as { rails: Array<{ id: string; books: Record<string, unknown>; savingsUsd: string }> };
for (const r of stats.rails) console.log(`\nCoPay books on ${r.id}: ${JSON.stringify(r.books)}; agents saved $${r.savingsUsd}`);
