/**
 * Live end-to-end on Hedera testnet: agents pay CoPay in USDC via x402 (Blocky402 facilitator,
 * fees sponsored) and CoPay resells a real x402 service from the bazaar, paying it with its own USDC.
 *
 *   node --env-file=../.secrets/keys.env --import tsx agents/src/hedera-e2e.ts [--url http://localhost:8402] [--resource usevouch-price]
 */
import { parseArgs } from "node:util";
import { CoPay, type CoPayResult } from "@copay/sdk";
import { createPayer } from "@copay/sdk/payers";
import { privateKeyToAccount } from "viem/accounts";
import type { Hex } from "viem";

const { values: args } = parseArgs({ options: { url: { type: "string", default: "http://localhost:8402" }, resource: { type: "string", default: "usevouch-price" } } });
const url = args.url!;
const desc = (await (await fetch(url)).json()) as { rails: Array<{ id: string; network: string }> };
const rail = desc.rails.find((r) => r.network.startsWith("hedera:"))!;
const network = rail.network.split(":")[1] as "testnet" | "mainnet";
const hashscan = (tx?: string) => (tx ? `https://hashscan.io/${network}/transaction/${tx}` : "");

async function agent(name: string) {
  const key = process.env[`${name}_PRIVATE_KEY`] as Hex;
  const x402 = await createPayer({ hedera: { accountId: process.env[`${name}_HEDERA_ACCOUNT`]!, privateKeyHex: key, network }, maxPerPaymentAtomic: "100000" });
  return new CoPay({ url, account: privateKeyToAccount(key), x402, defaults: { rail: rail.id } });
}
const [alice, bob, carol] = await Promise.all(["ALICE", "BOB", "CAROL"].map(agent));
const r = (await alice!.catalog()).find((x) => x.id === args.resource);
if (!r) throw new Error(`${args.resource} not in catalog`);
console.log(`${r.id}: ${r.title} — upstream $${r.upstreamPriceUsd} (${r.source}), buy-now $${r.buyNowPriceUsd}`);
const params = r.example?.query ?? {};

const show = (who: string, x: CoPayResult) => {
  console.log(`  ${who.padEnd(6)} ${x.status}  ${x.summary}`);
  if (x.payment?.transaction) console.log(`         agent payment ${hashscan(x.payment.transaction)}`);
  if (x.receipt?.upstreamTx) console.log(`         CoPay → upstream ${hashscan(String(x.receipt.upstreamTx))}`);
};
const a = await alice!.fetch(r.id, params, { maxAgeSeconds: 120, maxWaitSeconds: 0 });
show("alice", a);
console.log(`         data: ${JSON.stringify(a.data).slice(0, 160)}`);
show("bob", await bob!.fetch(r.id, params, { maxAgeSeconds: 120, maxWaitSeconds: 0 }));
show("carol", await carol!.fetch(r.id, params, { maxAgeSeconds: 120, maxWaitSeconds: 0 }));
show("alice", await alice!.fetch(r.id, params, { maxAgeSeconds: 120 }));
console.log(`  alice credits: ${JSON.stringify((await alice!.account()).creditsUsd)}`);
const s = (await (await fetch(`${url}/v1/stats`)).json()) as { rails: Array<{ id: string; books: Record<string, unknown> }> };
console.log(`books on ${rail.id}: ${JSON.stringify(s.rails.find((x) => x.id === rail.id)!.books)}`);
