/**
 * Set up CoPay's ENSv2 namespace. The human DEPLOYER key owns everything structural; each gateway
 * instance's operator key gets exactly the rights it needs (Enhanced Access Control):
 *
 *   copayagent.eth                 DEPLOYER: name, resolver R0, subregistry U0
 *   └─ <instance>.copayagent.eth   instance name (or the root itself), DEPLOYER resolver + subregistry;
 *      │                           records derived from the live gateway descriptor (GET /):
 *      │                           ENSIP-26 endpoints, ENSIP-31 rails, payee addr per network,
 *      │                           ENSIP-25 registry links, ENSIP-28 operator accounts with consent.
 *      │                           Operator: no roles here; it can't change endpoints or payees.
 *      ├─ pool.<instance>          pool settlement contracts (the only spenders to approve)
 *      ├─ services.<instance>      CoPayOffchainResolver (DEPLOYER-owned): <listing>.services.<instance>
 *      │                           resolves off chain (CCIP-Read) from the gateway's live catalog, signed by the operator
 *      └─ providers.<instance>     subregistry; operator issues names to verified providers
 *                                  (served by the operator's own resolver, separate from the above)
 *
 *   # rehearse on a fork (funds the keys itself)
 *   node --env-file=../.secrets/keys.env --import tsx packages/ens/scripts/setup.ts --chain sepolia --fork --instance testnet=https://copay-testnet.akuti.xyz
 *   # for real
 *   node --env-file=../.secrets/keys.env --import tsx packages/ens/scripts/setup.ts --chain mainnet --rpc https://... --instance testnet=https://copay-testnet.akuti.xyz
 *
 * Options: --label copayagent  --days 60 | --years 1  --instance <label|root>=<gateway url>
 *          --operator-key-env COPAY_PRIVATE_KEY  --extra-account-chains 8453  --primary (operator sets its primary name)
 * Idempotent: rerun to resume; only changed records are written.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  createPublicClient,
  createWalletClient,
  formatGwei,
  parseGwei,
  encodeAbiParameters,
  encodeFunctionData,
  formatEther,
  getAddress,
  http,
  custom,
  keccak256,
  pad,
  toHex,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { mainnet, sepolia } from "viem/chains";
import {
  ENSV2,
  FLEET_OPERATOR_ROLES,
  OPERATOR_RESOLVER_ROLES,
  OWNER_ROLES,
  REGISTRY_OWNER_ROLES,
  ensChain,
  erc20Abi,
  ethRegistrarAbi,
  permissionedResolverAbi,
  registryAbi,
  reverseRegistrarAbi,
} from "../src/contracts.ts";
import { dnsEncode } from "../src/encoding.ts";
import { CHAINS_KEY, decodeProof, encodeChains, encodeListing, encodeProof, listingKey, proofKey, signConsent } from "../src/ensip28.ts";
import { chainIdOf, diffRecords, instanceRecords, poolRecords, type GatewayDescriptor, type RecordSet } from "../src/records.ts";
import { EnsReader } from "../src/resolve.ts";
import { PayeeVerifier, discoverCoPay } from "../src/discover.ts";
import { verifyAgentName } from "../src/verify.ts";
import { awaitPending, cappedFees, ensureOffchainResolver, ensureRegistry, setFeePolicy, ensureResolver, labelId, labelStatus, proxySalt, recordsMulticall, send, type Sent, type Wallet } from "../src/write.ts";

const { values: a } = parseArgs({
  options: {
    chain: { type: "string", default: "sepolia" },
    fork: { type: "boolean", default: false },
    rpc: { type: "string" },
    label: { type: "string", default: "copayagent" },
    years: { type: "string" },
    days: { type: "string" },
    instance: { type: "string", multiple: true, default: [] },
    "operator-key-env": { type: "string" },
    "max-gwei": { type: "string" },
    "await-tx": { type: "string" },
    broadcast: { type: "string" },
    "extra-account-chains": { type: "string", default: "" },
    primary: { type: "boolean", default: false },
    "skip-probe": { type: "boolean", default: false },
    /** --rpc is an anvil fork: fund the keys with cheat codes. */
    anvil: { type: "boolean", default: false },
    out: { type: "string" },
  },
});

