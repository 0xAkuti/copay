/**
 * Writing to ENSv2: deterministic resolver/registry proxies, subname registration, record
 * multicalls. Shared by the setup script (the human owner) and the gateway (the agent operator).
 */
import { encodeFunctionData, keccak256, labelhash, toHex, type Account, type Address, type Chain, type Hex, type PublicClient, type Transport, type WalletClient } from "viem";
import { permissionedResolverAbi, registryAbi, verifiableFactoryAbi } from "./contracts.ts";
import { isEmpty, recordCalls, type RecordSet } from "./records.ts";

export type Wallet = WalletClient<Transport, Chain, Account>;

export interface Sent {
  label: string;
  hash: Hex;
  gasUsed: bigint;
  effectiveGasPrice: bigint;
}

/** Send a call, wait for it, throw on revert. */
export async function send(pub: PublicClient, w: Wallet, label: string, to: Address, data: Hex): Promise<Sent> {
  const hash = await w.sendTransaction({ to, data, account: w.account, chain: w.chain });
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`${label} reverted: ${hash}`);
  return { label, hash, gasUsed: r.gasUsed, effectiveGasPrice: r.effectiveGasPrice };
}

/** Salt for one of our proxies: stable per purpose, so reruns find the same address. */
export const proxySalt = (purpose: string) => BigInt(keccak256(toHex(`copay:${purpose}`)));

export async function predictProxy(pub: PublicClient, factory: Address, deployer: Address, salt: bigint): Promise<Address> {
  return pub.readContract({ address: factory, abi: verifiableFactoryAbi, functionName: "predictProxyAddress", args: [deployer, salt] });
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
