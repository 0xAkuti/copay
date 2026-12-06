/** Ready-made x402 clients for the rails CoPay accepts. */
import { x402Client } from "@x402/core/client";
import type { LocalAccount } from "viem";

const HEDERA_USDC = { testnet: "0.0.429274", mainnet: "0.0.456858" } as const;

export type EvmScheme = "exact" | "batch-settlement" | "auth-capture";

/**
 * CoPay's deployments of the x402 batch-settlement and auth-capture contracts on chains without the
 * canonical ones (deployments/tachi-signet-x402.json). Pinned here rather than read from a 402:
 * agents sign EIP-3009 transfers *to* these collectors, so a server must not be able to swap them.
 */
export const X402_DEPLOYMENTS: Record<number, { batchSettlement: `0x${string}`; erc3009DepositCollector: `0x${string}`; escrow: `0x${string}`; eip3009Collector: `0x${string}`; operatorRefundCollector: `0x${string}` }> = {
  1413695561: {
    batchSettlement: "0x7A27F8A718D1C4cbb9b77B69824B0b0B9805a0F2",
    erc3009DepositCollector: "0x9Acdc7Ff184372C2e656820E7EB180F5D5C01886",
    escrow: "0x159318b17D5a8221aaF861A4793873057EC70d37",
    eip3009Collector: "0x258404331C32bD349e1aD7Ceec137b82D35504F4",
    operatorRefundCollector: "0xfA829209D13a23b449591990BaC29BcD1c7dd52d",
  },
};

export interface PayerConfig {
  /** Pay Hedera USDC (HTS) natively; the facilitator sponsors HBAR fees. */
  hedera?: { accountId: string; privateKeyHex: string; network: "testnet" | "mainnet" };
  /**
   * Pay EIP-3009 tokens on EVM chains (e.g. Tachi tUSD). `prefer` orders the x402 schemes to use where
   * the server offers several (default ["exact"]). batch-settlement deposits once and then pays each
   * request with a signed voucher; auth-capture holds the payment in escrow until the data is served.
   * Both run only on chains in X402_DEPLOYMENTS. `channelDir` keeps batch-settlement channel state on
   * disk (Node): without it a restarted payer has to reopen its channel, as it can't read the chain.
   */
  evm?: { account: LocalAccount; tokens: Array<{ chainId: number; token: string }>; prefer?: EvmScheme[]; channelDir?: string };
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
  const prefer = o.evm?.prefer ?? ["exact"];
  if (o.evm) {
    const { ExactEvmScheme } = await import("@x402/evm/exact/client");
    schemes.push({ network: "eip155:*", client: new ExactEvmScheme(o.evm.account as never) as never });
    for (const t of o.evm.tokens) allowedAssets.push({ network: `eip155:${t.chainId}`, asset: t.token, maxAmountPerPayment: cap });
    const chains = [...new Set(o.evm.tokens.map((t) => t.chainId))].filter((c) => X402_DEPLOYMENTS[c]);
    if (chains.length && prefer.some((p) => p !== "exact")) {
      const evm = await import("@x402/evm");
      const { BatchSettlementEvmScheme } = await import("@x402/evm/batch-settlement/client");
      const { AuthCaptureEvmScheme } = await import("@x402/evm/auth-capture/client");
      // No chain reads: Tachi has no eth_* RPC, and these clients pay without one.
      const signer = evm.toClientEvmSigner(o.evm.account as never);
      const storage = o.evm.channelDir
        ? new (await import("@x402/evm/batch-settlement/client/file-storage")).FileClientChannelStorage({ directory: o.evm.channelDir })
        : undefined;
      for (const chainId of chains) {
        const d = X402_DEPLOYMENTS[chainId]!;
        // The patched @x402/evm holds one batch-settlement deployment per process.
        evm.useBatchSettlementDeployment({ batchSettlement: d.batchSettlement, erc3009DepositCollector: d.erc3009DepositCollector });
        evm.registerAuthCaptureDeployment({ escrow: d.escrow, eip3009Collector: d.eip3009Collector, operatorRefundCollector: d.operatorRefundCollector });
        const network = `eip155:${chainId}` as const;
        if (prefer.includes("batch-settlement")) schemes.push({ network, client: new BatchSettlementEvmScheme(signer, { storage }) as never });
        if (prefer.includes("auth-capture")) schemes.push({ network, client: new AuthCaptureEvmScheme(signer) as never });
      }
    }
  }
  if (!schemes.length) throw new Error("configure at least one rail (hedera or evm)");
  const rank = (scheme: string) => {
    const i = prefer.indexOf(scheme as EvmScheme);
    return i === -1 ? prefer.length : i;
  };
  return x402Client.fromConfig({
    schemes,
    spendControls: { maxAmountPerPayment: false, allowedAssets },
    // Among the options this client can pay, take the most preferred scheme (server order breaks ties).
    paymentRequirementsSelector: (_v, reqs) => [...reqs].sort((a, b) => rank(a.scheme) - rank(b.scheme))[0]!,
  });
}