const chainName = ensChain(a.chain!);
const C = ENSV2[chainName];
const chain = chainName === "mainnet" ? mainnet : sepolia;
const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const outFile = a.out ?? join(root, "deployments", `ens-${chainName}${a.fork || a.anvil ? "-fork" : ""}.json`);
const pendingFile = `${outFile}.pending`;
const owner = privateKeyToAccount(process.env.DEPLOYER_PRIVATE_KEY as Hex);
const name = `${a.label}.eth`;
const duration = BigInt(Math.round(a.days ? Number(a.days) * 86_400 : Number(a.years ?? "1") * 365 * 86_400));
const log = (s: string) => console.log(s);

/** The operator key and its negation: Tachi addresses come from the even-Y form of the public key. */
function operatorSigners(k: Hex) {
  const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
  return [privateKeyToAccount(k), privateKeyToAccount(pad(toHex(N - BigInt(k)), { size: 32 }))];
}
const ZERO = "0x0000000000000000000000000000000000000000" as Address;

// ── chain connection ─────────────────────────────────────────────────────────
let rpc = a.rpc ?? "";
if (a.fork) {
  const port = chainName === "mainnet" ? 8547 : 8548;
  const upstream = a.rpc ?? (chainName === "mainnet" ? (process.env.MAINNET_RPC_URL ?? "https://ethereum-rpc.publicnode.com") : (process.env.SEPOLIA_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com"));
  const anvil = spawn("anvil", ["--fork-url", upstream, "--port", String(port), "--silent"], { stdio: "ignore" });
  process.on("exit", () => anvil.kill());
  rpc = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 150; i++) {
    if (await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' }).then((r) => r.ok, () => false)) break;
    await new Promise((r) => setTimeout(r, 200));
  }
}
if (!rpc) throw new Error("pass --rpc <url> or --fork");
const pub = createPublicClient({ chain, transport: http(rpc) }) as PublicClient;
// --max-gwei: wait until the base fee (+ a 0.001 gwei tip) fits under the cap, then pay at most the cap.
if (a["max-gwei"]) setFeePolicy(cappedFees(pub, parseGwei(a["max-gwei"]), 1_000_000n, (b) => log(`  base fee ${formatGwei(b)} gwei + 0.001 tip is above the ${a["max-gwei"]} gwei cap; waiting…`)));
// --broadcast url,…: also hand every signed tx to these RPCs (public mempools don't always spread low-fee txs).
// Never on a fork: those txs are signed with the real key and would be valid on mainnet.
const fanout = a.fork || a.anvil ? [] : (a.broadcast ?? "").split(",").filter(Boolean);
const walletTransport = fanout.length
  ? custom({
      async request({ method, params }) {
        if (method === "eth_sendRawTransaction") {
          for (const url of fanout) void fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(15_000) }).catch(() => undefined);
        }
        return pub.request({ method, params } as never);
      },
    })
  : http(rpc);
const wallet = (k: Hex): Wallet => createWalletClient({ chain, transport: walletTransport, account: privateKeyToAccount(k) });
// A previous run's tx may still be waiting in the mempool (--await-tx <hash,...> if this RPC doesn't see it).
if (!a.fork) await awaitPending(pub, owner.address, (a["await-tx"] ?? "").split(",").filter(Boolean) as Hex[], () => log("  waiting for DEPLOYER's pending txs to be mined…"));
const ownerW = wallet(process.env.DEPLOYER_PRIVATE_KEY as Hex);
const reader = new EnsReader(pub, { ttlMs: 0 });
const rpcCall = (method: string, params: unknown[]) =>
  fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }).then((r) => r.json());

