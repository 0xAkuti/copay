/**
 * x402 `batch-settlement` and `auth-capture` on rails without canonical deployments (Tachi): the stock
 * @x402/evm server and facilitator schemes, with CoPay as its own in-process facilitator. Writes go
 * through a rail Transport (Tachi SDK or viem), so the same code runs on Tachi and on anvil.
 */
import { x402Facilitator } from "@x402/core/facilitator";
import { x402ResourceServer } from "@x402/core/server";
import type { PaymentPayload, PaymentRequirements } from "@x402/core/types";
import { registerAuthCaptureDeployment, useBatchSettlementDeployment } from "@x402/evm";
import { AuthCaptureEvmScheme as AuthCaptureFacilitator } from "@x402/evm/auth-capture/facilitator";
import { AuthCaptureEvmScheme as AuthCaptureServer } from "@x402/evm/auth-capture/server";
import { BatchSettlementEvmScheme as BatchFacilitator } from "@x402/evm/batch-settlement/facilitator";
import { BatchSettlementChannelManager, BatchSettlementEvmScheme as BatchServer } from "@x402/evm/batch-settlement/server";
import type { Transport, TxReceipt, X402Deployment } from "@copay/rails";
import {
  decodeFunctionResult,
  encodeFunctionData,
  getAddress,
  verifyTypedData,
  type Abi,
  type Address,
  type Hex,
  type LocalAccount,
  type Log,
} from "viem";
import type { Micros } from "@copay/core";
import type { Caip2, PaymentRail, SettleResult, VerifyResult } from "./payments.ts";

export const BATCH_SCHEME = "batch-settlement";
export const AUTH_CAPTURE_SCHEME = "auth-capture";

/** Make the patched @x402/evm (client, server, facilitator) use a rail's own deployment. Process-wide. */
export function useX402Deployment(dep: X402Deployment): void {
  useBatchSettlementDeployment({ batchSettlement: dep.batchSettlement.router, erc3009DepositCollector: dep.batchSettlement.erc3009DepositCollector });
  registerAuthCaptureDeployment({
    escrow: dep.authCapture.escrow,
    eip3009Collector: dep.authCapture.eip3009Collector,
    operatorRefundCollector: dep.authCapture.operatorRefundCollector,
  });
}

/** Multicall3's canonical address; Tachi has no Multicall3, so its `tryAggregate` reads run one by one. */
export const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11" as Address;

/** Multicall3 `tryAggregate(false, calls)` emulated with individual read-only calls. */
export async function tryAggregate(t: Pick<Transport, "call">, calls: Array<{ target: Address; callData: Hex }>) {
  return Promise.all(
    calls.map(async (c) => {
      const r = await t.call({ to: c.target, data: c.callData }).catch(() => ({ ok: false, data: "0x" as Hex }));
      return { success: r.ok, returnData: r.data };
    }),
  );
}

/** EXTCODECOPY of `addr` through a simulated creation (no eth_getCode on Tachi). */
function getCodeInitcode(addr: Address): Hex {
  const a = addr.slice(2).toLowerCase();
  return `0x73${a}3b806000600073${a}3c6000f3` as Hex;
}

/**
 * The @x402/evm facilitator signer over a rail Transport. Transport.send waits for the receipt, so
 * writes return once mined and waitForTransactionReceipt answers from the cache.
 */
