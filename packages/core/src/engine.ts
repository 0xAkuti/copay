import { keccak256, toBytes, type Hex } from "viem";
import { Ledger } from "./ledger.ts";
import { Pool, type GroupSolution, type Pledge } from "./pool.ts";
import { DEFAULT_POLICY, quoteGroup, quoteJoin, type PricingPolicy, type Quote, type SettleGas } from "./pricing.ts";
import { Purchase, type JoinResult, type PurchaseSnapshot, type RailId } from "./purchase.ts";
import type { LedgerRecord } from "./ledger.ts";
import { min, type Micros } from "./units.ts";

/** What an agent asks for. */
export interface Intent {
  agent: string;
  rail: RailId;
  key: Hex;
  /** Upstream cost of one purchase of `key` (from the catalog / upstream 402 quote). */
  cost: Micros;
  /** Accept a response fetched at most this long ago. */
  maxAgeMs: number;
  /** Willing to wait this long for others to share the purchase (0 = buy now). */
  maxWaitMs: number;
  /** Most the agent pays in total. */
  maxPrice?: Micros;
}

/** What CoPay does with an intent. `credit` is applied first; `due` is what must be paid now. */
export type Decision =
  | { kind: "OWNED"; purchase: Purchase }
  | { kind: "HIT"; purchase: Purchase; quote: Quote; credit: Micros; due: Micros }
  | { kind: "BUY_NOW"; quote: Quote; credit: Micros; due: Micros }
  | { kind: "JOIN"; pool: Pool; quote: Quote; deadline: number }
  | { kind: "REJECT"; reason: "PRICE_ABOVE_MAX"; quote: Quote };

/** How long an expired purchase stays in memory (requests decided before expiry still commit). */
export const PRUNE_GRACE_MS = 10 * 60_000;

export interface EngineOptions {
  policy?: PricingPolicy;
  now?: () => number;
  /** Default reuse window for a purchase when the provider doesn't say. */
  defaultTtlMs?: number;
  /** Fire a pool this long before its earliest member deadline (time to fetch + settle). */
  fireLeadMs?: number;
  maxGroup?: number;
  /** Gas a pool settlement costs CoPay on a rail (priced into pool quotes); undefined = free. */
  settleGas?: (rail: RailId) => SettleGas | undefined;
}

export interface Paid {
  /** Cash collected on-chain (or via x402). */
  cash: Micros;
  /** Credits spent. */
  credit: Micros;
  tx?: string;
}

/**
 * Core of CoPay: decides HIT / JOIN / BUY-NOW, tracks purchases and pools, and books every
 * payment, rebate and cost. Pure and synchronous; I/O (upstream fetch, settlement) is the caller's.
 */
export class CoPayEngine {
  readonly policy: PricingPolicy;
  readonly ledger: Ledger;
  readonly now: () => number;
  readonly defaultTtlMs: number;
  readonly fireLeadMs: number;
  readonly maxGroup: number;
  readonly settleGas: (rail: RailId) => SettleGas | undefined;

  readonly purchases = new Map<Hex, Purchase>();
  private readonly byKey = new Map<string, Purchase[]>();
  readonly pools = new Map<string, Pool>();
  private seq = 0;
  private readonly purchaseListeners: Array<(p: Purchase) => void> = [];

  constructor(opts: EngineOptions = {}) {
    this.policy = opts.policy ?? DEFAULT_POLICY;
    this.now = opts.now ?? Date.now;
    this.ledger = new Ledger(this.now);
    this.defaultTtlMs = opts.defaultTtlMs ?? 10 * 60_000;
    this.fireLeadMs = opts.fireLeadMs ?? 3_000;
    this.maxGroup = opts.maxGroup ?? 32;
    this.settleGas = opts.settleGas ?? (() => undefined);
  }

  // ── Decisions ─────────────────────────────────────────────────────────────

  decide(i: Intent): Decision {
    const now = this.now();
    const owned = this.freshestFor(i.rail, i.key, i.maxAgeMs, now, i.agent);
    if (owned) return { kind: "OWNED", purchase: owned };
    const fresh = this.freshestFor(i.rail, i.key, i.maxAgeMs, now);

    if (fresh) {
      const quote = fresh.quoteNext();
      if (i.maxPrice === undefined || quote.total <= i.maxPrice) {
        return { kind: "HIT", purchase: fresh, quote, ...this.split(i, quote.total) };
      }
    }

    const buyNow = quoteJoin(this.policy, i.cost, 1);
    // Waiting only helps if some pool on this rail could beat buying now (gas can rule that out).
    const poolCanWin = quoteGroup(this.policy, i.cost, this.maxGroup, this.settleGas(i.rail)).total < buyNow.total;
    if (i.maxWaitMs <= 0 || !poolCanWin) {
      if (i.maxPrice !== undefined && buyNow.total > i.maxPrice) {
        return { kind: "REJECT", reason: "PRICE_ABOVE_MAX", quote: buyNow };
      }
      return { kind: "BUY_NOW", quote: buyNow, ...this.split(i, buyNow.total) };
    }

    const pool = this.poolFor(i.rail, i.key, i.cost);
    const quote = pool.quoteWith(i.maxPrice ?? buyNow.total, i.agent);
    return { kind: "JOIN", pool, quote, deadline: now + i.maxWaitMs };
  }

