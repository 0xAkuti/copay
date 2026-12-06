/**
 * Writing to ENSv2: deterministic resolver/registry proxies, subname registration, record
 * multicalls. Shared by the setup script (the human owner) and the gateway (the agent operator).
 */
import { encodeFunctionData, keccak256, labelhash, toHex, zeroAddress, type Account, type Address, type Chain, type Hex, type PublicClient, type Transport, type WalletClient } from "viem";
import { permissionedResolverAbi, registryAbi, verifiableFactoryAbi } from "./contracts.ts";
import { isEmpty, recordCalls, type RecordSet } from "./records.ts";
import { CoPayOffchainResolverAbi, CoPayOffchainResolverBytecode } from "./artifacts.ts";

export type Wallet = WalletClient<Transport, Chain, Account>;

export interface Sent {
  label: string;
  hash: Hex;
  gasUsed: bigint;
  effectiveGasPrice: bigint;
}

/** Fees for every write, e.g. a cap that waits for a cheap block. Unset: the node's estimate. */
export type FeePolicy = () => Promise<{ maxFeePerGas: bigint; maxPriorityFeePerGas: bigint }>;
let feePolicy: FeePolicy | undefined;
export function setFeePolicy(p: FeePolicy | undefined): void {
  feePolicy = p;
}

/** A capped fee can leave a tx waiting in the mempool for a cheap block: give it hours, not viem's 3 minutes. */
const receiptTimeout = () => (feePolicy ? 6 * 3_600_000 : undefined);

/** Wait until every tx `address` has in the mempool is mined (a resumed run must not reuse their nonces). */
export async function awaitPending(pub: PublicClient, address: Address, hashes: Hex[] = [], onWait?: () => void): Promise<void> {
  for (const hash of hashes) await pub.waitForTransactionReceipt({ hash, timeout: 6 * 3_600_000 }).catch(() => undefined);
  let told = false;
  for (;;) {
    const [mined, pending] = await Promise.all([pub.getTransactionCount({ address, blockTag: "latest" }), pub.getTransactionCount({ address, blockTag: "pending" })]);
    if (pending <= mined) return;
    if (!told) onWait?.();
    told = true;
    await new Promise((r) => setTimeout(r, 12_000));
  }
}

/** Wait until the base fee plus `tip` fits under `cap`, then pay at most `cap`. */
export function cappedFees(pub: PublicClient, cap: bigint, tip: bigint, onWait?: (baseFee: bigint) => void): FeePolicy {
  return async () => {
    let told = false;
    for (;;) {
      const base = (await pub.getBlock()).baseFeePerGas ?? 0n;
      if (base + tip <= cap) return { maxFeePerGas: cap, maxPriorityFeePerGas: tip };
      if (!told) onWait?.(base);
      told = true;
      await new Promise((r) => setTimeout(r, 12_000));
    }
  };
}

/** Send a call, wait for it, throw on revert. */
export async function send(pub: PublicClient, w: Wallet, label: string, to: Address, data: Hex): Promise<Sent> {
  const nonce = await pub.getTransactionCount({ address: w.account.address, blockTag: "pending" });
  const hash = await w.sendTransaction({ to, data, account: w.account, chain: w.chain, nonce, ...(await feePolicy?.()) });
  const r = await pub.waitForTransactionReceipt({ hash, timeout: receiptTimeout() });
  if (r.status !== "success") throw new Error(`${label} reverted: ${hash}`);
  await settleNonce(pub, w.account.address, nonce);
  return { label, hash, gasUsed: r.gasUsed, effectiveGasPrice: r.effectiveGasPrice };
}

/** Load-balanced RPCs can answer from a node a block behind: wait until it has seen our last tx. */
export async function settleNonce(pub: PublicClient, address: Address, used: number): Promise<void> {
  for (let i = 0; i < 40; i++) {
    if ((await pub.getTransactionCount({ address, blockTag: "pending" })) > used) return;
    await new Promise((r) => setTimeout(r, 1500));
  }
}

/** Salt for one of our proxies: stable per purpose, so reruns find the same address. */
export const proxySalt = (purpose: string) => BigInt(keccak256(toHex(`copay:${purpose}`)));

export async function predictProxy(pub: PublicClient, factory: Address, deployer: Address, salt: bigint): Promise<Address> {
  return pub.readContract({ address: factory, abi: verifiableFactoryAbi, functionName: "predictProxyAddress", args: [deployer, salt] });
}

/**
 * The CCIP-Read resolver for listing names, owned by the wallet: reuse the first candidate it owns
 * (bringing its URL and signer up to date) or deploy a new one.
 */