export function transportFacilitatorSigner(t: Transport) {
  const receipts = new Map<string, TxReceipt>();
  const toViemLogs = (r: TxReceipt): Log[] =>
    r.logs.map((l, i) => ({ address: l.address, topics: l.topics as [Hex, ...Hex[]], data: l.data, logIndex: i, transactionHash: r.hash, blockHash: null, blockNumber: null, transactionIndex: null, removed: false }) as unknown as Log);
  const send = async (to: Address, data: Hex, gas?: bigint): Promise<Hex> => {
    const r = await t.send({ to, data, gas });
    receipts.set(r.hash.toLowerCase(), r);
    if (r.status !== "success") throw new Error(`transaction reverted (${r.hash})`);
    return r.hash;
  };
  return {
    address: t.address,
    getAddresses: () => [t.address] as const,
    async readContract(a: { address: Address; abi: readonly unknown[]; functionName: string; args?: readonly unknown[]; account?: Address }) {
      if (getAddress(a.address) === MULTICALL3 && a.functionName === "tryAggregate") return tryAggregate(t, a.args![1] as Array<{ target: Address; callData: Hex }>);
      const data = encodeFunctionData({ abi: a.abi as Abi, functionName: a.functionName, args: a.args as never });
      const r = await t.call({ to: a.address, data, from: a.account });
      if (!r.ok) throw new Error(`${a.functionName} reverted: ${r.data}`);
      return decodeFunctionResult({ abi: a.abi as Abi, functionName: a.functionName, data: r.data });
    },
    verifyTypedData: (a: { address: Address; domain: Record<string, unknown>; types: Record<string, unknown>; primaryType: string; message: Record<string, unknown>; signature: Hex }) =>
      verifyTypedData(a as never),
    writeContract: (a: { address: Address; abi: readonly unknown[]; functionName: string; args: readonly unknown[]; gas?: bigint; dataSuffix?: Hex }) =>
      send(a.address, (encodeFunctionData({ abi: a.abi as Abi, functionName: a.functionName, args: a.args as never }) + (a.dataSuffix?.slice(2) ?? "")) as Hex, a.gas),
    sendTransaction: (a: { to: Address; data: Hex }) => send(a.to, a.data),
    async waitForTransactionReceipt(a: { hash: Hex }) {
      const r = receipts.get(a.hash.toLowerCase());
      if (!r) throw new Error(`no receipt for ${a.hash}`);
      return { status: r.status, logs: toViemLogs(r) };
    },
    async getCode(a: { address: Address }) {
      const r = await t.call({ data: getCodeInitcode(a.address) });
      return r.ok && r.data !== "0x" ? r.data : undefined;
    },
  };
}

/** In-process FacilitatorClient for a local x402Facilitator. */
function localFacilitatorClient(f: x402Facilitator) {
  return {
    verify: (p: PaymentPayload, r: PaymentRequirements) => f.verify(p, r),
    settle: (p: PaymentPayload, r: PaymentRequirements) => f.settle(p, r),
    getSupported: async () => f.getSupported() as never,
  };
}

export interface SchemeRailOptions {
  /** Engine rail id these payments count towards (the same as the rail's `exact` payments). */
  id: string;
  chainId: number;
  token: Address;
  tokenName: string;
  tokenSymbol: string;
  /** Receives the payments; also CoPay's `msg.sender` on the chain. */
  transport: Transport;
  /** Signs EIP-712 claim / refund / capture authorizations (CoPay's key as an EVM account). */
  authorizer: LocalAccount;
  deployment: X402Deployment;
  /** How long an auth-capture hold waits for its capture before it is voided (default 180 s). */
  holdMs?: number;
  /** Claim and settle vouchers every this many seconds (0: never automatically). */
  claimIntervalSecs?: number;
  log?: (event: string, data: Record<string, unknown>) => void;
  /** Explorer link for a transaction hash. */
  explorerTx?: (tx: string) => string;
}

/**
 * `batch-settlement` and `auth-capture` for one rail, behind the gateway's PaymentRail interface.
 * Requirements are built once by the stock server schemes (they fill in receiverAuthorizer,
 * withdraw delay, deadlines, ...) and reused with a per-request amount.
 */
export class X402SchemeRails {
  readonly batch: PaymentRail;
  readonly authCapture: PaymentRail;
  readonly server: x402ResourceServer;
  readonly channels: BatchSettlementChannelManager;
  readonly deployment: X402Deployment;
  private templates = new Map<string, PaymentRequirements>();
  /** auth-capture holds authorized before the handler, voided unless captured in time (by payload signature). */
  private holds = new Map<string, ReturnType<typeof setTimeout>>();

  private constructor(
    private readonly o: SchemeRailOptions,
    server: x402ResourceServer,
    channels: BatchSettlementChannelManager,
  ) {
    this.server = server;
    this.channels = channels;
    this.deployment = o.deployment;
    this.batch = this.rail(BATCH_SCHEME);
    this.authCapture = this.rail(AUTH_CAPTURE_SCHEME);
  }

