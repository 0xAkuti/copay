/**
 * ENSIP-28 Name Owned Accounts: a name lists the accounts it operates per chain, and every listed
 * account signs EIP-712 consent to being listed. Owned accounts are not payment addresses (those
 * are addr records); they say "this agent operates these keys".
 */
import { decodeAbiParameters, encodeAbiParameters, getAddress, namehash, recoverTypedDataAddress, type Address, type Hex, type LocalAccount } from "viem";
import { normalize } from "viem/ens";

export const CONSENT_TYPES = {
  Consent: [
    { name: "node", type: "bytes32" },
    { name: "accountChainId", type: "uint256" },
    { name: "account", type: "address" },
    { name: "expiresAt", type: "uint256" },
  ],
} as const;

/** EIP-712 domain: chainId is the chain the name's records live on (1 or 11155111); no verifying contract. */
export const consentDomain = (recordsChainId: number) => ({ name: "ENS Name Owned Accounts", version: "1", chainId: recordsChainId }) as const;

export const listingKey = (chainId: number | bigint) => `accounts[${chainId}]`;
export const proofKey = (chainId: number | bigint, account: Address) => `accounts[${chainId}][${account.toLowerCase()}]`;
export const CHAINS_KEY = "accounts-chains";

export const MAX_EXPIRY_S = 2 * 366 * 86_400;

export function encodeListing(accounts: Address[]): Hex {
  return accounts.length ? encodeAbiParameters(accounts.map(() => ({ type: "address" })), accounts) : "0x";
}

export function decodeListing(v?: Hex): Address[] {
  if (!v || v === "0x") return [];
  const n = (v.length - 2) / 64;
  if (!Number.isInteger(n)) throw new Error("listing is not a whole number of 32-byte words");
  return (decodeAbiParameters(Array.from({ length: n }, () => ({ type: "address" })), v) as Address[]).map((a) => getAddress(a));
}

export function encodeChains(chainIds: Array<number | bigint>): Hex {
  return chainIds.length ? encodeAbiParameters(chainIds.map(() => ({ type: "uint256" })), chainIds.map(BigInt)) : "0x";
}

export function decodeChains(v?: Hex): bigint[] {
  if (!v || v === "0x") return [];
  const n = (v.length - 2) / 64;
  return decodeAbiParameters(Array.from({ length: n }, () => ({ type: "uint256" })), v) as bigint[];
}

export const encodeProof = (expiresAt: bigint, signature: Hex): Hex => encodeAbiParameters([{ type: "uint256" }, { type: "bytes" }], [expiresAt, signature]);

export function decodeProof(v?: Hex): { expiresAt: bigint; signature: Hex } | undefined {
  if (!v || v === "0x") return undefined;
  const [expiresAt, signature] = decodeAbiParameters([{ type: "uint256" }, { type: "bytes" }], v);
  return { expiresAt, signature };
}

/** The account signs consent to being listed by `name` for `accountChainId`. */
export async function signConsent(o: { account: LocalAccount; name: string; accountChainId: number; recordsChainId: number; expiresAt: bigint }): Promise<Hex> {
  if (!o.account.signTypedData) throw new Error("account cannot sign typed data");
  const sign = o.account.signTypedData as (p: unknown) => Promise<Hex>;
  return sign({
    domain: consentDomain(o.recordsChainId),
    types: CONSENT_TYPES,
    primaryType: "Consent",
    message: { node: namehash(normalize(o.name)), accountChainId: BigInt(o.accountChainId), account: o.account.address, expiresAt: o.expiresAt },
  });
}

export type ConsentCheck = { account: Address; chainId: bigint; ok: boolean; reason?: string; expiresAt?: bigint };

/**
 * Verify one listed account's proof. EOAs are checked with ecrecover; accounts with code need
 * ERC-1271 on their own chain, which `isContract` + `erc1271` let the caller supply.
 */
export async function verifyConsent(o: {
  name: string;
  recordsChainId: number;
  chainId: bigint;
  account: Address;
  proof?: Hex;
  nowS?: bigint;
  erc1271?: (account: Address, digestTypedData: { domain: unknown; types: unknown; message: unknown }, signature: Hex) => Promise<boolean | undefined>;
}): Promise<ConsentCheck> {
  const base = { account: o.account, chainId: o.chainId };
  let p: ReturnType<typeof decodeProof>;
  try {
    p = decodeProof(o.proof);
  } catch {
    return { ...base, ok: false, reason: "malformed proof" };
  }
  if (!p || p.expiresAt === 0n || p.signature === "0x") return { ...base, ok: false, reason: "no consent proof" };
  const now = o.nowS ?? BigInt(Math.floor(Date.now() / 1000));
  if (now >= p.expiresAt) return { ...base, ok: false, reason: "consent expired", expiresAt: p.expiresAt };
  if (p.expiresAt > now + BigInt(MAX_EXPIRY_S)) return { ...base, ok: false, reason: "expiry more than two years away", expiresAt: p.expiresAt };
  const typed = {
    domain: consentDomain(o.recordsChainId),
    types: CONSENT_TYPES,
    primaryType: "Consent" as const,
    message: { node: namehash(normalize(o.name)), accountChainId: o.chainId, account: o.account, expiresAt: p.expiresAt },
  };
  if (o.erc1271) {
    const r = await o.erc1271(o.account, typed, p.signature);
    if (r !== undefined) return { ...base, ok: r, reason: r ? undefined : "ERC-1271 rejected the consent", expiresAt: p.expiresAt };
  }
  try {
    const signer = await recoverTypedDataAddress({ ...typed, signature: p.signature });
    const ok = signer.toLowerCase() === o.account.toLowerCase();
    return { ...base, ok, reason: ok ? undefined : "signature is not from the listed account", expiresAt: p.expiresAt };
  } catch {
    return { ...base, ok: false, reason: "invalid signature", expiresAt: p.expiresAt };
  }
}