export async function ensureOffchainResolver(o: { pub: PublicClient; w: Wallet; candidates: Array<Address | undefined>; url: string; signer: Address; label: string }): Promise<{ address: Address; sent: Sent[] }> {
  const sent: Sent[] = [];
  const me = o.w.account.address;
  for (const c of o.candidates) {
    if (!c || c === zeroAddress) continue;
    const owned = await o.pub.readContract({ address: c, abi: CoPayOffchainResolverAbi, functionName: "owner" }).then((x) => x.toLowerCase() === me.toLowerCase(), () => false);
    if (!owned) continue;
    const [url, allowed] = await Promise.all([
      o.pub.readContract({ address: c, abi: CoPayOffchainResolverAbi, functionName: "url" }),
      o.pub.readContract({ address: c, abi: CoPayOffchainResolverAbi, functionName: "signers", args: [o.signer] }),
    ]);
    if (url !== o.url) sent.push(await send(o.pub, o.w, `set ccip url (${o.label})`, c, encodeFunctionData({ abi: CoPayOffchainResolverAbi, functionName: "setUrl", args: [o.url] })));
    if (!allowed) sent.push(await send(o.pub, o.w, `allow ccip signer (${o.label})`, c, encodeFunctionData({ abi: CoPayOffchainResolverAbi, functionName: "setSigner", args: [o.signer, true] })));
    return { address: c, sent };
  }
  const nonce = await o.pub.getTransactionCount({ address: me, blockTag: "pending" });
  const hash = await o.w.deployContract({ abi: CoPayOffchainResolverAbi, bytecode: CoPayOffchainResolverBytecode, args: [me, o.url, [o.signer]], account: o.w.account, chain: o.w.chain, nonce, ...(await feePolicy?.()) });
  const r = await o.pub.waitForTransactionReceipt({ hash, timeout: receiptTimeout() });
  if (r.status !== "success" || !r.contractAddress) throw new Error(`ccip resolver deploy failed: ${hash}`);
  await settleNonce(o.pub, me, nonce);
  sent.push({ label: `deploy ccip resolver (${o.label})`, hash, gasUsed: r.gasUsed, effectiveGasPrice: r.effectiveGasPrice });
  return { address: r.contractAddress, sent };
}

/** Deploy (once) a PermissionedResolver proxy owned per `grants`. */
export async function ensureResolver(o: { pub: PublicClient; w: Wallet; factory: Address; impl: Address; salt: bigint; grants: Array<{ account: Address; roleBitmap: bigint }>; label: string }): Promise<{ address: Address; sent?: Sent }> {
  const address = await predictProxy(o.pub, o.factory, o.w.account.address, o.salt);
  if (await o.pub.getCode({ address })) return { address };
  const init = encodeFunctionData({ abi: permissionedResolverAbi, functionName: "initialize", args: [o.grants, []] });
  const sent = await send(o.pub, o.w, o.label, o.factory, encodeFunctionData({ abi: verifiableFactoryAbi, functionName: "deployProxy", args: [o.impl, o.salt, init] }));
  return { address, sent };
}

/** Deploy (once) a UserRegistry proxy (a subregistry) with root `grants`. */
export async function ensureRegistry(o: { pub: PublicClient; w: Wallet; factory: Address; impl: Address; salt: bigint; grants: Array<{ account: Address; roleBitmap: bigint }>; label: string }): Promise<{ address: Address; sent?: Sent }> {
  const address = await predictProxy(o.pub, o.factory, o.w.account.address, o.salt);
  if (await o.pub.getCode({ address })) return { address };
  const init = encodeFunctionData({ abi: registryAbi, functionName: "initialize", args: [o.grants] });
  const sent = await send(o.pub, o.w, o.label, o.factory, encodeFunctionData({ abi: verifiableFactoryAbi, functionName: "deployProxy", args: [o.impl, o.salt, init] }));
  return { address, sent };
}

/** Registry status of a label: 0 available, 1 reserved, 2 registered (IPermissionedRegistry.Status). */
export async function labelStatus(pub: PublicClient, registry: Address, label: string): Promise<number> {
  return Number(await pub.readContract({ address: registry, abi: registryAbi, functionName: "getStatus", args: [BigInt(labelhash(label))] }));
}

export const labelId = (label: string) => BigInt(labelhash(label));

/** The multicall that writes `records` on `name` (undefined when there's nothing to write). */
export function recordsMulticall(name: string, records: RecordSet): Hex | undefined {
  if (isEmpty(records)) return undefined;
  return encodeFunctionData({ abi: permissionedResolverAbi, functionName: "multicall", args: [recordCalls(name, records)] });
}

/** A valid DNS label from free text (lowercase a–z, 0–9, hyphens; ≤ 63 chars). */
export function toLabel(s: string): string {
  const l = s
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 63)
    .replace(/-$/, "");
  if (!l) throw new Error(`no label from "${s}"`);
  return l;
}