const txs: Sent[] = [];
const run = async (label: string, w: Wallet, to: Address, data: Hex) => {
  const s = await send(pub, w, label, to, data);
  txs.push(s);
  log(`  ${label.padEnd(34)} gas ${String(s.gasUsed).padStart(8)}  ${a.fork ? s.hash : `${C.explorer}/tx/${s.hash}`}`);
  return s;
};
const track = (r: { sent?: Sent }) => {
  if (r.sent) {
    txs.push(r.sent);
    log(`  ${r.sent.label.padEnd(34)} gas ${String(r.sent.gasUsed).padStart(8)}  ${a.fork ? r.sent.hash : `${C.explorer}/tx/${r.sent.hash}`}`);
  }
};

// ── instances ────────────────────────────────────────────────────────────────
interface InstanceArg {
  label: string; // "root" or a subname label
  gateway: string;
  operatorKey: Hex;
}
const instances: InstanceArg[] = a.instance!.map((s) => {
  const [label, gateway] = s.split(/=(.*)/s) as [string, string];
  if (!label || !gateway) throw new Error(`--instance needs <label|root>=<gateway url>, got ${s}`);
  const keyEnv = a["operator-key-env"] ?? (label === "root" ? "COPAY_MAINNET_PRIVATE_KEY" : "COPAY_PRIVATE_KEY");
  const k = process.env[keyEnv];
  if (!k) throw new Error(`missing ${keyEnv} (operator key for ${label})`);
  return { label, gateway: gateway.replace(/\/$/, ""), operatorKey: k as Hex };
});

const cheats = a.fork || a.anvil;
if (cheats) {
  for (const acct of [owner.address, ...instances.map((i) => privateKeyToAccount(i.operatorKey).address)]) await rpcCall("anvil_setBalance", [acct, toHex(10n ** 18n)]);
  if (chainName === "mainnet") {
    // FiatToken balances live in mapping slot 9.
    const slot = keccak256(encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [owner.address, 9n]));
    await rpcCall("anvil_setStorageAt", [C.usdc, slot, pad(toHex(100_000_000n))]);
  }
}

log(`${a.fork ? "FORK " : ""}ENSv2 setup on ${chainName} for ${name}: owner ${owner.address}`);
const startBal = await pub.getBalance({ address: owner.address });
log(`  owner balance: ${formatEther(startBal)} ETH, ${Number(await pub.readContract({ address: C.usdc, abi: erc20Abi, functionName: "balanceOf", args: [owner.address] })) / 1e6} USDC`);

// ── 1. root name: resolver R0 + subregistry U0, registered in USDC ──────────
const r0 = await ensureResolver({ pub, w: ownerW, factory: C.verifiableFactory, impl: C.permissionedResolverImpl, salt: proxySalt(`resolver:${name}`), grants: [{ account: owner.address, roleBitmap: OWNER_ROLES }], label: "deploy resolver R0" });
track(r0);
const u0 = await ensureRegistry({ pub, w: ownerW, factory: C.userRegistryFactory, impl: C.userRegistryImpl, salt: proxySalt(`registry:${name}`), grants: [{ account: owner.address, roleBitmap: REGISTRY_OWNER_ROLES }], label: "deploy subregistry U0" });
track(u0);
log(`  resolver R0 ${r0.address}, subregistry U0 ${u0.address}`);

