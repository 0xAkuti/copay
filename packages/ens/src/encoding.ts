import { bytesToHex, concat, getAddress, hexToBytes, numberToHex, size, stringToBytes, type Address, type Hex } from "viem";

/** DNS wire-format name (ENSv2 resolvers and registries take names as bytes). */
export function dnsEncode(name: string): Hex {
  const parts: Uint8Array[] = [];
  for (const label of name.split(".")) {
    const b = stringToBytes(label);
    if (b.length === 0 || b.length > 255) throw new Error(`invalid label in ${name}`);
    parts.push(new Uint8Array([b.length]), b);
  }
  parts.push(new Uint8Array([0]));
  return bytesToHex(concatBytes(parts));
}

/**
 * ERC-7930 interoperable address (v1) for an EIP-155 chain: version 0x0001, chain type 0x0000,
 * chain reference = minimal big-endian chain id, then the address (or empty for the native asset).
 */
export function erc7930(chainId: number | bigint, address?: Address): Hex {
  const ref = numberToHex(BigInt(chainId));
  const refHex = (ref.length % 2 ? `0x0${ref.slice(2)}` : ref) as Hex;
  const addr = address ? getAddress(address).toLowerCase() as Hex : "0x";
  return concat(["0x0001", "0x0000", numberToHex(size(refHex), { size: 1 }), refHex, numberToHex(address ? 20 : 0, { size: 1 }), addr]);
}

/** ENSIP-31 `payment-preference` value: interoperable addresses concatenated in preference order. */
export function paymentPreference(entries: Array<{ chainId: number | bigint; token?: Address }>): Hex {
  return entries.length ? concat(entries.map((e) => erc7930(e.chainId, e.token))) : "0x";
}

/** Inverse of `paymentPreference` (EIP-155 entries only). */
export function parsePaymentPreference(value: Hex): Array<{ chainId: bigint; token?: Address }> {
  const b = hexToBytes(value);
  const out: Array<{ chainId: bigint; token?: Address }> = [];
  for (let i = 0; i < b.length; ) {
    const chainType = (b[i + 2]! << 8) | b[i + 3]!;
    const refLen = b[i + 4]!;
    const ref = b.slice(i + 5, i + 5 + refLen);
    const addrLen = b[i + 5 + refLen]!;
    const addr = b.slice(i + 6 + refLen, i + 6 + refLen + addrLen);
    if (chainType !== 0) throw new Error("only eip155 entries supported");
    out.push({ chainId: ref.length ? BigInt(bytesToHex(ref)) : 0n, token: addrLen ? getAddress(bytesToHex(addr)) : undefined });
    i += 6 + refLen + addrLen;
  }
  return out;
}

/** ENSIP-25 key linking a name to an agent registry entry (e.g. ERC-8004). */
export function agentRegistrationKey(registryChainId: number, registry: Address, agentId: string | number): string {
  return `agent-registration[${erc7930(registryChainId, registry)}][${agentId}]`;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