  static async create(o: SchemeRailOptions): Promise<X402SchemeRails> {
    useX402Deployment(o.deployment);
    const network = `eip155:${o.chainId}` as Caip2;
    const signer = transportFacilitatorSigner(o.transport);
    const authorizer = { address: o.authorizer.address, signTypedData: (p: never) => o.authorizer.signTypedData(p) };

    const facilitator = new x402Facilitator()
      .register(network as never, new BatchFacilitator(signer as never, authorizer as never))
      .register(network as never, new AuthCaptureFacilitator(signer as never));
    const client = localFacilitatorClient(facilitator);
    const batchServer = new BatchServer(getAddress(o.transport.address), { receiverAuthorizerSigner: authorizer as never });
    const server = new x402ResourceServer(client as never)
      .register(network as never, batchServer as never)
      .register(network as never, new AuthCaptureServer({ receiverAuthorizerSigner: authorizer } as never) as never);
    await server.initialize();
    const channels = new BatchSettlementChannelManager({ scheme: batchServer, facilitator: client as never, receiver: getAddress(o.transport.address), token: o.token, network: network as never });
    const rails = new X402SchemeRails(o, server, channels);
    await rails.buildTemplates(network);
    if (o.claimIntervalSecs) {
      channels.start({
        claimIntervalSecs: o.claimIntervalSecs,
        settleIntervalSecs: o.claimIntervalSecs,
        onClaim: (r) => o.log?.("x402_batch_claim", { vouchers: r.vouchers, tx: r.transaction }),
        onSettle: (r) => o.log?.("x402_batch_settle", { tx: r.transaction }),
        onError: (e) => o.log?.("x402_batch_error", { error: (e as Error).message }),
      });
    }
    return rails;
  }

  private async buildTemplates(network: Caip2) {
    const base = { network, payTo: getAddress(this.o.transport.address), price: { amount: "1000", asset: this.o.token, extra: { name: this.o.tokenName, version: "1" } }, maxTimeoutSeconds: 180 };
    const [batch] = await this.server.buildPaymentRequirements({ ...base, scheme: BATCH_SCHEME } as never);
    const [ac] = await this.server.buildPaymentRequirements({
      ...base,
      scheme: AUTH_CAPTURE_SCHEME,
      // Escrow flow, captured in the same request (CoPay settles once the upstream data is in hand).
      // CoPay's key authorizes captures and refunds; no fee on top of CoPay's price.
      price: {
        ...base.price,
        extra: {
          ...base.price.extra,
          authCaptureEscrow: this.o.deployment.authCapture.escrow,
          paymentFlow: "escrow",
          captureMode: "sync",
          captureDeadlineSeconds: 3600,
          refundDeadlineSeconds: 86400,
          receiverAuthorizer: this.o.authorizer.address,
          feeRecipient: base.payTo,
          minFeeBps: 0,
          maxFeeBps: 0,
        },
      },
    } as never);
    if (!batch || !ac) throw new Error("x402 schemes: no requirements built");
    this.templates.set(BATCH_SCHEME, batch);
    this.templates.set(AUTH_CAPTURE_SCHEME, ac);
  }

  requirementsFor(scheme: string, amount: Micros): PaymentRequirements {
    const t = this.templates.get(scheme);
    if (!t) throw new Error(`unknown scheme ${scheme}`);
    return { ...t, amount: amount.toString(), extra: { ...t.extra } };
  }

  /**
   * auth-capture "escrow" flow, mapped onto CoPay's request: authorize (funds held in escrow) before
   * the upstream fetch, capture in `settle` once the data is in hand. A hold that is never captured
   * (upstream failure, price change, already owned) is voided after `holdMs`.
   */
  private async authorizeHold(payload: PaymentPayload, req: PaymentRequirements, holdMs = this.o.holdMs ?? 180_000): Promise<VerifyResult> {
    try {
      const r = await this.server.settlePayment(payload, req, undefined, undefined, undefined, "before-handler");
      if (!r.success) return { ok: false, reason: r.errorReason ?? r.errorMessage ?? "authorization failed" };
      this.o.log?.("x402_authorize", { scheme: AUTH_CAPTURE_SCHEME, tx: r.transaction || null });
      const key = holdKey(payload);
      const timer = setTimeout(() => {
        this.holds.delete(key);
        const d = this.server.createPaymentCancellationDispatcher(payload, req, undefined, undefined, ["before-handler"]);
        void Promise.resolve(d.cancel({ reason: "not captured" } as never))
          .then(() => this.o.log?.("x402_void", { scheme: AUTH_CAPTURE_SCHEME }))
          .catch((e) => this.o.log?.("x402_void_failed", { error: (e as Error).message }));
      }, holdMs);
      timer.unref?.();
      this.holds.set(key, timer);
      const payer = r.payer ?? (payload.payload as { authorization?: { from?: string } }).authorization?.from;
      return { ok: true, payer: payer?.toLowerCase() };
    } catch (e) {
      return { ok: false, reason: (e as Error).message };
    }
  }

