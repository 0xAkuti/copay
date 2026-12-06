import { schnorr } from "@noble/curves/secp256k1.js";
import {
  EVM_CHAIN_ID,
  MAX_GAS_PER_EVM_CALL,
  MIN_GAS_PRICE,
  TachiClient,
  buildCallTx,
  buildDeployTx,
  evmAddressFromPubKey,
  evmTxHash,
  maxGasFeeSats,
  signEVMTx,
} from "@tachibtc/tachi-sdk-ts";
import { bytesToHex, getAddress, hexToBytes, type Address, type Hex } from "viem";
import { TxSimulationError, type CallResult, type Transport, type TxReceipt } from "./transport.ts";

export const TACHI_SIGNET_RPC = "https://rpc-signet.tachibtc.com";
export const TACHI_SIGNET_EXPLORER = "https://signet.tachibtcscan.com";
export const TACHI_CHAIN_ID = Number(EVM_CHAIN_ID); // 1413695561 ("TCHI")

export interface TachiTransportOptions {
  privateKey: Hex;
  baseUrl?: string;
  /** Millisats per gas. */
  gasPrice?: bigint;
  /** Gas headroom multiplier over the simulated gas use (percent). */
  gasHeadroomPct?: number;
  receiptTimeoutMs?: number;
  pollMs?: number;
}

/**
 * Tachi (EVM on Bitcoin) transport. Tachi has no eth_* JSON-RPC: transactions are Tachi-format
 * (VTXO inputs pay gas in sats, BIP-340 Schnorr signature) and go through the Tachi SDK.
 *
 * `address` is the EVM address Tachi derives from the key's 32-byte x-only public key. For keys
 * whose public key has an odd Y it differs from the key's Ethereum address.
 */
export class TachiTransport implements Transport {
  readonly name = "tachi";
  readonly chainId = TACHI_CHAIN_ID;
  readonly address: Address;
  readonly client: TachiClient;
  readonly pubKeyHex: string;
  private readonly secret: Uint8Array;
  private readonly pubKey: Uint8Array;
  private readonly gasPrice: bigint;
  private readonly headroom: number;
  private readonly receiptTimeoutMs: number;
  private readonly pollMs: number;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(o: TachiTransportOptions) {
    this.secret = hexToBytes(o.privateKey);
    this.pubKey = schnorr.getPublicKey(this.secret);
    this.pubKeyHex = bytesToHex(this.pubKey).slice(2);
    this.address = getAddress(evmAddressFromPubKey(this.pubKey));
    this.client = new TachiClient({ baseUrl: o.baseUrl ?? TACHI_SIGNET_RPC });
    this.gasPrice = o.gasPrice ?? MIN_GAS_PRICE;
    this.headroom = o.gasHeadroomPct ?? 130;
    this.receiptTimeoutMs = o.receiptTimeoutMs ?? 120_000;
    this.pollMs = o.pollMs ?? 1_500;
  }

  explorerTx(hash: Hex): string {
    return `${TACHI_SIGNET_EXPLORER}/tx/${hash.replace(/^0x/, "")}`;
  }

  async nonce(): Promise<number> {
    return Number(await this.client.getEvmNonce(this.pubKeyHex));
  }

  /** Spendable sats (unspent, unlocked VTXOs). */
  async balanceSats(): Promise<bigint> {
    const { vtxos } = await this.client.getAddressVtxos(this.pubKeyHex);
    return vtxos.filter((v) => !v.spent && !v.locked).reduce((s, v) => s + BigInt(v.amount), 0n);
  }

  async call(req: { to?: Address; data: Hex; from?: Address }): Promise<CallResult> {
    const r = await this.client.evmCall({
      from: req.from ?? this.address,
      to: req.to,
      data: req.data,
      gas: Number(MAX_GAS_PER_EVM_CALL),
    });
    return { ok: r.status === 1, data: (r.return_data ?? "0x") as Hex, gasUsed: BigInt(r.gas_used) };
  }

  /** Serialized: each tx spends the sender's VTXOs, so sends must not interleave. */
  send(req: { to?: Address; data: Hex; gas?: bigint }): Promise<TxReceipt> {
    const run = this.queue.then(() => this.sendNow(req));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async sendNow(req: { to?: Address; data: Hex; gas?: bigint }): Promise<TxReceipt> {
    const sim = await this.call({ to: req.to, data: req.data });
    if (!sim.ok) throw new TxSimulationError(`tachi simulation reverted`, sim.data);
    const gasLimit =
      req.gas ?? minBig(MAX_GAS_PER_EVM_CALL, (sim.gasUsed! * BigInt(this.headroom)) / 100n + 10_000n);

    const { vtxos } = await this.client.getAddressVtxos(this.pubKeyHex);
    const spendable = vtxos.filter((v) => !v.spent && !v.locked);
    const inputsTotal = spendable.reduce((s, v) => s + BigInt(v.amount), 0n);
    const fee = maxGasFeeSats({ gasLimit, gasPrice: this.gasPrice });
    if (inputsTotal < fee) throw new Error(`tachi: need ${fee} sats for gas, have ${inputsTotal}`);
    const change = inputsTotal - fee;

    const common = {
      inputs: spendable.map((v) => v.id),
      outputs: change > 0n ? [{ owner: this.pubKey, amount: change }] : [],
      pubKey: this.pubKey,
      nonce: await this.client.getEvmNonce(this.pubKeyHex),
      gasLimit,
      gasPrice: this.gasPrice,
    };
    const tx = req.to ? buildCallTx({ ...common, to: req.to, data: req.data }) : buildDeployTx({ ...common, initCode: req.data });
    const signed = await signEVMTx(tx, (sigHash) => schnorr.sign(sigHash, this.secret));
    const res = (await this.client.sendEvmTx(signed)) as { result?: { code?: number; log?: string } };
    if (res.result?.code) throw new Error(`tachi broadcast rejected (code ${res.result.code}): ${res.result.log ?? ""}`);

    const hash = (await evmTxHash(signed)) as string;
    const h = (hash.startsWith("0x") ? hash : `0x${hash}`) as Hex;
    const deadline = Date.now() + this.receiptTimeoutMs;
    for (;;) {
      try {
        const r = await this.client.getEvmReceipt(h.slice(2));
        return {
          hash: h,
          status: r.status === 1 ? "success" : "reverted",
          gasUsed: BigInt(r.gas_used),
          contractAddress: r.contract_address ? getAddress(r.contract_address) : undefined,
          logs: r.logs.map((l) => ({ address: getAddress(l.address), topics: l.topics as Hex[], data: l.data as Hex })),
          revertData: r.status === 1 ? undefined : ((r.return_data ?? "0x") as Hex),
        };
      } catch (e) {
        if (Date.now() > deadline) throw new Error(`tachi: no receipt for ${h} after ${this.receiptTimeoutMs}ms: ${e}`);
        await new Promise((r) => setTimeout(r, this.pollMs));
      }
    }
  }
}

const minBig = (a: bigint, b: bigint) => (a < b ? a : b);