const available = await pub.readContract({ address: C.ethRegistrar, abi: ethRegistrarAbi, functionName: "isAvailable", args: [a.label!] });
if (available) {
  const pending = existsSync(pendingFile) ? (JSON.parse(readFileSync(pendingFile, "utf8")) as { secret: Hex }) : undefined;
  const secret = pending?.secret ?? keccak256(toHex(crypto.getRandomValues(new Uint8Array(32))));
  const commitment = await pub.readContract({ address: C.ethRegistrar, abi: ethRegistrarAbi, functionName: "makeCommitment", args: [a.label!, owner.address, secret, u0.address, r0.address, duration, pad("0x00")] });
  const minAge = await pub.readContract({ address: C.ethRegistrar, abi: ethRegistrarAbi, functionName: "MIN_COMMITMENT_AGE" });
  let at = await pub.readContract({ address: C.ethRegistrar, abi: ethRegistrarAbi, functionName: "commitmentAt", args: [commitment] });
  if (at === 0n) {
    mkdirSync(dirname(pendingFile), { recursive: true });
    writeFileSync(pendingFile, JSON.stringify({ secret }));
    await run("commit", ownerW, C.ethRegistrar, encodeFunctionData({ abi: ethRegistrarAbi, functionName: "commit", args: [commitment] }));
    at = BigInt(Math.floor(Date.now() / 1000));
  }
  const [base, premium] = await pub.readContract({ address: C.ethRegistrar, abi: ethRegistrarAbi, functionName: "getRegisterPrice", args: [a.label!, duration, C.usdc] });
  const price = base + premium;
  log(`  price ${Number(price) / 1e6} USDC for ${Number(duration) / 86_400} days`);
  const bal = await pub.readContract({ address: C.usdc, abi: erc20Abi, functionName: "balanceOf", args: [owner.address] });
  if (bal < price) {
    if (chainName !== "sepolia") throw new Error(`owner needs ${Number(price) / 1e6} USDC`);
    await run("mint MockUSDC", ownerW, C.usdc, encodeFunctionData({ abi: [{ type: "function", name: "mint", stateMutability: "nonpayable", inputs: [{ type: "address" }, { type: "uint256" }], outputs: [] }], functionName: "mint", args: [owner.address, price * 2n] }));
  }
  const allowance = await pub.readContract({ address: C.usdc, abi: erc20Abi, functionName: "allowance", args: [owner.address, C.ethRegistrar] });
  if (allowance < price) await run("approve USDC", ownerW, C.usdc, encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [C.ethRegistrar, price] }));
  if (cheats) {
    await rpcCall("evm_increaseTime", [Number(minAge) + 5]);
    await rpcCall("evm_mine", []);
  } else {
    const waitS = Number(at + minAge + 5n) - Math.floor(Date.now() / 1000);
    if (waitS > 0) {
      log(`  waiting ${waitS}s for the commitment to mature`);
      await new Promise((r) => setTimeout(r, waitS * 1000));
    }
  }
  await run("register", ownerW, C.ethRegistrar, encodeFunctionData({ abi: ethRegistrarAbi, functionName: "register", args: [a.label!, owner.address, secret, u0.address, r0.address, duration, C.usdc, pad("0x00")] }));
  rmSync(pendingFile, { force: true });
} else {
  const holder = await pub.readContract({ address: C.ethRegistry, abi: registryAbi, functionName: "getOwner", args: [labelId(a.label!)] });
  if (holder.toLowerCase() !== owner.address.toLowerCase()) throw new Error(`${name} is registered to ${holder}, not DEPLOYER`);
  const [sub, res] = await Promise.all([
    pub.readContract({ address: C.ethRegistry, abi: registryAbi, functionName: "getSubregistry", args: [a.label!] }),
    pub.readContract({ address: C.ethRegistry, abi: registryAbi, functionName: "getResolver", args: [a.label!] }),
  ]);
  if (sub.toLowerCase() !== u0.address.toLowerCase()) await run("set subregistry U0", ownerW, C.ethRegistry, encodeFunctionData({ abi: registryAbi, functionName: "setSubregistry", args: [labelId(a.label!), u0.address] }));
  if (res.toLowerCase() !== r0.address.toLowerCase()) await run("set resolver R0", ownerW, C.ethRegistry, encodeFunctionData({ abi: registryAbi, functionName: "setResolver", args: [labelId(a.label!), r0.address] }));
  log(`  ${name} already registered to DEPLOYER`);
}
const expiry = await pub.readContract({ address: C.ethRegistry, abi: registryAbi, functionName: "getExpiry", args: [labelId(a.label!)] });
log(`  ${name} expires ${new Date(Number(expiry) * 1000).toISOString()}`);

