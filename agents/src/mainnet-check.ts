/**
 * Live check of the mainnet gateway with real USDC, for cents: one agent buys a Hedera upstream and a
 * Base upstream (CoPay pays both upstreams itself), then asks again and gets its own copy back unpaid.
 *
 *   node --env-file=../.secrets/keys.env --import tsx agents/src/mainnet-check.ts [--url https://copay-mainnet.akuti.xyz] [--agent MAINNET_AGENT]
 */
import { parseArgs } from "node:util";
import { CoPay, type CoPayResult } from "@copay/sdk";
import { createPayer } from "@copay/sdk/payers";
import { privateKeyToAccount } from "viem/accounts";
import type { Hex } from "viem";

const { values: args } = parseArgs({
  options: { url: { type: "string", default: "https://copay-mainnet.akuti.xyz" }, agent: { type: "string", default: "MAINNET_AGENT" } },
});
const url = args.url!.replace(/\/$/, "");
const desc = (await (await fetch(url)).json()) as { rails: Array<{ id: string; network: string }> };
const rail = desc.rails.find((r) => r.network.startsWith("hedera:"));
if (!rail) throw new Error("gateway has no Hedera rail");
const network = rail.network.slice(7) as "testnet" | "mainnet";
const key = process.env[`${args.agent}_PRIVATE_KEY`] as Hex;
const accountId = process.env[`${args.agent}_HEDERA_ACCOUNT`];
if (!key || !accountId) throw new Error(`${args.agent}_PRIVATE_KEY / _HEDERA_ACCOUNT not set`);
// Cap every payment at 2 cents: the cheapest upstreams cost under one.
const x402 = await createPayer({ hedera: { accountId, privateKeyHex: key, network }, maxPerPaymentAtomic: "20000" });
const agent = new CoPay({ url, account: privateKeyToAccount(key), x402, defaults: { rail: rail.id } });
const hashscan = (tx?: string) => (tx ? `https://hashscan.io/${network}/transaction/${tx}` : "");

let failures = 0;
function show(label: string, r: CoPayResult, want: string) {
  const got = r.receipt?.decision ?? `status ${r.status}`;
  if (got !== want) failures++;
  console.log(`${got === want ? "ok  " : "FAIL"} ${label.padEnd(34)} ${got.padEnd(8)} paid $${r.receipt?.paidUsd ?? "-"}  ${hashscan(r.payment?.transaction)}`);
  if (got !== want) console.log(`     ${r.summary} ${JSON.stringify(r.data).slice(0, 300)}`);
}

console.log(`${url} (${rail.network}), agent ${accountId}`);
const hedera = await agent.fetch("usevouch-price", { pair: "HBAR-USDC" }, { maxAgeSeconds: 0, maxWaitSeconds: 0 });
show("Hedera upstream (usevouch-price)", hedera, "BUY_NOW");
const base = await agent.fetch(
  "coingecko-onchain-token-price",
  { addresses: "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2", network: "eth" },
  { maxAgeSeconds: 0, maxWaitSeconds: 0 },
);
show("Base upstream (coingecko token price)", base, "BUY_NOW");
show("same request again", await agent.fetch("usevouch-price", { pair: "HBAR-USDC" }, { maxAgeSeconds: 600, maxWaitSeconds: 0 }), "OWNED");

const stats = (await (await fetch(`${url}/v1/stats`)).json()) as { rails: Array<{ id: string; books: Record<string, unknown> }> };
console.log(`books: ${JSON.stringify(stats.rails.find((r) => r.id === rail.id)?.books)}`);
process.exit(failures ? 1 : 0);
