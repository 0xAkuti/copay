import {
  BaseError,
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
  type Address,
  type Chain,
  type Hex,
  type PublicClient,
  type WalletClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import type { CallResult, Transport, TxReceipt } from "./transport.ts";

export interface ViemTransportOptions {
  name: string;
  rpcUrl: string;
  chainId: number;
  privateKey: Hex;
  explorerTx?: (hash: Hex) => string;
}

/** Standard EVM JSON-RPC transport (Hedera via Hashio, anvil, any EVM chain). */
export class ViemTransport implements Transport {
  readonly name: string;
  readonly chainId: number;
  readonly address: Address;
  readonly chain: Chain;
  readonly public: PublicClient;
  readonly wallet: WalletClient;
  private readonly explorer?: (hash: Hex) => string;

  constructor(o: ViemTransportOptions) {
    this.name = o.name;
    this.chainId = o.chainId;
    this.chain = defineChain({
      id: o.chainId,
      name: o.name,
      nativeCurrency: { name: "native", symbol: "NATIVE", decimals: 18 },
      rpcUrls: { default: { http: [o.rpcUrl] } },
    });
    const account = privateKeyToAccount(o.privateKey);
    this.address = account.address;
    this.public = createPublicClient({ chain: this.chain, transport: http(o.rpcUrl) });
    this.wallet = createWalletClient({ account, chain: this.chain, transport: http(o.rpcUrl) });
    this.explorer = o.explorerTx;
  }

  explorerTx(hash: Hex): string {
    return this.explorer ? this.explorer(hash) : hash;
  }

  nonce(): Promise<number> {
    return this.public.getTransactionCount({ address: this.address, blockTag: "pending" });
  }

  async call(req: { to?: Address; data: Hex; from?: Address }): Promise<CallResult> {
    try {
      const r = await this.public.call({ to: req.to, data: req.data, account: req.from ?? this.address });
      return { ok: true, data: r.data ?? "0x" };
    } catch (e) {
      const data = revertDataOf(e);
      if (data === undefined) throw e;
      return { ok: false, data };
    }
  }

  async send(req: { to?: Address; data: Hex; gas?: bigint }): Promise<TxReceipt> {
    const hash = await this.wallet.sendTransaction({
      account: this.wallet.account!,
      chain: this.chain,
      to: req.to,
      data: req.data,
      gas: req.gas,
    });
    const r = await this.public.waitForTransactionReceipt({ hash, timeout: 120_000 });
    return {
      hash,
      status: r.status,
      gasUsed: r.gasUsed,
      effectiveGasPrice: r.effectiveGasPrice,
      contractAddress: r.contractAddress ?? undefined,
      logs: r.logs.map((l) => ({ address: l.address, topics: l.topics as Hex[], data: l.data })),
    };
  }
}

/** Dig the revert payload out of a viem error chain (undefined if it isn't a revert). */
export function revertDataOf(e: unknown): Hex | undefined {
  if (e instanceof BaseError) {
    const found = e.walk((err) => typeof (err as { data?: unknown }).data === "string");
    const data = (found as { data?: unknown } | null)?.data;
    if (typeof data === "string" && data.startsWith("0x")) return data as Hex;
    const raw = e.walk((err) => typeof (err as { raw?: unknown }).raw === "string") as { raw?: Hex } | null;
    if (raw?.raw) return raw.raw;
    if (/revert/i.test(e.message)) return "0x";
  }
  return undefined;
}