  private split(i: Intent, total: Micros): { credit: Micros; due: Micros } {
    const credit = min(this.ledger.creditOf(i.agent, i.rail), total);
    return { credit, due: total - credit };
  }

  // ── Commits (after payment is secured) ────────────────────────────────────

  /** Record a BUY-NOW: upstream was bought for `cost`, the buyer paid. */
  commitBuyNow(
    args: { agent: string; rail: RailId; key: Hex; cost: Micros; ttlMs?: number; fetchedAt?: number; upstreamTx?: string; upstreamTxNetwork?: string },
    paid: Paid,
  ): Purchase {
    const p = this.createPurchase(args.rail, args.key, args.cost, args.ttlMs, args.fetchedAt, args.upstreamTx, args.upstreamTxNetwork);
    this.applyJoin(p, args.agent, paid);
    this.changed(p);
    return p;
  }

  /** Record a HIT on an existing purchase. Returns rebates paid to earlier consumers. */
  commitHit(agent: string, purchaseId: Hex, paid: Paid): JoinResult {
    const p = this.purchases.get(purchaseId);
    if (!p) throw new Error(`unknown purchase ${purchaseId}`);
    const r = this.applyJoin(p, agent, paid);
    this.changed(p);
    return r;
  }

  /** Add or replace an agent's pledge in the pool for its key. */
  pledge(p: Omit<Pledge, "id" | "createdAt"> & { id?: string }, cost: Micros): Pledge {
    const full: Pledge = { ...p, id: p.id ?? `pl_${++this.seq}`, createdAt: this.now() };
    this.poolFor(p.rail, p.key, cost).add(full);
    return full;
  }

  /** Advance time: lapse expired pledges (never charged) and report pools ready to fire. */
  tick(): { ready: Array<{ pool: Pool; solution: GroupSolution }>; expired: Pledge[] } {
    const now = this.now();
    const ready: Array<{ pool: Pool; solution: GroupSolution }> = [];
    const expired: Pledge[] = [];
    for (const [k, pool] of this.pools) {
      expired.push(...pool.expire(now));
      const d = pool.shouldFire(now, this.fireLeadMs);
      if (d.fire && d.solution) ready.push({ pool, solution: d.solution });
      if (pool.size === 0) this.pools.delete(k);
    }
    return { ready, expired };
  }

  /** Record a fired pool: upstream bought once, every member charged the group price. */
  commitGroup(
    args: { pool: Pool; members: Pledge[]; cost?: Micros; ttlMs?: number; fetchedAt?: number; upstreamTx?: string; upstreamTxNetwork?: string; settleTx?: string; gas?: SettleGas },
  ): Purchase {
    const { pool, members } = args;
    const p = this.createPurchase(pool.rail, pool.key, args.cost ?? pool.cost, args.ttlMs, args.fetchedAt, args.upstreamTx, args.upstreamTxNetwork);
    const quote = p.joinGroup(members.map((m) => m.agent), this.now(), args.gas ?? pool.gas());
    for (const m of members) {
      pool.remove(m.id);
      this.ledger.record({ type: "payment", rail: p.rail, agent: m.agent, amount: quote.total, ref: p.id, tx: args.settleTx });
    }
    if (pool.size === 0) this.pools.delete(poolKey(pool.rail, pool.key));
    this.changed(p);
    return p;
  }

  /** Record cash spent by CoPay itself (inference, gas, HCS, ...). */
  recordCost(rail: RailId, category: "upstream" | "inference" | "gas" | "hcs" | "other", amount: Micros, ref: string, tx?: string): void {
    this.ledger.record({ type: "cost", rail, category, amount, ref, tx });
  }

  // ── Queries ───────────────────────────────────────────────────────────────

