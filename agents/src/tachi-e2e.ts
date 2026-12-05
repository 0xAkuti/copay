/**
 * Live end-to-end on Tachi Signet through the CoPay gateway: gasless onboarding, x402 buy-now,
 * shared HIT, a pooled purchase settled in one Tachi tx (with an unfunded member dropped), and a
 * pool that lapses without charging anyone. Prints explorer links for every on-chain step.
 *
 *   node --env-file=../.secrets/keys.env --import tsx agents/src/tachi-e2e.ts [--url http://localhost:8402]
 */
import { parseArgs } from "node:util";
import { CoPay, type CoPayResult } from "@copay/sdk";
import { createPayer } from "@copay/sdk/payers";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import type { Hex } from "viem";

const { values: args } = parseArgs({ options: { url: { type: "string", default: "http://localhost:8402" } } });
const url = args.url!;
const RAIL = "tachi";
const tx = (h?: string) => (h ? `https://signet.tachibtcscan.com/tx/${h.replace(/^0x/, "")}` : "");

const desc = (await (await fetch(url)).json()) as { rails: Array<{ id: string; network: string; asset: string }> };
const tachi = desc.rails.find((r) => r.id === RAIL);
if (!tachi) throw new Error("gateway has no tachi rail (ENABLE_TACHI=1)");
const chainId = Number(tachi.network.split(":")[1]);

async function agent(a: PrivateKeyAccount) {
  const x402 = await createPayer({ evm: { account: a, tokens: [{ chainId, token: tachi!.asset }] }, maxPerPaymentAtomic: "200000" });
  return new CoPay({ url, account: a, x402, defaults: { rail: RAIL } });
}
const key = (n: string) => privateKeyToAccount(process.env[`${n}_PRIVATE_KEY`] as Hex);
const alice = await agent(key("ALICE"));
const bob = await agent(key("BOB"));
const carol = await agent(key("CAROL"));
const dave = await agent(key("DEPLOYER"));
const mallory = await agent(privateKeyToAccount(generatePrivateKey())); // never funded

const show = (who: string, r: CoPayResult) =>
  console.log(`  ${who.padEnd(8)} ${String(r.status).padEnd(4)} ${r.summary}${r.receipt?.tx ? `\n           ${tx(r.receipt.tx)}` : ""}`);

console.log("1. gasless onboarding (CoPay relays permit + test faucet)");
for (const [n, c] of [["carol", carol], ["dave", dave]] as const) {
  const ob = await c.onboard(RAIL, { faucet: true }).catch((e) => ({ ok: false, txs: {}, error: (e as Error).message }));
  console.log(`  ${n.padEnd(8)} ${Object.entries(ob.txs).map(([k, h]) => `${k} ${tx(h)}`).join("  ") || ("error" in ob ? ob.error : "already set up")}`);
}
for (const [n, c] of [["alice", alice], ["bob", bob]] as const) await c.onboard(RAIL, { faucet: true }).catch(() => console.log(`  ${n} already onboarded`));

const sym = `BTCUSDT`;
console.log("\n2. x402 buy-now on Tachi (EIP-3009, CoPay as facilitator), then a shared HIT");
show("alice", await alice.fetch("spot-price", { symbol: sym }, { maxAgeSeconds: 30, maxWaitSeconds: 0 }));
show("bob", await bob.fetch("spot-price", { symbol: sym }, { maxAgeSeconds: 30, maxWaitSeconds: 0 }));

console.log("\n3. pool: carol + dave + mallory (unfunded) pledge; mallory is dropped, the rest settle in one tx");
const ids = `bitcoin,ethereum,hedera-hashgraph,${Date.now() % 1000}`.split(",").slice(0, 3).join(",");
const q = { ids, vs_currencies: "usd", include_24hr_change: "true", t: String(Date.now()) };
const pooled = await Promise.all(
  ([["carol", carol], ["dave", dave], ["mallory", mallory]] as const).map(async ([n, c], i) => {
    await new Promise((r) => setTimeout(r, i * 400));
    return [n, await c.fetch("coin-markets", q, { maxAgeSeconds: 120, maxWaitSeconds: 20, maxPriceUsd: "0.02", fallbackToBuyNow: false })] as const;
  }),
);
for (const [n, r] of pooled) show(n, r);

console.log("\n4. lapse: bob pledges below any feasible price; pool never forms, nobody is charged");
show("bob", await bob.fetch("fear-greed", { limit: "1", t: String(Date.now()) }, { maxWaitSeconds: 8, maxPriceUsd: "0.005", fallbackToBuyNow: false }));

const s = (await (await fetch(`${url}/v1/stats`)).json()) as { rails: Array<{ id: string; books: Record<string, unknown>; savingsUsd: string }> };
const t = s.rails.find((r) => r.id === RAIL)!;
console.log(`\nbooks on tachi: ${JSON.stringify(t.books)}; agents saved $${t.savingsUsd}`);
