/**
 * Deploy TestUSD (if needed) and CoPaySettlement to a network and write deployments/<network>.json.
 *
 *   node --env-file=../.secrets/keys.env --import tsx packages/rails/scripts/deploy.ts <network> [--usdc]
 *
 * The CoPay key deploys and becomes owner, relayer and treasury. --usdc uses the chain's native USDC
 * instead of deploying TestUSD.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Hex } from "viem";
import { deploySettlement, deployTestUSD } from "../src/settlement.ts";
import { networkByName, transportFor, type Deployment } from "../src/networks.ts";

const [, , netName, ...flags] = process.argv;
if (!netName) throw new Error("usage: deploy.ts <network> [--usdc]");
const net = networkByName(netName);
const key = process.env.COPAY_PRIVATE_KEY as Hex | undefined;
if (!key) throw new Error("COPAY_PRIVATE_KEY not set (use --env-file)");

const t = transportFor(net, key, process.env.RPC_URL);
const me = t.address;
console.log(`deploying to ${net.name} (chain ${net.chainId}) from ${me}`);

const txs: Record<string, Hex> = {};
let token = net.usdc;
let tokenIsTestUSD = false;
if (!flags.includes("--usdc") || !token) {
  const d = await deployTestUSD(t, me);
  token = d.address;
  tokenIsTestUSD = true;
  txs.testUSD = d.receipt.hash;
  console.log(`TestUSD          ${token}  gas ${d.receipt.gasUsed}  ${net.explorerTx(d.receipt.hash)}`);
}
const s = await deploySettlement(t, { token: token!, treasury: me, relayer: me, owner: me });
txs.settlement = s.receipt.hash;
console.log(`CoPaySettlement  ${s.address}  gas ${s.receipt.gasUsed}  ${net.explorerTx(s.receipt.hash)}`);

const dep: Deployment = {
  network: net.name,
  rail: net.rail,
  chainId: net.chainId,
  settlement: s.address,
  token: token!,
  tokenSymbol: tokenIsTestUSD ? "tUSD" : "USDC",
  tokenIsTestUSD,
  owner: me,
  relayer: me,
  treasury: me,
  deployedAt: new Date().toISOString(),
  txs,
};
const out = join(dirname(fileURLToPath(import.meta.url)), "../../../deployments", `${net.name}.json`);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(dep, null, 2) + "\n");
console.log(`wrote ${out}`);