/** Register `label` in `registry` (once), owned by DEPLOYER, with its own subregistry and resolver. */
async function ensureChild(registry: Address, label: string, child: { registry: Address; resolver: Address }, what: string) {
  const status = await labelStatus(pub, registry, label);
  if (status === 2) {
    const [sub, res] = await Promise.all([
      pub.readContract({ address: registry, abi: registryAbi, functionName: "getSubregistry", args: [label] }),
      pub.readContract({ address: registry, abi: registryAbi, functionName: "getResolver", args: [label] }),
    ]);
    if (sub.toLowerCase() !== child.registry.toLowerCase()) await run(`set subregistry ${what}`, ownerW, registry, encodeFunctionData({ abi: registryAbi, functionName: "setSubregistry", args: [labelId(label), child.registry] }));
    if (res.toLowerCase() !== child.resolver.toLowerCase()) await run(`set resolver ${what}`, ownerW, registry, encodeFunctionData({ abi: registryAbi, functionName: "setResolver", args: [labelId(label), child.resolver] }));
    return;
  }
  await run(`register ${what}`, ownerW, registry, encodeFunctionData({ abi: registryAbi, functionName: "register", args: [label, owner.address, child.registry, child.resolver, 0n, expiry] }));
}

/** Write only the records that differ, as DEPLOYER, in one multicall. */
async function writeRecords(resolver: Address, n: string, want: RecordSet, what: string) {
  const have = await reader.records(n, { texts: Object.keys(want.texts), datas: Object.keys(want.datas), addrs: Object.keys(want.addrs).map(BigInt) });
  const data = recordsMulticall(n, diffRecords(want, have));
  if (data) await run(`records ${what}`, ownerW, resolver, data);
  else log(`  records ${what}: up to date`);
  reader.forget(n);
}

/** Hedera contract ids of settlement contracts (native allowances name the spender that way). */
async function hederaContractIds(d: GatewayDescriptor): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const r of d.rails) {
    if (!r.settlement || !r.network.startsWith("hedera:")) continue;
    const mirror = r.network === "hedera:mainnet" ? "https://mainnet-public.mirrornode.hedera.com" : "https://testnet.mirrornode.hedera.com";
    const j = (await fetch(`${mirror}/api/v1/contracts/${r.settlement}`).then((x) => (x.ok ? x.json() : undefined))) as { contract_id?: string } | undefined;
    if (j?.contract_id) out[r.network] = j.contract_id;
  }
  return out;
}

const out = existsSync(outFile) ? (JSON.parse(readFileSync(outFile, "utf8")) as Record<string, unknown>) : {};
const instancesOut: Record<string, unknown> = (out.instances as Record<string, unknown>) ?? {};

