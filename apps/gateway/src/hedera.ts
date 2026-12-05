import { AccountId, TokenId, TransferTransaction, type Client } from "@hiero-ledger/sdk";
import { x402Client } from "@x402/core/client";
import { wrapFetchWithPayment } from "@x402/fetch";
import { PrivateKey, createClientHederaSigner } from "@x402/hedera";
import { ExactHederaScheme } from "@x402/hedera/exact/client";
import type { Fetcher } from "./upstream.ts";

export type HederaNet = "testnet" | "mainnet";

export const HEDERA = {
  testnet: {
    caip2: "hedera:testnet" as const,
    rail: "hedera-testnet",
    usdc: "0.0.429274",
    mirror: "https://testnet.mirrornode.hedera.com",
    facilitator: "https://api.testnet.blocky402.com",
    explorer: "https://hashscan.io/testnet",
  },
  mainnet: {
    caip2: "hedera:mainnet" as const,
    rail: "hedera",
    usdc: "0.0.456858",
    mirror: "https://mainnet.mirrornode.hedera.com",
    facilitator: "https://api.blocky402.com",
    explorer: "https://hashscan.io/mainnet",
  },
} satisfies Record<HederaNet, unknown>;

/** Resolves Hedera account ids to EVM addresses via the mirror node (cached). */
export function mirrorResolver(net: HederaNet, fetcher: Fetcher = fetch) {
  const cache = new Map<string, string>();
  return async (accountId: string): Promise<string> => {
    if (/^0x[0-9a-fA-F]{40}$/.test(accountId)) return accountId.toLowerCase();
    const hit = cache.get(accountId);
    if (hit) return hit;
    const r = await fetcher(`${HEDERA[net].mirror}/api/v1/accounts/${accountId}`);
    if (!r.ok) return accountId;
    const evm = ((await r.json()) as { evm_address?: string }).evm_address?.toLowerCase() ?? accountId;
    cache.set(accountId, evm);
    return evm;
  };
}

/** Facilitator fee payer advertised in /supported (Blocky402 sponsors the HBAR fee). */
export async function facilitatorFeePayer(facilitatorUrl: string, caip2: string, fetcher: Fetcher = fetch): Promise<string> {
  const r = await fetcher(`${facilitatorUrl.replace(/\/$/, "")}/supported`);
  if (!r.ok) throw new Error(`facilitator /supported ${r.status}`);
  const s = (await r.json()) as { kinds?: Array<{ network: string; scheme: string; extra?: { feePayer?: string } }> };
  const k = s.kinds?.find((x) => x.network === caip2 && x.scheme === "exact" && x.extra?.feePayer);
  if (!k?.extra?.feePayer) throw new Error(`facilitator has no exact/${caip2} fee payer`);
  return k.extra.feePayer;
}

/**
 * CoPay's own x402 wallet for paying upstream Hedera services (the reselling side).
 * Capped per payment so a mispriced upstream can never drain the treasury.
 */
export function hederaUpstreamFetch(o: { net: HederaNet; accountId: string; privateKeyHex: string; maxPerPaymentAtomic: string; baseFetch?: Fetcher }): Fetcher {
  const key = PrivateKey.fromStringECDSA(o.privateKeyHex.replace(/^0x/, ""));
  const signer = createClientHederaSigner(o.accountId, key, { network: HEDERA[o.net].caip2 });
  const client = x402Client.fromConfig({
    schemes: [{ network: HEDERA[o.net].caip2, client: new ExactHederaScheme(signer) }],
    spendControls: { allowedAssets: [{ network: HEDERA[o.net].caip2, asset: HEDERA[o.net].usdc, maxAmountPerPayment: o.maxPerPaymentAtomic }] },
  });
  return wrapFetchWithPayment((o.baseFetch ?? fetch) as typeof fetch, client) as Fetcher;
}

/**
 * Withdrawals on Hedera: a plain HTS USDC transfer from CoPay's account. Agents are identified by
 * their EVM address; the mirror node maps it back to the account id (alias or long-zero address).
 */
export function hederaUsdcPayout(o: { net: HederaNet; client: Client; from: string; fetcher?: Fetcher }) {
  const fetcher = o.fetcher ?? fetch;
  return async (agent: string, amount: bigint): Promise<string> => {
    const r = await fetcher(`${HEDERA[o.net].mirror}/api/v1/accounts/${agent}`);
    if (!r.ok) throw new Error(`no Hedera account for ${agent} (mirror ${r.status})`);
    const to = ((await r.json()) as { account?: string }).account;
    if (!to) throw new Error(`no Hedera account for ${agent}`);
    const usdc = TokenId.fromString(HEDERA[o.net].usdc);
    const tx = await new TransferTransaction()
      .addTokenTransfer(usdc, AccountId.fromString(o.from), -Number(amount))
      .addTokenTransfer(usdc, AccountId.fromString(to), Number(amount))
      .setTransactionMemo("CoPay credit withdrawal")
      .execute(o.client);
    const receipt = await tx.getReceipt(o.client);
    if (receipt.status.toString() !== "SUCCESS") throw new Error(`transfer ${receipt.status.toString()}`);
    return tx.transactionId.toString();
  };
}