  private releaseHoldTimer(payload: PaymentPayload) {
    const key = holdKey(payload);
    clearTimeout(this.holds.get(key));
    this.holds.delete(key);
  }

  /**
   * One rail that accepts `exact` (the base rail) plus batch-settlement and auth-capture, all counted
   * on the base rail's engine id. Verify and settle dispatch on the requirement's scheme.
   */
  wrap(base: PaymentRail): PaymentRail {
    const bySchemeName = (scheme: string | undefined): PaymentRail =>
      scheme === BATCH_SCHEME ? this.batch : scheme === AUTH_CAPTURE_SCHEME ? this.authCapture : base;
    return {
      id: base.id,
      network: base.network,
      tokenSymbol: base.tokenSymbol,
      payout: base.payout?.bind(base),
      requirements: (amount) => base.requirements(amount),
      offers: (amount) => [base.requirements(amount), this.requirementsFor(BATCH_SCHEME, amount), this.requirementsFor(AUTH_CAPTURE_SCHEME, amount)],
      requirementsFor: (scheme, amount) => bySchemeName(scheme).requirements(amount),
      verify: (payload, req) => bySchemeName(req.scheme).verify(payload, req),
      settle: (payload, req) => bySchemeName(req.scheme).settle(payload, req),
      explorerTx: (tx) => base.explorerTx(tx),
    };
  }

  async stop() {
    for (const t of this.holds.values()) clearTimeout(t);
    await this.channels.stop({ flush: false });
  }

  private rail(scheme: string): PaymentRail {
    const self = this;
    return {
      id: self.o.id,
      network: `eip155:${self.o.chainId}` as Caip2,
      tokenSymbol: self.o.tokenSymbol,
      requirements: (amount: Micros) => self.requirementsFor(scheme, amount),
      async verify(payload: PaymentPayload, req: PaymentRequirements): Promise<VerifyResult> {
        if (scheme === AUTH_CAPTURE_SCHEME) return self.authorizeHold(payload, req);
        try {
          const r = await self.server.verifyPayment(payload, req);
          if (!r.isValid) {
            const reason = r.invalidReason ?? r.invalidMessage ?? "invalid payment";
            // The stock server attaches its channel state to the 402 so the client can recover.
            const pr = await self.server.createPaymentRequiredResponse([req], payload.resource ?? { url: "" }, reason, undefined, undefined, payload).catch(() => undefined);
            const corrective = pr?.accepts.some((a) => a.extra && "channelState" in a.extra) ? pr : undefined;
            return { ok: false, reason, corrective };
          }
          // auth-capture's verify doesn't name the payer: it is the EIP-3009 authorization's `from`.
          const payer = r.payer ?? (payload.payload as { authorization?: { from?: string } }).authorization?.from;
          return { ok: true, payer: payer?.toLowerCase() };
        } catch (e) {
          return { ok: false, reason: (e as Error).message };
        }
      },
      async settle(payload: PaymentPayload, req: PaymentRequirements): Promise<SettleResult> {
        if (scheme === AUTH_CAPTURE_SCHEME) self.releaseHoldTimer(payload);
        try {
          const r = await self.server.settlePayment(payload, req);
          if (!r.success) return { ok: false, reason: r.errorReason ?? r.errorMessage ?? "settlement failed" };
          self.o.log?.("x402_settle", { scheme, tx: r.transaction || null });
          return { ok: true, tx: r.transaction || undefined, response: r };
        } catch (e) {
          return { ok: false, reason: (e as Error).message };
        }
      },
      explorerTx: (tx: string) => self.o.explorerTx?.(tx) ?? tx,
    };
  }
}

const holdKey = (p: PaymentPayload) => String((p.payload as { signature?: string }).signature ?? JSON.stringify(p.payload));
