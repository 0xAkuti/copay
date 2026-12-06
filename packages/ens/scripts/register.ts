/**
 * Register CoPay's ENSv2 name with a PermissionedResolver, publish agent records, and delegate the
 * live records to the CoPay operator key (Enhanced Access Control). Idempotent: rerun to resume.
 *
 *   # rehearsal on a local mainnet fork (funds the owner automatically)
 *   node --env-file=../.secrets/keys.env --import tsx packages/ens/scripts/register.ts --fork
 *   # for real (owner = DEPLOYER needs ~8.1 USDC + a little ETH on mainnet)
 *   node --env-file=../.secrets/keys.env --import tsx packages/ens/scripts/register.ts --rpc https://...
 *
 * Options: --label copayagent  --gateway https://...  --mcp https://.../mcp  --years 1 | --days 60 (min 28)
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  createPublicClient,
  createWalletClient,
  encodeAbiParameters,
  encodeFunctionData,
  http,
  keccak256,
  pad,
  toHex,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { mainnet } from "viem/chains";
import { agentRegistrationKey, dnsEncode } from "../src/encoding.ts";
import { ENSV2, OWNER_ROLES, ROLE, erc20Abi, ethRegistrarAbi, evmCoinType, permissionedResolverAbi, verifiableFactoryAbi } from "../src/contracts.ts";
import { LIVE_KEYS, copayRecords } from "../src/records.ts";
import { discoverCoPay } from "../src/discover.ts";
import { liveRecords, liveRecordsCall } from "../src/live.ts";

const { values: a } = parseArgs({
  options: {
    fork: { type: "boolean", default: false },
    rpc: { type: "string" },
    label: { type: "string", default: "copayagent" },
    gateway: { type: "string", default: process.env.PUBLIC_URL ?? "https://copay.example" },
    mcp: { type: "string" },
    years: { type: "string", default: "1" },
    days: { type: "string" },
  },
});

const C = ENSV2.mainnet;
const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const outFile = join(root, "deployments", a.fork ? "ens-fork.json" : "ens-mainnet.json");
const pendingFile = `${outFile}.pending`;
const owner = privateKeyToAccount(process.env.DEPLOYER_PRIVATE_KEY as Hex);
const operator = privateKeyToAccount(process.env.COPAY_PRIVATE_KEY as Hex);
const name = `${a.label}.eth`;
const dnsName = dnsEncode(name);
const duration = BigInt(Math.round(a.days ? Number(a.days) * 86_400 : Number(a.years) * 365 * 86_400));
const log = (s: string) => console.log(s);

let rpc = a.rpc ?? "";
let anvil: ReturnType<typeof spawn> | undefined;
if (a.fork) {
  const port = 8547;
  anvil = spawn("anvil", ["--fork-url", process.env.MAINNET_RPC_URL ?? "https://ethereum-rpc.publicnode.com", "--port", String(port), "--silent"], { stdio: "ignore" });
  process.on("exit", () => anvil?.kill());
  rpc = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    if (await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' }).then((r) => r.ok, () => false)) break;
    await new Promise((r) => setTimeout(r, 200));
  }
}
if (!rpc) throw new Error("pass --rpc <mainnet rpc> or --fork");

const pub = createPublicClient({ chain: mainnet, transport: http(rpc) });
const wallet = (acct: typeof owner) => createWalletClient({ chain: mainnet, transport: http(rpc), account: acct });
const ownerW = wallet(owner);
const opW = wallet(operator);
const txs: Record<string, Hex> = {};
const send = async (label: string, w: typeof ownerW, to: Address, data: Hex) => {
  const hash = await w.sendTransaction({ to, data });
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`${label} reverted: ${hash}`);
  txs[label] = hash;
  log(`  ${label.padEnd(22)} gas ${String(r.gasUsed).padStart(8)}  ${a.fork ? hash : `https://etherscan.io/tx/${hash}`}`);
  return r;
};
const rpcCall = (method: string, params: unknown[]) =>
  fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }).then((r) => r.json());

if (a.fork) {
  // Fund the owner: 1 ETH and 100 USDC (FiatToken balances live in mapping slot 9).
  await rpcCall("anvil_setBalance", [owner.address, toHex(10n ** 18n)]);
  await rpcCall("anvil_setBalance", [operator.address, toHex(10n ** 17n)]);
  const slot = keccak256(encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [owner.address, 9n]));
  await rpcCall("anvil_setStorageAt", [C.usdc, slot, pad(toHex(100_000_000n))]);
}

log(`${a.fork ? "FORK " : ""}ENSv2 setup for ${name}: owner ${owner.address}, operator ${operator.address}`);
const [eth, usdc] = await Promise.all([pub.getBalance({ address: owner.address }), pub.readContract({ address: C.usdc, abi: erc20Abi, functionName: "balanceOf", args: [owner.address] })]);
log(`  owner balance: ${Number(eth) / 1e18} ETH, ${Number(usdc) / 1e6} USDC`);

// 1. Resolver: the owner's own PermissionedResolver proxy (deterministic address).
const salt = BigInt(keccak256(toHex(`copay-resolver:${name}`)));
const resolver = await pub.readContract({ address: C.verifiableFactory, abi: verifiableFactoryAbi, functionName: "predictProxyAddress", args: [owner.address, salt] });
if (!(await pub.getCode({ address: resolver }))) {
  const init = encodeFunctionData({ abi: permissionedResolverAbi, functionName: "initialize", args: [[{ account: owner.address, roleBitmap: OWNER_ROLES }], []] });
  await send("deploy resolver", ownerW, C.verifiableFactory, encodeFunctionData({ abi: verifiableFactoryAbi, functionName: "deployProxy", args: [C.permissionedResolverImpl, salt, init] }));
}
log(`  resolver ${resolver}`);

// 2. Commit / register (paid in USDC).
const available = await pub.readContract({ address: C.ethRegistrar, abi: ethRegistrarAbi, functionName: "isAvailable", args: [a.label!] });
if (available) {
  const zero = "0x0000000000000000000000000000000000000000" as Address;
  const pending = existsSync(pendingFile) ? (JSON.parse(readFileSync(pendingFile, "utf8")) as { secret: Hex }) : undefined;
  const secret = pending?.secret ?? keccak256(toHex(crypto.getRandomValues(new Uint8Array(32))));
  const commitment = await pub.readContract({ address: C.ethRegistrar, abi: ethRegistrarAbi, functionName: "makeCommitment", args: [a.label!, owner.address, secret, zero, resolver, duration, pad("0x00")] });
  const minAge = await pub.readContract({ address: C.ethRegistrar, abi: ethRegistrarAbi, functionName: "MIN_COMMITMENT_AGE" });
  let at = await pub.readContract({ address: C.ethRegistrar, abi: ethRegistrarAbi, functionName: "commitmentAt", args: [commitment] });
  if (at === 0n) {
    mkdirSync(dirname(pendingFile), { recursive: true });
    writeFileSync(pendingFile, JSON.stringify({ secret }));
    await send("commit", ownerW, C.ethRegistrar, encodeFunctionData({ abi: ethRegistrarAbi, functionName: "commit", args: [commitment] }));
    at = BigInt(Math.floor(Date.now() / 1000));
  }
  const [base, premium] = await pub.readContract({ address: C.ethRegistrar, abi: ethRegistrarAbi, functionName: "getRegisterPrice", args: [a.label!, duration, C.usdc] });
  const price = base + premium;
  log(`  price ${Number(price) / 1e6} USDC for ${Number(duration) / 86_400} days`);
  if (usdc < price) throw new Error(`owner needs ${Number(price) / 1e6} USDC`);
  const allowance = await pub.readContract({ address: C.usdc, abi: erc20Abi, functionName: "allowance", args: [owner.address, C.ethRegistrar] });
  if (allowance < price) await send("approve USDC", ownerW, C.usdc, encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [C.ethRegistrar, price] }));
  if (a.fork) {
    await rpcCall("evm_increaseTime", [Number(minAge) + 5]);
    await rpcCall("evm_mine", []);
  } else {
    const waitS = Number(at + minAge + 5n) - Math.floor(Date.now() / 1000);
    if (waitS > 0) {
      log(`  waiting ${waitS}s for the commitment to mature`);
      await new Promise((r) => setTimeout(r, waitS * 1000));
    }
  }
  await send("register", ownerW, C.ethRegistrar, encodeFunctionData({ abi: ethRegistrarAbi, functionName: "register", args: [a.label!, owner.address, secret, zero, resolver, duration, C.usdc, pad("0x00")] }));
} else {
  log(`  ${name} already registered (assuming ours; records below will revert if not)`);
}

// 3. Records (owner holds root roles on its resolver).
const hcs = (() => {
  const f = join(root, "deployments", "hcs-mainnet.json");
  const t = join(root, "deployments", "hcs-testnet.json");
  const p = existsSync(f) ? f : existsSync(t) ? t : undefined;
  if (!p) return undefined;
  const j = JSON.parse(readFileSync(p, "utf8")) as { network: string; topicId: string };
  return `hedera:${j.network} ${j.topicId}`;
})();
// ENSIP-25: link the name to CoPay's ERC-8004 entries (deployments/erc8004-*.json, from the gateway's erc8004-register.ts).
const registrations = Object.fromEntries(
  ["erc8004-hedera-mainnet.json", "erc8004-hedera-testnet.json"]
    .map((f) => join(root, "deployments", f))
    .filter(existsSync)
    .map((f) => JSON.parse(readFileSync(f, "utf8")) as { chainId: number; identityRegistry: Hex; agentId: string })
    .map((r) => [agentRegistrationKey(r.chainId, r.identityRegistry, Number(r.agentId)), "1"]),
);
const { texts, data } = copayRecords({
  name,
  gatewayUrl: a.gateway!,
  mcpUrl: a.mcp ?? `${a.gateway!.replace(/\/$/, "")}/mcp`,
  registrations,
  operator: operator.address,
  hcsTopic: hcs,
  payments: [
    { chainId: 295, token: "0x000000000000000000000000000000000006f89a", label: "USDC on Hedera (x402 exact, HTS 0.0.456858)" },
    { chainId: 1413695561, label: "tUSD on Tachi (x402 exact, EIP-3009)" },
  ],
});
const calls: Hex[] = [
  ...Object.entries(texts).map(([k, v]) => encodeFunctionData({ abi: permissionedResolverAbi, functionName: "setText", args: [dnsName, k, v] })),
  ...Object.entries(data).map(([k, v]) => encodeFunctionData({ abi: permissionedResolverAbi, functionName: "setData", args: [dnsName, k, v] })),
  encodeFunctionData({ abi: permissionedResolverAbi, functionName: "setAddress", args: [dnsName, evmCoinType(1), operator.address] }),
  encodeFunctionData({ abi: permissionedResolverAbi, functionName: "setAddress", args: [dnsName, evmCoinType(295), operator.address] }),
];
await send("set records", ownerW, resolver, encodeFunctionData({ abi: permissionedResolverAbi, functionName: "multicall", args: [calls] }));

// 4. Enhanced Access Control: the operator may update only its live records.
for (const key of LIVE_KEYS) {
  const setter = encodeFunctionData({ abi: permissionedResolverAbi, functionName: "setText", args: [dnsName, key, ""] });
  const resource = BigInt(keccak256(toHex(key)));
  const has = await pub.readContract({ address: resolver, abi: permissionedResolverAbi, functionName: "hasRoles", args: [resource, ROLE.SET_TEXT, operator.address] });
  if (!has) await send(`grant ${key}`, ownerW, resolver, encodeFunctionData({ abi: permissionedResolverAbi, functionName: "grantSetterRoles", args: [setter, operator.address] }));
}

// 5. Prove the delegation: operator updates a live record, and cannot touch `url`.
// The operator publishes the gateway's live pricing and books (scripts/live-records.ts keeps them current).
await send("operator sets live records", opW, resolver, liveRecordsCall(dnsName, await liveRecords(a.gateway!)));
const denied = await pub
  .call({ account: operator.address, to: resolver, data: encodeFunctionData({ abi: permissionedResolverAbi, functionName: "setText", args: [dnsName, "url", "https://evil.example"] }) })
  .then(() => false, () => true);
log(`  operator blocked from changing url: ${denied ? "yes ✓" : "NO ✗"}`);
if (!denied) throw new Error("EAC delegation too broad");

// 6. Resolve the way any client would (Universal Resolver).
const found = await discoverCoPay(pub, name);
log(`  resolves via UniversalResolver → gateway ${found.gatewayUrl}; pricing ${JSON.stringify(found.pricing)}`);

mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, JSON.stringify({ name, resolver, owner: owner.address, operator: operator.address, liveKeys: LIVE_KEYS, fork: a.fork, txs, at: new Date().toISOString() }, null, 2) + "\n");
rmSync(pendingFile, { force: true });
log(`wrote ${outFile}`);
process.exit(0);
