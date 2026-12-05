/** Ready-made x402 clients for the rails CoPay accepts. */
import { x402Client } from "@x402/core/client";
import type { LocalAccount } from "viem";

const HEDERA_USDC = { testnet: "0.0.429274", mainnet: "0.0.456858" } as const;

export interface PayerConfig {
  /** Pay Hedera USDC (HTS) natively; the facilitator sponsors HBAR fees. */
  hedera?: { accountId: string; privateKeyHex: string; network: "testnet" | "mainnet" };
  /** Pay EIP-3009 tokens on EVM chains (e.g. Tachi tUSD). */
  evm?: { account: LocalAccount; tokens: Array<{ chainId: number; token: string }> };
  /** Per-payment cap in token micros (6 decimals). Default 1 USD. */
  maxPerPaymentAtomic?: string;
}

/** One x402 client that can pay on every configured rail, each asset capped per payment. */
export async function createPayer(o: PayerConfig): Promise<x402Client> {
  const cap = o.maxPerPaymentAtomic ?? "1000000";
  const schemes: Array<{ network: `${string}:${string}`; client: never }> = [];
  const allowedAssets: Array<{ network: `${string}:${string}`; asset: string; maxAmountPerPayment: string }> = [];
  if (o.hedera) {
    const { PrivateKey, createClientHederaSigner } = await import("@x402/hedera");
    const { ExactHederaScheme } = await import("@x402/hedera/exact/client");
    const network = `hedera:${o.hedera.network}` as const;
    const signer = createClientHederaSigner(o.hedera.accountId, PrivateKey.fromStringECDSA(o.hedera.privateKeyHex.replace(/^0x/, "")), { network });
    schemes.push({ network, client: new ExactHederaScheme(signer) as never });
    allowedAssets.push({ network, asset: HEDERA_USDC[o.hedera.network], maxAmountPerPayment: cap });
  }
  if (o.evm) {
    const { ExactEvmScheme } = await import("@x402/evm/exact/client");
    schemes.push({ network: "eip155:*", client: new ExactEvmScheme(o.evm.account as never) as never });
    for (const t of o.evm.tokens) allowedAssets.push({ network: `eip155:${t.chainId}`, asset: t.token, maxAmountPerPayment: cap });
  }
  if (!schemes.length) throw new Error("configure at least one rail (hedera or evm)");
  return x402Client.fromConfig({ schemes, spendControls: { maxAmountPerPayment: false, allowedAssets } });
}
