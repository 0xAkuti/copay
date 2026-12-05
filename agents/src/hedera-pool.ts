/**
 * Live pool on Hedera through the CoPay gateway: three agents approve CoPay's settlement contract
 * gaslessly (they sign a USDC allowance, CoPay pays the HBAR fee), then pledge for the same data;
 * the pool fires and settles all three in one transaction over real testnet USDC.
 *
 *   node --env-file=../.secrets/keys.env --import tsx agents/src/hedera-pool.ts [--url http://localhost:8402] [--resource coin-markets]
 */
import { parseArgs } from "node:util";
import { CoPay, type CoPayResult } from "@copay/sdk";
import { createPayer } from "@copay/sdk/payers";
import { privateKeyToAccount } from "viem/accounts";
import type { Hex } from "viem";

const { values: args } = parseArgs({ options: { url: { type: "string", default: "http://localhost:8402" }, resource: { type: "string", default: "coin-markets" } } });
const url = args.url!;
const desc = (await (await fetch(url)).json()) as { rails: Array<{ id: string; network: string; settlement?: string }> };
const rail = desc.rails.find((r) => r.network.startsWith("hedera:") && r.settlement);
if (!rail) throw new Error("gateway has no Hedera rail with pools");
const network = rail.network.slice(7) as "testnet" | "mainnet";
const hashscan = `https://hashscan.io/${network}`;
const link = (tx?: string) => (tx ? `${hashscan}/transaction/${tx}` : "");

async function agent(name: string) {
  const key = process.env[`${name}_PRIVATE_KEY`] as Hex;
  const accountId = process.env[`${name}_HEDERA_ACCOUNT`];
  const account = privateKeyToAccount(key);
  const x402 = accountId ? await createPayer({ hedera: { accountId, privateKeyHex: key, network }, maxPerPaymentAtomic: "200000" }) : undefined;
  return { name: name.toLowerCase(), c: new CoPay({ url, account, x402, hederaKey: key, defaults: { rail: rail!.id } }) };
}
const agents = await Promise.all(["ALICE", "BOB", "CAROL"].map(agent));
const show = (who: string, r: CoPayResult) => console.log(`  ${who.padEnd(6)} ${String(r.status).padEnd(4)} ${r.summary}${r.receipt?.tx ? `\n         ${link(r.receipt.tx)}` : ""}`);

console.log(`1. gasless onboarding on ${rail.id}: each agent signs a USDC allowance for ${rail.settlement}, CoPay pays the fee`);
for (const { name, c } of agents) {
  const ob = await c.onboard(rail.id).catch((e) => ({ ok: false, txs: {}, explorer: undefined, error: (e as Error).message, body: (e as { body?: unknown }).body }));
  const out = Object.entries(ob.explorer ?? ob.txs).map(([k, v]) => `${k} ${v}`).join("  ");
  console.log(`  ${name.padEnd(6)} ${out || ("error" in ob ? `${ob.error} ${JSON.stringify(ob.body)}` : "already approved")}`);
}
// The mirror node (which the gateway reads) trails consensus by a few seconds.
await new Promise((r) => setTimeout(r, 6000));

const q = { ids: "bitcoin,ethereum,hedera-hashgraph", vs_currencies: "usd", t: String(Date.now()) };
console.log(`\n2. pool: alice, bob and carol pledge for the same ${args.resource}; one settle charges all three`);
const pooled = await Promise.all(
  agents.map(async ({ name, c }, i) => {
    await new Promise((r) => setTimeout(r, i * 500));
    return [name, await c.fetch(args.resource!, q, { maxAgeSeconds: 120, maxWaitSeconds: 30, maxPriceUsd: "0.05", fallbackToBuyNow: false })] as const;
  }),
);
for (const [n, r] of pooled) show(n, r);

const s = (await (await fetch(`${url}/v1/stats`)).json()) as { rails: Array<{ id: string; books: Record<string, unknown>; savingsUsd: string }> };
const b = s.rails.find((r) => r.id === rail.id)!;
console.log(`\nbooks on ${rail.id}: ${JSON.stringify(b.books)}; agents saved $${b.savingsUsd}`);
