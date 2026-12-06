/**
 * Get CoPay's resources listed in the x402 bazaar of its Hedera facilitator (Blocky402).
 * A facilitator catalogs a resource when it settles a payment for it, so this makes one paid
 * request per resource (Hedera USDC, from the first agent that doesn't already own a fresh copy),
 * then checks the facilitator's discovery endpoint.
 *
 *   node --env-file=../.secrets/keys.env --import tsx agents/src/bazaar-list.ts --url https://copay-testnet.akuti.xyz [id ...]
 */
import { parseArgs } from "node:util";
import { CoPay } from "@copay/sdk";
import { createPayer } from "@copay/sdk/payers";
import { privateKeyToAccount } from "viem/accounts";
import type { Hex } from "viem";

const { values: args, positionals } = parseArgs({ options: { url: { type: "string", default: "http://localhost:8402" } }, allowPositionals: true });
const url = args.url!.replace(/\/$/, "");
const desc = (await (await fetch(url)).json()) as { rails: Array<{ id: string; network: string }> };
const rail = desc.rails.find((r) => r.network.startsWith("hedera:"))!;
const network = rail.network.split(":")[1] as "testnet" | "mainnet";
const facilitator = network === "mainnet" ? "https://api.blocky402.com" : "https://api.testnet.blocky402.com";

async function agent(name: string) {
  const key = process.env[`${name}_PRIVATE_KEY`] as Hex;
  const x402 = await createPayer({ hedera: { accountId: process.env[`${name}_HEDERA_ACCOUNT`]!, privateKeyHex: key, network }, maxPerPaymentAtomic: "100000" });
  return new CoPay({ url, account: privateKeyToAccount(key), x402, defaults: { rail: rail.id } });
}
const agents = await Promise.all(["ALICE", "BOB", "CAROL"].map(agent));
const catalog = await agents[0]!.catalog();
const wanted = positionals.length ? catalog.filter((r) => positionals.includes(r.id)) : catalog;

for (const r of wanted) {
  let line = `${r.id.padEnd(32)} `;
  for (const a of agents) {
    const x = await a.fetch(r.id, r.example?.query ?? {}, { maxAgeSeconds: 3600, maxWaitSeconds: 0, body: r.example?.body });
    if (x.receipt?.decision === "OWNED") continue; // already paid for: try the next agent
    line += x.payment?.success ? `${x.receipt?.decision} paid $${x.receipt?.paidUsd}` : `${x.status} ${x.summary}`;
    break;
  }
  console.log(line);
}

// Facilitators index asynchronously; give it a moment, then look for our URLs.
await new Promise((r) => setTimeout(r, 5_000));
const listed: Array<{ resource: string; accepts?: Array<{ amount: string }> }> = [];
for (let offset = 0; offset < 1000; offset += 100) {
  const page = (await (await fetch(`${facilitator}/discovery/resources?limit=100&offset=${offset}`)).json()) as { items?: typeof listed; pagination?: { total?: number } };
  listed.push(...(page.items ?? []));
  if (!page.items?.length || offset + 100 >= (page.pagination?.total ?? 0)) break;
}
const ours = listed.filter((i) => i.resource.startsWith(url));
console.log(`\n${ours.length} CoPay resource(s) in ${facilitator}/discovery/resources:`);
for (const i of ours) console.log(`  ${i.resource}  (last price ${i.accepts?.[0]?.amount ?? "?"} micro-USDC)`);
