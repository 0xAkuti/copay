import { HTTPFacilitatorClient } from "@x402/core/server";
import type { PaymentPayload, PaymentRequired, PaymentRequirements, SettleResponse } from "@x402/core/types";
import { TestUSDAbi, type Transport } from "@copay/rails";
import { decodeFunctionResult, encodeFunctionData, getAddress, recoverTypedDataAddress, type Address, type Hex } from "viem";
import type { Micros } from "@copay/core";

export type Caip2 = `${string}:${string}`;

export interface VerifyResult {
  ok: boolean;
  /** A 402 to send instead of a plain rejection, so the client can resync and retry (batch-settlement). */
  corrective?: PaymentRequired;
  /** Normalized agent id (lowercase EVM address when resolvable). */
  payer?: string;
  reason?: string;
}

export interface SettleResult {
  ok: boolean;
  tx?: string;
  reason?: string;
  /** The scheme's full x402 settle response, when the client needs its `extra` (batch-settlement channel state). */
  response?: SettleResponse;
}

/** One way agents can pay CoPay per request (x402 `exact`). */
export interface PaymentRail {
  /** Engine rail id (purchases and credits never mix across rails). */
  readonly id: string;
  /** CAIP-2 network id used in x402 (`hedera:testnet`, `eip155:1413695561`, ...). */
  readonly network: Caip2;
  readonly tokenSymbol: string;
  requirements(amount: Micros): PaymentRequirements;
  /** Every way to pay `amount` on this rail (one per x402 scheme); defaults to [requirements(amount)]. */
  offers?(amount: Micros): PaymentRequirements[];
  /** The requirement for a given scheme, when the rail accepts several. */
  requirementsFor?(scheme: string, amount: Micros): PaymentRequirements | undefined;
  verify(payload: PaymentPayload, req: PaymentRequirements): Promise<VerifyResult>;
  settle(payload: PaymentPayload, req: PaymentRequirements): Promise<SettleResult>;
  explorerTx(tx: string): string;
  /** Pay credits out to an agent (rails without a settlement contract); returns the transaction id. */
  payout?(agent: string, amount: Micros): Promise<string>;
}

// ── Hedera: native HTS transfer via a facilitator (Blocky402) ────────────────

export interface HederaRailOptions {
  id: string;
  network: "hedera:testnet" | "hedera:mainnet";
  /** CoPay's Hedera account (payTo). */
  payTo: string;
  /** USDC token id. */
  asset: string;
  facilitatorUrl: string;
  /** Facilitator fee payer account (from its /supported). */
  feePayer: string;
  /** Resolves a Hedera account id to an agent id (EVM address); defaults to identity. */
  resolvePayer?: (accountId: string) => Promise<string>;
  explorerTx?: (tx: string) => string;
  /** Withdrawals: send `amount` USDC from CoPay's account to the agent; returns the transaction id. */
  payout?: (agent: string, amount: Micros) => Promise<string>;
}

export class HederaExactRail implements PaymentRail {
  readonly id: string;
  readonly network: Caip2;
  readonly tokenSymbol = "USDC";
  private readonly facilitator: HTTPFacilitatorClient;
  readonly payout?: (agent: string, amount: Micros) => Promise<string>;

  constructor(private readonly o: HederaRailOptions) {
    this.id = o.id;
    this.network = o.network;
    this.facilitator = new HTTPFacilitatorClient({ url: o.facilitatorUrl });
    this.payout = o.payout;
  }

  requirements(amount: Micros): PaymentRequirements {
    return {
      scheme: "exact",
      network: this.o.network,
      asset: this.o.asset,
      amount: amount.toString(),
      payTo: this.o.payTo,
      maxTimeoutSeconds: 180,
      extra: { feePayer: this.o.feePayer },
    };
  }

  async verify(payload: PaymentPayload, req: PaymentRequirements): Promise<VerifyResult> {
    const r = await this.facilitator.verify(payload, req);
    if (!r.isValid) return { ok: false, reason: r.invalidReason ?? "invalid payment" };
    const payer = r.payer ? await (this.o.resolvePayer ?? (async (x) => x))(r.payer) : undefined;
    return { ok: true, payer: payer?.toLowerCase() };
  }

  async settle(payload: PaymentPayload, req: PaymentRequirements): Promise<SettleResult> {
    const r = await this.facilitator.settle(payload, req);
    return r.success ? { ok: true, tx: r.transaction } : { ok: false, reason: r.errorReason ?? "settlement failed" };
  }

  explorerTx(tx: string): string {
    return this.o.explorerTx ? this.o.explorerTx(tx) : tx;
  }
}

// ── EVM exact (EIP-3009), facilitated by CoPay itself ───────────────────────

const TRANSFER_WITH_AUTHORIZATION_TYPES = {
  TransferWithAuthorization: [
    { name: "from", type: "address" },
    { name: "to", type: "address" },
    { name: "value", type: "uint256" },
    { name: "validAfter", type: "uint256" },
    { name: "validBefore", type: "uint256" },
    { name: "nonce", type: "bytes32" },
  ],
} as const;

interface Eip3009Payload {
  signature: Hex;
  authorization: { from: Address; to: Address; value: string; validAfter: string; validBefore: string; nonce: Hex };
}