for (const inst of instances) {
  const op = privateKeyToAccount(inst.operatorKey);
  const isRoot = inst.label === "root";
  const n = isRoot ? name : `${inst.label}.${name}`;
  log(`\n${n} → ${inst.gateway} (operator ${op.address})`);
  const d = (await fetch(`${inst.gateway}/`).then((r) => r.json())) as GatewayDescriptor;

  // ── 2. instance name: its own resolver + subregistry (root reuses R0 / U0) ──
  let rx = r0.address;
  let ux = u0.address;
  if (!isRoot) {
    const r = await ensureResolver({ pub, w: ownerW, factory: C.verifiableFactory, impl: C.permissionedResolverImpl, salt: proxySalt(`resolver:${n}`), grants: [{ account: owner.address, roleBitmap: OWNER_ROLES }], label: `deploy resolver (${inst.label})` });
    track(r);
    const u = await ensureRegistry({ pub, w: ownerW, factory: C.userRegistryFactory, impl: C.userRegistryImpl, salt: proxySalt(`registry:${n}`), grants: [{ account: owner.address, roleBitmap: REGISTRY_OWNER_ROLES }], label: `deploy subregistry (${inst.label})` });
    track(u);
    rx = r.address;
    ux = u.address;
    await ensureChild(u0.address, inst.label, { registry: ux, resolver: rx }, inst.label);
  }

  // ── 3. provider names (on chain, operator-run) and listing names (off chain, CCIP-Read) ──
  const fleetResolver = await ensureResolver({
    pub,
    w: ownerW,
    factory: C.verifiableFactory,
    impl: C.permissionedResolverImpl,
    salt: proxySalt(`fleet-resolver:${n}`),
    grants: [
      { account: owner.address, roleBitmap: OWNER_ROLES },
      { account: op.address, roleBitmap: OPERATOR_RESOLVER_ROLES },
    ],
    label: `deploy providers resolver (${inst.label})`,
  });
  track(fleetResolver);
  const fleet: Record<string, Address> = {};
  for (const kind of ["providers"] as const) {
    const s = await ensureRegistry({
      pub,
      w: ownerW,
      factory: C.userRegistryFactory,
      impl: C.userRegistryImpl,
      salt: proxySalt(`${kind}:${n}`),
      grants: [
        { account: owner.address, roleBitmap: REGISTRY_OWNER_ROLES },
        { account: op.address, roleBitmap: FLEET_OPERATOR_ROLES },
      ],
      label: `deploy ${kind} registry (${inst.label})`,
    });
    track(s);
    fleet[kind] = s.address;
    await ensureChild(ux, kind, { registry: s.address, resolver: fleetResolver.address }, `${kind}.${inst.label}`);
  }
  const prevServices = ((instancesOut[n] as { services?: { resolver?: Address } } | undefined)?.services?.resolver) as Address | undefined;
  const liveServices = (await labelStatus(pub, ux, "services")) === 2 ? await pub.readContract({ address: ux, abi: registryAbi, functionName: "getResolver", args: ["services"] }) : undefined;
  const ccipUrl = `${inst.gateway.replace(/\/$/, "")}/v1/ens/ccip`;
  const services = await ensureOffchainResolver({ pub, w: ownerW, candidates: [prevServices, liveServices], url: ccipUrl, signer: op.address, label: inst.label });
  for (const sent of services.sent) track({ sent });
  await ensureChild(ux, "services", { registry: ZERO, resolver: services.address }, `services.${inst.label}`);
  await writeRecords(
    fleetResolver.address,
    `providers.${n}`,
    { texts: { description: `Upstream providers ${n} pays, each pinned to the payee it verified.`, "copay.gateway": n }, datas: {}, addrs: {} },
    `providers.${inst.label}`,
  );

  // ── 4. records from the live descriptor + ENSIP-28 operator accounts ──
  // The account the operator runs on each rail's chain: the payee on EVM rails (Tachi derives it from
  // the x-only public key, so it can differ from the key's Ethereum address), its own address on Hedera.
  const want = instanceRecords(n, d);
  const expiresAt = BigInt(Math.floor(Date.now() / 1000) + 365 * 86_400);
  const signers = operatorSigners(inst.operatorKey);
  const listed = new Map<number, Address>();
  for (const r of d.rails) listed.set(chainIdOf(r.network), (r.payTo.startsWith("0x") ? getAddress(r.payTo) : op.address) as Address);
  for (const c of a["extra-account-chains"]!.split(",").filter(Boolean).map(Number)) listed.set(c, op.address);
  const existingProofs = await reader.records(n, { datas: [...listed].map(([c, acct]) => proofKey(c, acct)) });
  const chainsWithConsent: number[] = [];
  for (const [c, acct] of listed) {
    const signer = signers.find((s) => s.address.toLowerCase() === acct.toLowerCase());
    if (!signer) {
      log(`  ENSIP-28: no key for ${acct} on chain ${c}; not listed`);
      continue;
    }
    chainsWithConsent.push(c);
    want.datas[listingKey(c)] = encodeListing([acct]);
    // Keep a proof with 30+ days left (re-signing would rewrite it on every run); renew the rest.
    const have = existingProofs.datas[proofKey(c, acct)];
    const left = (decodeProof(have)?.expiresAt ?? 0n) - BigInt(Math.floor(Date.now() / 1000));
    want.datas[proofKey(c, acct)] = have && left > 30n * 86_400n ? have : encodeProof(expiresAt, await signConsent({ account: signer, name: n, accountChainId: c, recordsChainId: C.chainId, expiresAt }));
  }
  want.datas[CHAINS_KEY] = encodeChains(chainsWithConsent);
  await writeRecords(rx, n, want, inst.label);
  await writeRecords(rx, `pool.${n}`, poolRecords(d, await hederaContractIds(d)), `pool.${inst.label}`);

  // ── 5. EAC: the operator (the gateway's hot key) can't touch this resolver ──
  const dns = dnsEncode(n);
  const denied = await pub
    .call({ account: op.address, to: rx, data: encodeFunctionData({ abi: permissionedResolverAbi, functionName: "setText", args: [dns, "agent-endpoint[x402]", "https://evil.example"] }) })
    .then(() => false, () => true);
  const deniedAddr = await pub
    .call({ account: op.address, to: rx, data: encodeFunctionData({ abi: permissionedResolverAbi, functionName: "setAddress", args: [dns, 3030n, "0x0000000000000000000000000000000000000001"] }) })
    .then(() => false, () => true);
  log(`  EAC: operator blocked from endpoint ${denied ? "✓" : "✗"} and payees ${deniedAddr ? "✓" : "✗"}`);
  if (!denied || !deniedAddr) throw new Error("the operator can write the instance's records");

  if (a.primary) {
    await run(`primary name (${inst.label})`, wallet(inst.operatorKey), C.defaultReverseRegistrar, encodeFunctionData({ abi: reverseRegistrarAbi, functionName: "setName", args: [op.address, n] }));
  }

  // ── 6. resolve and verify the way any client would ──
  reader.forget();
  const found = await discoverCoPay(reader, n);
  const payees = new PayeeVerifier(reader, n, found.poolName);
  for (const r of d.rails) {
    const v = await payees.verifyPayee(r.network, r.payTo);
    const s = r.settlement ? await payees.verifySpender(r.network, r.settlement) : undefined;
    log(`  ${r.network}: payee ${v.ok ? "✓" : `✗ (ENS says ${v.expected})`}${s ? `, pool spender ${s.ok ? "✓" : "✗"}` : ""}`);
    if (!v.ok || (s && !s.ok)) throw new Error(`payee records don't match the gateway for ${r.network}`);
  }
  const report = await verifyAgentName(reader, n, { recordsChainId: C.chainId, probe: !a["skip-probe"] });
  for (const c of report.checks) log(`  ${c.ok ? "✓" : "✗"} ${c.check}${c.detail ? `: ${c.detail}` : ""}`);
  log(`  resolves → ${found.gatewayUrl}; preferences ${found.preferences.map((p) => p.chainId).join(", ")}`);
  reader.forget();
  const svc = await reader.text(`services.${n}`, "description").catch((e: Error) => `error: ${e.message.split("\n")[0]}`);
  log(`  listing names via ${ccipUrl}: ${svc && !svc.startsWith("error") ? `✓ ${svc.slice(0, 60)}…` : "not answered yet (the gateway needs COPAY_ENS + ENS_OPERATOR_KEY)"}`);

  instancesOut[n] = {
    label: inst.label,
    gateway: inst.gateway,
    resolver: rx,
    registry: ux,
    operator: op.address,
    pool: found.poolName,
    fleet: { resolver: fleetResolver.address, providers: fleet.providers },
    services: { resolver: services.address, url: ccipUrl },
  };
}

const spentWei = txs.reduce((s, t) => s + t.gasUsed * t.effectiveGasPrice, 0n);
const gas = txs.reduce((s, t) => s + t.gasUsed, 0n);
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(
  outFile,
  JSON.stringify(
    {
      chain: chainName,
      chainId: C.chainId,
      fork: cheats,
      name,
      owner: owner.address,
      expiry: Number(expiry),
      resolver: r0.address,
      registry: u0.address,
      instances: instancesOut,
      lastRun: { at: new Date().toISOString(), gas: gas.toString(), costEth: formatEther(spentWei), txs: Object.fromEntries(txs.map((t) => [t.label, t.hash])) },
    },
    null,
    2,
  ) + "\n",
);
log(`\n${txs.length} txs, ${gas} gas, ${formatEther(spentWei)} ETH. Wrote ${outFile}`);
process.exit(0);
