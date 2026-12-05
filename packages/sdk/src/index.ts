/**
 * CoPay client for agents: ask for data with a freshness bound and a patience bound, and pay the
 * pooled price via x402. Payment is whatever x402 client you hand in (Hedera, EVM/Tachi, ...).
 *
 *   const copay = new CoPay({ url: "https://copay.example", account, x402: client });
 *   const r = await copay.fetch("usevouch-price", { pair: "HBAR-USDC" }, { maxAgeSeconds: 60, maxWaitSeconds: 20 });
 */
import { x402HTTPClient, type x402Client } from "@x402/core/client";
import type { PaymentRequired, PaymentRequirements } from "@x402/core/types";
import type { Hex, LocalAccount } from "viem";

export interface FetchOptions {
  /** Oldest response you accept, in seconds (CoPay-Max-Age). */
  maxAgeSeconds?: number;
  /** How long you'd wait for other agents to share the purchase, in seconds (0 = buy now). */
  maxWaitSeconds?: number;
  /** Most you'll pay, in USD. Never pays more, even when falling back to buy-now. */
  maxPriceUsd?: string | number;
  /** Payment rail id (`hedera`, `hedera-testnet`, `tachi`) or CAIP-2 network. */
  rail?: string;
  /** When a pool doesn't form in time, buy at the single-buyer price instead (default true). */
  fallbackToBuyNow?: boolean;
  /** JSON body for POST resources. */
  body?: unknown;
}

export interface Receipt {
  decision: "OWNED" | "HIT" | "BUY_NOW" | "JOIN";
  rail: string;
  purchaseId: string;
  ageSeconds: number;
  consumers: number;
  /** Price of this request, including any part covered by credits. */
  paidUsd?: string;
  /** Part of `paidUsd` covered by rebate credits instead of a new payment. */
  creditUsedUsd?: string;
  position?: number;
  groupSize?: number;
  tx?: string;
  explorer?: string;
  [k: string]: unknown;
}

export interface CoPayResult<T = unknown> {
  ok: boolean;
  status: number;
  data: T;
  receipt?: Receipt;
  /** x402 settlement of this request, if one happened. */
  payment?: { success: boolean; transaction?: string; network?: string; payer?: string };
  /** How CoPay got the answer, in one line (useful to show in agent traces). */
  summary: string;
}

export interface CatalogEntry {
  id: string;
  title: string;
  description: string;
  method: "GET" | "POST";
  endpoint: string;
  upstreamPriceUsd: string;
  buyNowPriceUsd: string;
  defaultMaxAgeSeconds: number;
  ttlSeconds: number;
  example?: { query?: Record<string, string>; body?: unknown };
  tags?: string[];
  source: string;
}

export interface CoPayOptions {
  /** Gateway base URL. */
  url: string;
  /** EVM key: signs agent auth (spend rebate credits) and pool pledges. */
  account?: LocalAccount;
  /** x402 client with your payment schemes registered (see `@copay/sdk/payers`). */
  x402?: x402Client;
  /**
   * ECDSA key (hex) of your Hedera account, for gasless pool onboarding on Hedera: you sign a USDC
   * allowance, CoPay pays the fee. Needs `@hiero-ledger/sdk`. Usually the same key as `account`.
   */
  hederaKey?: string;
  defaults?: FetchOptions;
  fetch?: typeof fetch;
}

export class CoPayError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: unknown,
  ) {
    super(message);
  }
}

export class CoPay {
  readonly url: string;
  private readonly http?: x402HTTPClient;
  private readonly f: typeof fetch;

  constructor(private readonly o: CoPayOptions) {
    this.url = o.url.replace(/\/$/, "");
    this.http = o.x402 ? new x402HTTPClient(o.x402) : undefined;
    this.f = o.fetch ?? fetch;
  }

  get agent(): string | undefined {
    return this.o.account?.address;
  }

  async describe(): Promise<Record<string, unknown>> {
    return this.getJson("/");
  }

  async catalog(filter?: string): Promise<CatalogEntry[]> {
    const { resources } = await this.getJson<{ resources: CatalogEntry[] }>("/v1/catalog");
    if (!filter) return resources;
    const f = filter.toLowerCase();
    return resources.filter((r) => `${r.id} ${r.title} ${r.description} ${(r.tags ?? []).join(" ")}`.toLowerCase().includes(f));
  }

