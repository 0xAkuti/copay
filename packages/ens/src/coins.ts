import { bytesToHex, getAddress, hexToBytes, isAddress, type Hex } from "viem";
import { evmCoinType } from "./contracts.ts";

/** SLIP-44 coin type of HBAR (ENSIP-9); its address is the 20-byte shard/realm/num account id. */
export const HBAR_COIN_TYPE = 3030n;

/**
 * The ENS coin type that holds a payee for an x402 network (CAIP-2): Hedera account ids live under
 * HBAR's 3030 (x402 pays Hedera to `0.0.x`), EVM chains under ENSIP-11 `0x80000000 | chainId`.
 * SLIP-44 has no HBAR testnet type: a name's ENSIP-31 entry (chain 295 or 296) says which network.
 */
export function coinTypeFor(network: string): bigint {
  if (network.startsWith("hedera:")) return HBAR_COIN_TYPE;
  const m = /^eip155:(\d+)$/.exec(network);
  if (m) return evmCoinType(BigInt(m[1]!));
  throw new Error(`no ENS coin type for network ${network}`);
}

/** EVM coin type for a Hedera network's EVM side (contracts such as the settlement spender). */
export const hederaEvmChainId = (network: string) => (network === "hedera:mainnet" ? 295 : network === "hedera:testnet" ? 296 : undefined);

/** `0.0.123` → 20 bytes (shard u32, realm u64, num u64, big-endian), as @ensdomains/address-encoder. */
export function encodeHederaId(id: string): Hex {
  const p = id.split(".");
  if (p.length !== 3 || p.some((x) => !/^\d+$/.test(x))) throw new Error(`not a Hedera id: ${id}`);
  const v = new DataView(new ArrayBuffer(20));
  v.setUint32(0, Number(p[0]));
  v.setBigUint64(4, BigInt(p[1]!));
  v.setBigUint64(12, BigInt(p[2]!));
  return bytesToHex(new Uint8Array(v.buffer));
}

export function decodeHederaId(b: Hex): string {
  const bytes = hexToBytes(b);
  if (bytes.length !== 20) throw new Error("HBAR address must be 20 bytes");
  const v = new DataView(bytes.buffer, bytes.byteOffset, 20);
  return `${v.getUint32(0)}.${v.getBigUint64(4)}.${v.getBigUint64(12)}`;
}

/** Address bytes for a payee under `coinType`. */
export function payeeBytes(coinType: bigint, payee: string): Hex {
  if (coinType === HBAR_COIN_TYPE) return encodeHederaId(payee);
  if (!isAddress(payee)) throw new Error(`not an EVM address: ${payee}`);
  return payee.toLowerCase() as Hex;
}

/** Readable payee from address bytes under `coinType` (undefined when unset). */
export function payeeFromBytes(coinType: bigint, b: Hex | null | undefined): string | undefined {
  if (!b || b === "0x") return undefined;
  if (coinType === HBAR_COIN_TYPE) return decodeHederaId(b);
  if (hexToBytes(b).length !== 20) return undefined;
  return getAddress(b);
}

/** Same payee? EVM addresses case-insensitively, Hedera ids exactly. */
export function samePayee(a?: string, b?: string): boolean {
  if (!a || !b) return false;
  return a.startsWith("0x") ? a.toLowerCase() === b.toLowerCase() : a === b;
}
