/**
 * The CoPay agent keeps its live ENS records (`copay.pricing`, `copay.stats`) current, signing with its own
 * operator key. ENSv2 Enhanced Access Control lets that key set exactly these two records, nothing else.
 *
 *   node --env-file=../.secrets/keys.env --import tsx packages/ens/scripts/live-records.ts --rpc <mainnet rpc> [--every-hours 6]
 *
 * Reads the name and resolver from deployments/ens-mainnet.json and the numbers from the gateway it points to.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createPublicClient, createWalletClient, http, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { mainnet } from "viem/chains";
import { dnsEncode } from "../src/encoding.ts";
import { discoverCoPay } from "../src/discover.ts";
import { liveRecords, liveRecordsCall } from "../src/live.ts";

const { values: a } = parseArgs({ options: { rpc: { type: "string" }, "every-hours": { type: "string" }, deployment: { type: "string", default: "ens-mainnet.json" } } });
if (!a.rpc) throw new Error("pass --rpc <mainnet rpc>");
const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const dep = JSON.parse(readFileSync(join(root, "deployments", a.deployment!), "utf8")) as { name: string; resolver: Address };
const operator = privateKeyToAccount(process.env.COPAY_PRIVATE_KEY as Hex);
const pub = createPublicClient({ chain: mainnet, transport: http(a.rpc) });
const wallet = createWalletClient({ account: operator, chain: mainnet, transport: http(a.rpc) });

async function update() {
  const { gatewayUrl } = await discoverCoPay(pub, dep.name);
  const records = await liveRecords(gatewayUrl);
  const hash = await wallet.sendTransaction({ to: dep.resolver, data: liveRecordsCall(dnsEncode(dep.name), records) });
  const r = await pub.waitForTransactionReceipt({ hash });
  console.log(`${new Date().toISOString()} ${dep.name} live records ${r.status} gas ${r.gasUsed} https://etherscan.io/tx/${hash}`);
}

await update();
if (a["every-hours"]) setInterval(() => update().catch((e) => console.error(`update failed: ${(e as Error).message}`)), Number(a["every-hours"]) * 3_600_000);
