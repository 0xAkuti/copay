/**
 * Several agents on the mainnet gateway with real USDC, for cents:
 *   1. the first agent buys a fresh response (BUY_NOW);
 *   2. the others ask for the same data and get it at a shared price (HIT), rebating the first;
 *   3. all agents pledge for a new request and one settle charges them together (JOIN).
 * Pools need a USDC allowance to CoPaySettlement; agents sign it and CoPay pays the HBAR fee.
 *
 *   node --env-file=../.secrets/keys.env --import tsx agents/src/mainnet-fleet.ts [--agents MAINNET_AGENT,MAINNET_AGENT2,MAINNET_AGENT3] [--pool-only]
 *
 * CoPay pays an approval fee only for agents holding at least 0.1 USDC.
 */
import { parseArgs } from "node:util";
import { CoPay, type CoPayResult } from "@copay/sdk";
import { createPayer } from "@copay/sdk/payers";
import { privateKeyToAccount } from "viem/accounts";
import type { Hex } from "viem";

const { values: args } = parseArgs({
  options: {
    url: { type: "string", default: "https://copay-mainnet.akuti.xyz" },
    agents: { type: "string", default: "MAINNET_AGENT,MAINNET_AGENT2,MAINNET_AGENT3" },
    pool: { type: "boolean", default: true },
    "pool-only": { type: "boolean", default: false },
    "pool-asset": { type: "string", default: "BTC" },
  },
});
const url = args.url!.replace(/\/$/, "");
const desc = (await (await fetch(url)).json()) as { rails: Array<{ id: string; network: string; settlement?: string }> };
const rail = desc.rails.find((r) => r.network.startsWith("hedera:"));
if (!rail) throw new Error("gateway has no Hedera rail");
const network = rail.network.slice(7) as "testnet" | "mainnet";
const link = (tx?: string) => (tx ? `https://hashscan.io/${network}/transaction/${tx}` : "");

const agents = await Promise.all(
  args.agents!.split(",").map(async (name) => {
    const key = process.env[`${name}_PRIVATE_KEY`] as Hex;
    const accountId = process.env[`${name}_HEDERA_ACCOUNT`];
    if (!key || !accountId) throw new Error(`${name}_PRIVATE_KEY / _HEDERA_ACCOUNT not set`);
    // Cap every payment at 2 cents.
    const x402 = await createPayer({ hedera: { accountId, privateKeyHex: key, network }, maxPerPaymentAtomic: "20000" });
    const c = new CoPay({ url, account: privateKeyToAccount(key), x402, hederaKey: key, defaults: { rail: rail.id } });
    return { name: `${name.toLowerCase().replace("mainnet_", "")} ${accountId}`, c };
  }),
);

let failures = 0;
function show(who: string, r: CoPayResult, want: string[]) {
  const got = r.receipt?.decision ?? `status ${r.status}`;
  const ok = want.includes(got);
  if (!ok) failures++;
  const tx = r.payment?.transaction ?? r.receipt?.tx;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${who.padEnd(22)} ${got.padEnd(8)} paid $${r.receipt?.paidUsd ?? "-"}  ${r.summary ?? ""}`);
  if (tx) console.log(`       ${link(tx)}`);
  if (!ok) console.log(`       ${JSON.stringify(r.data).slice(0, 300)}`);
}

const [first, ...rest] = agents;
console.log(`${url} (${rail.network}), ${agents.length} agents`);
if (!args["pool-only"]) {
  console.log(`\n1. ${first!.name} buys a fresh HBAR price`);
  const q = { pair: "HBAR-USDC" };
  show(first!.name, await first!.c.fetch("usevouch-price", q, { maxAgeSeconds: 0, maxWaitSeconds: 0 }), ["BUY_NOW"]);

  console.log("\n2. the others want the same data, up to 5 minutes old: shared price, the first buyer is rebated");
  for (const a of rest) show(a.name, await a.c.fetch("usevouch-price", q, { maxAgeSeconds: 300, maxWaitSeconds: 0 }), ["HIT"]);
}

if (args.pool) {
  console.log(`\n3. pool: every agent approves ${rail.settlement} (CoPay pays the fee), then all pledge for one new request`);
  for (const { name, c } of agents) {
    const ob = await c.onboard(rail.id).catch((e) => ({ txs: {}, explorer: undefined, error: (e as Error).message }));
    const out = Object.entries(ob.explorer ?? ob.txs).map(([k, v]) => `${k} ${v}`).join("  ");
    console.log(`  ${name.padEnd(22)} ${out || ("error" in ob ? ob.error : "already approved")}`);
  }
  await new Promise((r) => setTimeout(r, 6000)); // the mirror node trails consensus
  // Pools only beat buying alone when the upstream costs well over the settle gas (~$0.005 + $0.0045 per member
  // on Hedera mainnet), so pool a $0.05 Glassnode metric. Pick an asset not bought in the last day.
  const pq = { a: args["pool-asset"]!, i: "24h" };
  const pooled = await Promise.all(
    agents.map(async ({ name, c }, i) => {
      await new Promise((r) => setTimeout(r, i * 500));
      return [name, await c.fetch("glassnode-sopr", pq, { maxAgeSeconds: 120, maxWaitSeconds: 30, maxPriceUsd: "0.035", fallbackToBuyNow: false })] as const;
    }),
  );
  for (const [n, r] of pooled) show(n, r, ["JOIN"]);
}

const stats = (await (await fetch(`${url}/v1/stats`)).json()) as { rails: Array<{ id: string; books: Record<string, unknown>; savingsUsd: string }> };
const b = stats.rails.find((r) => r.id === rail.id)!;
console.log(`\nbooks on ${rail.id}: ${JSON.stringify(b.books)}; agents saved $${b.savingsUsd}`);
for (const { name, c } of agents) console.log(`  ${name.padEnd(22)} credits ${JSON.stringify((await c.account()).creditsUsd)}`);
process.exit(failures ? 1 : 0);
