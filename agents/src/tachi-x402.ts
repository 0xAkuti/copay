/**
 * Live x402 batch-settlement and auth-capture on Tachi Signet through the CoPay gateway. Two fresh
 * agents onboard through the faucet; one pays three requests from a single channel deposit (vouchers
 * after the first), the other pays through the auth-capture escrow. Prints explorer links.
 * The gateway claims and settles the batch-settlement vouchers on its own interval (X402_CLAIM_INTERVAL_SECS).
 *
 *   node --import tsx agents/src/tachi-x402.ts [--url https://copay-testnet.akuti.xyz]
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { CoPay, type CoPayResult } from "@copay/sdk";
import { createPayer, type EvmScheme } from "@copay/sdk/payers";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

const { values: args } = parseArgs({ options: { url: { type: "string", default: "https://copay-testnet.akuti.xyz" } } });
const url = args.url!.replace(/\/$/, "");
const RAIL = "tachi";
const tx = (h?: string) => (h ? `https://signet.tachibtcscan.com/tx/${h.replace(/^0x/, "")}` : "-");

const desc = (await (await fetch(url)).json()) as { rails: Array<{ id: string; network: string; asset: string }> };
const tachi = desc.rails.find((r) => r.id === RAIL);
if (!tachi) throw new Error("gateway has no tachi rail");
const chainId = Number(tachi.network.split(":")[1]);
const channelDir = mkdtempSync(join(tmpdir(), "copay-channels-"));

async function agent(scheme: EvmScheme) {
  const account = privateKeyToAccount(generatePrivateKey());
  const x402 = await createPayer({ evm: { account, tokens: [{ chainId, token: tachi!.asset }], prefer: [scheme], channelDir }, maxPerPaymentAtomic: "1000000" });
  const c = new CoPay({ url, account, x402, defaults: { rail: RAIL } });
  const ob = await c.onboard(RAIL, { faucet: true });
  console.log(`  ${scheme.padEnd(16)} ${account.address}  ${Object.entries(ob.txs).map(([k, h]) => `${k} ${tx(h)}`).join("  ")}`);
  return c;
}
const show = (r: CoPayResult) =>
  console.log(`    ${String(r.status).padEnd(4)} ${r.receipt?.decision ?? ""} $${r.receipt?.paidUsd ?? "?"}  ${r.payment?.success ? "settled" : "not settled"}  ${tx(r.payment?.transaction)}`);

console.log(`tachi ${tachi.asset} via ${url}\n1. onboarding (faucet)`);
const batch = await agent("batch-settlement");
const capture = await agent("auth-capture");

console.log("\n2. batch-settlement: deposit on the first request, signed vouchers after");
for (const symbol of ["BTCUSDT", "ETHUSDT", "SOLUSDT"]) show(await batch.fetch("spot-price", { symbol }, { maxAgeSeconds: 0, maxWaitSeconds: 0 }));

console.log("\n3. auth-capture: held in escrow, captured once the data is served");
show(await capture.fetch("spot-price", { symbol: "BNBUSDT" }, { maxAgeSeconds: 0, maxWaitSeconds: 0 }));
