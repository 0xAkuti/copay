/**
 * Deploy the facet-split x402 batch-settlement and auth-capture contracts (plus their EIP-3009
 * collectors) for the token in deployments/<network>.json, and write deployments/<network>-x402.json.
 * Every transaction stays under Tachi's 1M gas cap. Rerunning resumes a partial deployment.
 *
 *   node --env-file=../.secrets/keys.env --import tsx packages/rails/scripts/deploy-x402.ts <network> [--dry-run]
 *
 * Signs with X402_DEPLOYER_PRIVATE_KEY if set, else COPAY_PRIVATE_KEY. The contracts have no owner,
 * so the deployer key has no further role. --dry-run only simulates each deploy and prints its gas.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { encodeDeployData, getAddress, type Hex } from "viem";
import { networkByName, transportFor, type Deployment } from "../src/networks.ts";
import { deployX402 } from "../src/x402.ts";
import { X402Artifacts, type X402ArtifactName } from "../src/x402Artifacts.ts";
import { TachiTransport } from "../src/tachiTransport.ts";

const [, , netName, ...flags] = process.argv;
if (!netName) throw new Error("usage: deploy-x402.ts <network> [--dry-run]");
const net = networkByName(netName);
const key = (process.env.X402_DEPLOYER_PRIVATE_KEY ?? process.env.COPAY_PRIVATE_KEY) as Hex | undefined;
if (!key) throw new Error("X402_DEPLOYER_PRIVATE_KEY or COPAY_PRIVATE_KEY not set (use --env-file)");

const dir = join(dirname(fileURLToPath(import.meta.url)), "../../../deployments");
const base = JSON.parse(readFileSync(join(dir, `${net.name}.json`), "utf8")) as Deployment;
const out = join(dir, `${net.name}-x402.json`);
const t = transportFor(net, key, process.env.RPC_URL);
console.log(`x402 contracts on ${net.name} (chain ${net.chainId}) for ${base.tokenSymbol} ${base.token}, from ${t.address}`);
if (t instanceof TachiTransport) console.log(`balance ${await t.balanceSats()} sats`);

if (flags.includes("--dry-run")) {
  const x = "0x000000000000000000000000000000000000dEaD";
  for (const [name, a] of Object.entries(X402Artifacts)) {
    const ctor = a.abi.find((e) => e.type === "constructor") as { inputs: unknown[] } | undefined;
    const args = (ctor?.inputs ?? []).map(() => x);
    const r = await t.call({ data: encodeDeployData({ abi: a.abi, bytecode: a.bytecode as Hex, args } as unknown as Parameters<typeof encodeDeployData>[0]) });
    console.log(`  ${(name as X402ArtifactName).padEnd(24)} ${r.ok ? `${r.gasUsed} gas` : "FAILS (over the gas cap?)"}`);
  }
  process.exit(0);
}

const resume = existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : undefined;
if (resume && getAddress(resume.token) !== getAddress(base.token)) throw new Error(`${out} is for another token; move it away first`);
if (resume?.authCapture?.operatorRefundCollector) {
  console.log(`already complete: ${out}`);
  process.exit(0);
}
const save = (d: unknown) => writeFileSync(out, JSON.stringify(d, null, 2) + "\n");
const d = await deployX402(t, { network: net.name, token: base.token, resume, onProgress: save, log: (l) => console.log(l) });
d.deployedAt = new Date().toISOString();
save(d);
console.log(`wrote ${out}`);
if (t instanceof TachiTransport) console.log(`balance ${await t.balanceSats()} sats`);