  /** What CoPay would do for this request right now (no payment). */
  async quote(id: string, params: Record<string, string> = {}, opts: FetchOptions = {}): Promise<unknown> {
    const o = { ...this.o.defaults, ...opts };
    const path = this.path(`/v1/quote/${encodeURIComponent(id)}`, params);
    const res = await this.f(this.url + path, { headers: { ...copayHeaders(o), ...(await this.auth("GET", path)) } });
    return parse(res);
  }

  async account(address = this.agent): Promise<{ agent: string; creditsUsd: Record<string, string>; history: unknown[] }> {
    if (!address) throw new Error("no address");
    return this.getJson(`/v1/account/${address}`);
  }

  /** Withdraw rebate credits on a rail (credits are otherwise applied to future requests automatically). */
  async withdraw(rail?: string): Promise<{ paidUsd: string; tx: string; explorer: string }> {
    const path = "/v1/withdraw";
    const res = await this.f(this.url + path, {
      method: "POST",
      headers: { "content-type": "application/json", ...(await this.auth("POST", path)) },
      body: JSON.stringify({ rail }),
    });
    const body = await parse(res);
    if (!res.ok) throw new CoPayError(`withdraw failed (${res.status})`, res.status, body);
    return body as { paidUsd: string; tx: string; explorer: string };
  }