export interface EvmExactRailOptions {
  id: string;
  chainId: number;
  token: Address;
  tokenName: string;
  tokenSymbol: string;
  /** Transport that submits `transferWithAuthorization` (Tachi SDK or viem). */
  transport: Transport;
  /** Defaults to the transport's address. */
  payTo?: Address;
  now?: () => number;
}

/**
 * Standard x402 `exact` on EVM via EIP-3009, with CoPay as its own facilitator. Used for Tachi,
 * which has no public x402 facilitator, and for local anvil tests. Any standard x402 EVM client can pay.
 */
export class EvmExactRail implements PaymentRail {
  readonly id: string;
  readonly network: Caip2;
  readonly tokenSymbol: string;
  readonly payTo: Address;
  private readonly now: () => number;

  constructor(private readonly o: EvmExactRailOptions) {
    this.id = o.id;
    this.network = `eip155:${o.chainId}`;
    this.tokenSymbol = o.tokenSymbol;
    this.payTo = getAddress(o.payTo ?? o.transport.address);
    this.now = o.now ?? Date.now;
  }

  requirements(amount: Micros): PaymentRequirements {
    return {
      scheme: "exact",
      network: this.network,
      asset: this.o.token,
      amount: amount.toString(),
      payTo: this.payTo,
      maxTimeoutSeconds: 180,
      extra: { name: this.o.tokenName, version: "1" },
    };
  }

  async verify(payload: PaymentPayload, req: PaymentRequirements): Promise<VerifyResult> {
    const p = payload.payload as unknown as Eip3009Payload;
    const a = p?.authorization;
    if (!a || !p.signature) return { ok: false, reason: "missing EIP-3009 authorization" };
    if (getAddress(a.to) !== getAddress(req.payTo)) return { ok: false, reason: "wrong payTo" };
    if (BigInt(a.value) < BigInt(req.amount)) return { ok: false, reason: "amount below requirement" };
    const nowSec = BigInt(Math.floor(this.now() / 1000));
    if (BigInt(a.validAfter) >= nowSec) return { ok: false, reason: "authorization not yet valid" };
    if (BigInt(a.validBefore) <= nowSec + 6n) return { ok: false, reason: "authorization expires too soon" };
    const signer = await recoverTypedDataAddress({
      domain: { name: this.o.tokenName, version: "1", chainId: this.o.chainId, verifyingContract: this.o.token },
      types: TRANSFER_WITH_AUTHORIZATION_TYPES,
      primaryType: "TransferWithAuthorization",
      message: { from: a.from, to: a.to, value: BigInt(a.value), validAfter: BigInt(a.validAfter), validBefore: BigInt(a.validBefore), nonce: a.nonce },
      signature: p.signature,
    });
    if (getAddress(signer) !== getAddress(a.from)) return { ok: false, reason: "invalid signature" };
    const [balance, used] = await Promise.all([
      this.read("balanceOf", [a.from]) as Promise<bigint>,
      this.read("authorizationState", [a.from, a.nonce]) as Promise<boolean>,
    ]);
    if (used) return { ok: false, reason: "authorization already used" };
    if (balance < BigInt(a.value)) return { ok: false, reason: "insufficient balance" };
    return { ok: true, payer: a.from.toLowerCase() };
  }

  async settle(payload: PaymentPayload, _req: PaymentRequirements): Promise<SettleResult> {
    const p = payload.payload as unknown as Eip3009Payload;
    const a = p.authorization;
    const data = encodeFunctionData({
      abi: TestUSDAbi,
      functionName: "transferWithAuthorization",
      args: [a.from, a.to, BigInt(a.value), BigInt(a.validAfter), BigInt(a.validBefore), a.nonce, p.signature],
    });
    try {
      const r = await this.o.transport.send({ to: this.o.token, data });
      return r.status === "success" ? { ok: true, tx: r.hash } : { ok: false, reason: `reverted (${r.hash})` };
    } catch (e) {
      return { ok: false, reason: (e as Error).message };
    }
  }

  explorerTx(tx: string): string {
    return this.o.transport.explorerTx ? this.o.transport.explorerTx(tx as Hex) : tx;
  }

  private async read(functionName: "balanceOf" | "authorizationState", args: readonly unknown[]): Promise<unknown> {
    const data = encodeFunctionData({ abi: TestUSDAbi, functionName, args: args as never });
    const r = await this.o.transport.call({ to: this.o.token, data });
    if (!r.ok) throw new Error(`${functionName} reverted`);
    return decodeFunctionResult({ abi: TestUSDAbi, functionName, data: r.data });
  }
}

export class Rails {
  private readonly list: PaymentRail[];
  constructor(rails: PaymentRail[]) {
    this.list = rails;
  }
  all(): readonly PaymentRail[] {
    return this.list;
  }
  byNetwork(network: string): PaymentRail | undefined {
    return this.list.find((r) => r.network === network);
  }
  byId(id: string): PaymentRail | undefined {
    return this.list.find((r) => r.id === id || r.network === id || r.id.startsWith(id));
  }
  get default(): PaymentRail {
    const r = this.list[0];
    if (!r) throw new Error("no payment rails configured");
    return r;
  }
}