  /** Freshest purchase within `maxAgeMs`; with `owner`, only purchases that agent already consumed. */
  freshestFor(rail: RailId, key: Hex, maxAgeMs: number, now = this.now(), owner?: string): Purchase | undefined {
    const list = this.byKey.get(poolKey(rail, key));
    if (!list) return undefined;
    let best: Purchase | undefined;
    for (const p of list) {
      if (owner !== undefined && !p.hasConsumer(owner)) continue;
      if (p.isFreshFor(now, maxAgeMs) && (!best || p.fetchedAt > best.fetchedAt)) best = p;
    }
    return best;
  }

  poolFor(rail: RailId, key: Hex, cost: Micros): Pool {
    const k = poolKey(rail, key);
    let pool = this.pools.get(k);
    if (!pool) this.pools.set(k, (pool = new Pool(rail, key, cost, this.policy, this.maxGroup, () => this.settleGas(rail))));
    return pool;
  }

  /**
   * Forget purchases past their TTL (their consumers keep their rebates; the ledger keeps the money).
   * Expired purchases stop matching at once and leave memory after `graceMs`, so a request decided
   * just before expiry can still commit and be served.
   */
  prune(graceMs = PRUNE_GRACE_MS): number {
    const now = this.now();
    let n = 0;
    for (const [k, list] of this.byKey) {
      const keep = list.filter((p) => !p.isExpired(now));
      n += list.length - keep.length;
      if (keep.length) this.byKey.set(k, keep);
      else this.byKey.delete(k);
    }
    for (const [id, p] of this.purchases) if (p.ageMs(now) > p.ttlMs + graceMs) this.purchases.delete(id);
    return n;
  }

  // ── Persistence ───────────────────────────────────────────────────────────

  /** Called after every purchase is created or gains consumers (persist it). */
  onPurchase(fn: (p: Purchase) => void): void {
    this.purchaseListeners.push(fn);
  }

  /** Rebuild state from persisted ledger records and purchase snapshots (expired purchases skipped). */
  restore(state: { ledger: readonly LedgerRecord[]; purchases: readonly PurchaseSnapshot[] }): { purchases: number; ledger: number } {
    this.ledger.restore(state.ledger);
    const now = this.now();
    let n = 0;
    for (const s of state.purchases) {
      const p = Purchase.restore(s);
      if (p.isExpired(now)) continue;
      this.purchases.set(p.id, p);
      const k = poolKey(p.rail, p.key);
      this.byKey.set(k, [...(this.byKey.get(k) ?? []), p]);
      n++;
    }
    this.seq = Math.max(this.seq, state.purchases.length);
    return { purchases: n, ledger: state.ledger.length };
  }

  private changed(p: Purchase): void {
    for (const l of this.purchaseListeners) l(p);
  }

  // ── Internals ─────────────────────────────────────────────────────────────

  private createPurchase(rail: RailId, key: Hex, cost: Micros, ttlMs?: number, fetchedAt?: number, upstreamTx?: string, upstreamTxNetwork?: string): Purchase {
    const at = fetchedAt ?? this.now();
    const id = keccak256(toBytes(`${rail}|${key}|${at}|${++this.seq}`));
    const p = new Purchase(id, rail, key, cost, at, ttlMs ?? this.defaultTtlMs, this.policy);
    this.purchases.set(id, p);
    const k = poolKey(rail, key);
    this.byKey.set(k, [...(this.byKey.get(k) ?? []), p]);
    this.ledger.record({ type: "cost", rail, category: "upstream", amount: cost, ref: id, tx: upstreamTx, txNetwork: upstreamTxNetwork });
    return p;
  }

  private applyJoin(p: Purchase, agent: string, paid: Paid): JoinResult {
    const res = p.join(agent, this.now());
    const total = paid.cash + paid.credit;
    if (total < res.quote.total) throw new Error(`underpaid: ${total} < ${res.quote.total}`);
    if (paid.credit > 0n) this.ledger.record({ type: "credit_spend", rail: p.rail, agent, amount: paid.credit, ref: p.id });
    if (paid.cash > 0n) this.ledger.record({ type: "payment", rail: p.rail, agent, amount: paid.cash, ref: p.id, tx: paid.tx });
    // Prices only fall as more agents join, so a stale quote overpays; credit the difference.
    if (total > res.quote.total) {
      this.ledger.record({ type: "adjustment", rail: p.rail, agent, amount: total - res.quote.total, ref: p.id, note: "quote above final price" });
    }
    for (const r of res.rebates) this.ledger.record({ type: "rebate", rail: p.rail, agent: r.agent, amount: r.amount, ref: p.id });
    return res;
  }
}

const poolKey = (rail: RailId, key: Hex) => `${rail}|${key}`;