  /**
   * One-time, gasless setup for pools on a rail: approve CoPay's settlement contract and let CoPay
   * submit the approval and pay the gas (EVM: an EIP-2612 permit, and with `faucet` test tokens;
   * Hedera: a native USDC allowance with CoPay as fee payer, signed with `hederaKey`).
   */
  async onboard(rail: string, opts: { faucet?: boolean } = {}): Promise<{ ok: boolean; txs: Record<string, string>; explorer?: Record<string, string> }> {
    const a = this.o.account;
    if (!a) throw new Error("onboarding needs an account");
    const info = await this.getJson<OnboardInfo>(`/v1/onboard/${encodeURIComponent(rail)}?address=${a.address}`);
    let body: Record<string, unknown>;
    if (info.kind === "hedera-allowance") {
      if (BigInt(info.allowance) >= 100_000_000n) return { ok: true, txs: {} };
      if (!this.o.hederaKey) throw new Error("onboarding on Hedera needs the hederaKey option");
      body = { address: a.address, transaction: await signHederaAllowance(info, this.o.hederaKey) };
    } else {
      if (BigInt(info.allowance) > 10n ** 30n && !opts.faucet) return { ok: true, txs: {} };
      if (!a.signTypedData) throw new Error("onboarding needs an account that can sign typed data");
      const m = info.typedData.message;
      const signTypedData = a.signTypedData as (p: unknown) => Promise<Hex>;
      const signature = await signTypedData({
        domain: { ...info.typedData.domain, chainId: Number(info.typedData.domain.chainId) },
        types: info.typedData.types,
        primaryType: "Permit",
        message: { owner: m.owner, spender: m.spender, value: BigInt(m.value!), nonce: BigInt(m.nonce!), deadline: BigInt(m.deadline!) },
      });
      body = { address: a.address, signature, deadline: m.deadline, faucet: opts.faucet };
    }
    const res = await this.f(`${this.url}/v1/onboard/${encodeURIComponent(rail)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const out = await parse(res);
    if (!res.ok) throw new CoPayError(`onboarding failed (${res.status})`, res.status, out);
    return out as { ok: boolean; txs: Record<string, string> };
  }

  /** Get a resource: served from a shared purchase, pooled, or bought — whichever your bounds allow. */
  async fetch<T = unknown>(id: string, params: Record<string, string> = {}, opts: FetchOptions = {}): Promise<CoPayResult<T>> {
    const o = { ...this.o.defaults, ...opts };
    const path = this.path(`/v1/r/${encodeURIComponent(id)}`, params);
    const method = o.body === undefined ? "GET" : "POST";
    const send = async (extra: Record<string, string>, oo: FetchOptions = o) =>
      this.f(this.url + path, {
        method,
        headers: { ...copayHeaders(oo), ...(await this.auth(method, path)), ...(method === "POST" ? { "content-type": "application/json" } : {}), ...extra },
        body: method === "POST" ? JSON.stringify(o.body) : undefined,
      });

    let res = await send({});
    if (res.status !== 402) return this.finish<T>(res);
    let pr = await this.paymentRequired(res);
    const cap = o.maxPriceUsd === undefined ? undefined : toMicros(o.maxPriceUsd);

    const pledgeReq = pr.accepts.find((a) => a.scheme === "copay-pledge");
    if (pledgeReq && (o.maxWaitSeconds ?? 0) > 0 && this.o.account) {
      const exactMax = maxAmount(pr.accepts.filter((a) => a.scheme === "exact"));
      const header = await this.pledge(pledgeReq, cap ?? exactMax ?? BigInt(pledgeReq.amount), o.maxWaitSeconds!);
      const pooled = await send({ "CoPay-Pledge": header });
      if (pooled.status === 402) {
        // The data was bought while we waited: pay the HIT price via x402 (the pledge wasn't charged).
        res = pooled;
        pr = await this.paymentRequired(res);
      } else if (pooled.status !== 408 || o.fallbackToBuyNow === false) {
        return this.finish<T>(pooled);
      } else {
        // Pool didn't form: nobody was charged. Buy now if the price is still within bounds.
        const now = { ...o, maxWaitSeconds: 0 };
        res = await send({}, now);
        if (res.status !== 402) return this.finish<T>(res);
        pr = await this.paymentRequired(res);
      }
    }

    if (!this.http) throw new CoPayError("payment required but no x402 client configured", 402, pr);
    const affordable = pr.accepts.filter((a) => a.scheme !== "copay-pledge" && (cap === undefined || BigInt(a.amount) <= cap));
    if (!affordable.length) {
      return { ok: false, status: 402, data: pr as T, summary: `no offer within max price $${o.maxPriceUsd}` };
    }
    const payload = await this.http.createPaymentPayload({ ...pr, accepts: affordable });
    return this.finish<T>(await send(this.http.encodePaymentSignatureHeader(payload)));
  }

  // ── internals ─────────────────────────────────────────────────────────────

  private async pledge(req: PaymentRequirements, maxAmountMicros: bigint, waitSeconds: number): Promise<string> {
    const account = this.o.account!;
    if (!account.signTypedData) throw new Error("account cannot sign typed data");
    const x = req.extra as { domain: Record<string, unknown>; types: Record<string, Array<{ name: string; type: string }>>; message: { key: Hex } };
    const message = {
      payer: account.address,
      key: x.message.key,
      maxAmount: maxAmountMicros,
      deadline: BigInt(Math.floor(Date.now() / 1000) + waitSeconds + 120),
      nonce: randomUint256(),
    };
    const signTypedData = account.signTypedData as (p: unknown) => Promise<Hex>;
    const signature = await signTypedData({
      domain: { ...x.domain, chainId: Number(x.domain.chainId) },
      types: x.types,
      primaryType: "Authorization",
      message,
    });
    const authorization = { ...message, maxAmount: message.maxAmount.toString(), deadline: message.deadline.toString(), nonce: message.nonce.toString(), signature };
    return b64(JSON.stringify({ rail: req.network, authorization }));
  }

  private async paymentRequired(res: Response): Promise<PaymentRequired> {
    const body = await res.json().catch(() => undefined);
    const header = res.headers.get("payment-required");
    if (this.http) return this.http.getPaymentRequiredResponse((h) => res.headers.get(h), body);
    if (header) return JSON.parse(fromB64(header)) as PaymentRequired;
    return body as PaymentRequired;
  }

  private async finish<T>(res: Response): Promise<CoPayResult<T>> {
    const data = (await parse(res)) as T;
    const rh = res.headers.get("copay-receipt");
    const receipt = rh ? (JSON.parse(rh) as Receipt) : undefined;
    let payment: CoPayResult["payment"];
    if (res.headers.get("payment-response") && this.http) {
      try {
        payment = this.http.getPaymentSettleResponse((h) => res.headers.get(h)) as CoPayResult["payment"];
      } catch {
        /* ignore */
      }
    }
    return { ok: res.ok, status: res.status, data, receipt, payment, summary: summarize(res.status, receipt, data) };
  }

  private async auth(method: string, path: string): Promise<Record<string, string>> {
    const a = this.o.account;
    if (!a?.signMessage) return {};
    const ts = String(Math.floor(Date.now() / 1000));
    const u = new URL(this.url + path);
    const signature = await a.signMessage({ message: `copay:v1:${ts}:${method.toUpperCase()}:${u.pathname + u.search}` });
    return { "CoPay-Agent": a.address, "CoPay-Timestamp": ts, "CoPay-Signature": signature };
  }

  private path(p: string, params: Record<string, string>): string {
    const qs = new URLSearchParams(params).toString();
    return qs ? `${p}?${qs}` : p;
  }

  private async getJson<T>(path: string): Promise<T> {
    const res = await this.f(this.url + path);
    const body = await parse(res);
    if (!res.ok) throw new CoPayError(`${path} → ${res.status}`, res.status, body);
    return body as T;
  }
}

type OnboardInfo =
  | { kind?: undefined; allowance: string; typedData: { domain: Record<string, unknown>; types: Record<string, unknown>; message: Record<string, string> } }
  | HederaAllowanceInfo;

interface HederaAllowanceInfo {
  kind: "hedera-allowance";
  account: string;
  token: string;
  spender: string;
  amount: string;
  feePayer: string;
  nodeAccountIds: string[];
  maxTransactionFeeHbar: number;
  allowance: string;
}

/** Sign the USDC allowance CoPay asked for; CoPay is the fee payer and submits it. */
async function signHederaAllowance(i: HederaAllowanceInfo, keyHex: string): Promise<string> {
  const h = await import("@hiero-ledger/sdk");
  const tx = new h.AccountAllowanceApproveTransaction()
    .approveTokenAllowance(i.token, i.account, i.spender, BigInt(i.amount))
    .setTransactionId(h.TransactionId.generate(i.feePayer))
    .setNodeAccountIds(i.nodeAccountIds.map((n) => h.AccountId.fromString(n)))
    .setMaxTransactionFee(new h.Hbar(i.maxTransactionFeeHbar))
    .freeze();
  await tx.sign(h.PrivateKey.fromStringECDSA(keyHex.replace(/^0x/, "")));
  return Buffer.from(tx.toBytes()).toString("base64");
}

function copayHeaders(o: FetchOptions): Record<string, string> {
  const h: Record<string, string> = {};
  if (o.maxAgeSeconds !== undefined) h["CoPay-Max-Age"] = String(o.maxAgeSeconds);
  if (o.maxWaitSeconds !== undefined) h["CoPay-Max-Wait"] = String(o.maxWaitSeconds);
  if (o.maxPriceUsd !== undefined) h["CoPay-Max-Price"] = String(o.maxPriceUsd);
  if (o.rail) h["CoPay-Rail"] = o.rail;
  return h;
}

function summarize(status: number, r: Receipt | undefined, data: unknown): string {
  if (!r) {
    const e = (data as { error?: string })?.error;
    return status === 408 ? "pool did not form in time; not charged" : `status ${status}${e ? `: ${e}` : ""}`;
  }
  const credit = r.creditUsedUsd && r.creditUsedUsd !== "0" ? ` ($${r.creditUsedUsd} of it from credits)` : "";
  const paid = `${r.paidUsd ? `$${r.paidUsd}` : "$0"}${credit}`;
  switch (r.decision) {
    case "OWNED":
      return `already yours (${r.ageSeconds}s old); no charge`;
    case "HIT":
      return `shared a ${r.ageSeconds}s-old purchase as consumer #${r.position}; paid ${paid}`;
    case "JOIN":
      return `pooled with ${(r.groupSize ?? 1) - 1} other agent(s); paid ${paid}`;
    case "BUY_NOW":
      return `bought fresh; paid ${paid}, rebates arrive as other agents reuse it`;
  }
}

async function parse(res: Response): Promise<unknown> {
  const ct = res.headers.get("content-type") ?? "";
  const text = await res.text();
  if (ct.includes("json")) {
    try {
      return JSON.parse(text);
    } catch {
      /* fall through */
    }
  }
  return text;
}

function maxAmount(reqs: PaymentRequirements[]): bigint | undefined {
  return reqs.reduce<bigint | undefined>((m, r) => (m === undefined || BigInt(r.amount) > m ? BigInt(r.amount) : m), undefined);
}

/** "0.05" → 50_000 micros (6 decimals). */
export function toMicros(usd: string | number): bigint {
  const s = typeof usd === "number" ? usd.toFixed(6) : usd.trim().replace(/^\$/, "");
  const m = /^(\d*)(?:\.(\d{0,6})\d*)?$/.exec(s);
  if (!m) throw new Error(`bad USD amount ${usd}`);
  return BigInt(m[1] || "0") * 1_000_000n + BigInt((m[2] ?? "").padEnd(6, "0") || "0");
}

function randomUint256(): bigint {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return BigInt(`0x${[...b].map((x) => x.toString(16).padStart(2, "0")).join("")}`);
}

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");
const fromB64 = (s: string) => Buffer.from(s, "base64").toString("utf8");
