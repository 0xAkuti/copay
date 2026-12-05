import type { Hex } from "viem";
import { quoteGroup, quoteJoin, share, type PricingPolicy, type Quote, type SettleGas } from "./pricing.ts";
import type { Micros } from "./units.ts";

export type RailId = string;

export interface Consumer {
  agent: string;
  position: number;
  /** Net contribution toward the upstream cost after rebates. */
  net: Micros;
  /** Fee paid (CoPay revenue, never rebated). */
  fee: Micros;
  joinedAt: number;
}

export interface Rebate {
  agent: string;
  amount: Micros;
}

/** Plain-data form of a purchase, for persistence. Amounts as decimal strings. */
export interface PurchaseSnapshot {
  id: Hex;
  rail: RailId;
  key: Hex;
  cost: string;
  fetchedAt: number;
  ttlMs: number;
  policy: { feeBps: number; feeMin: string; priceFloor: string; floorBps?: number };
  consumers: Array<{ agent: string; position: number; net: string; fee: string; joinedAt: number }>;
}

export interface JoinResult {
  quote: Quote;
  rebates: Rebate[];
}

/**
 * One upstream purchase of a request key: its response is servable to any agent whose freshness
 * requirement (`maxAge`) it meets, until `ttlMs` (the provider's maximum reuse window).
 */
export class Purchase {
  readonly consumers: Consumer[] = [];

  constructor(
    readonly id: Hex,
    readonly rail: RailId,
    readonly key: Hex,
    readonly cost: Micros,
    readonly fetchedAt: number,
    readonly ttlMs: number,
    readonly policy: PricingPolicy,
  ) {}

  ageMs(now: number): number {
    return now - this.fetchedAt;
  }

  /** Servable to an agent accepting data up to `maxAgeMs` old. */
  isFreshFor(now: number, maxAgeMs: number): boolean {
    const age = this.ageMs(now);
    return age >= 0 && age <= maxAgeMs && age <= this.ttlMs;
  }

  isExpired(now: number): boolean {
    return this.ageMs(now) > this.ttlMs;
  }

  hasConsumer(agent: string): boolean {
    return this.consumers.some((c) => c.agent === agent);
  }

  /** Quote for the next consumer. */
  quoteNext(): Quote {
    return quoteJoin(this.policy, this.cost, this.consumers.length + 1);
  }

  /** Add one consumer (BUY-NOW buyer or a HIT) and rebate earlier consumers to the new equal share. */
  join(agent: string, now: number): JoinResult {
    if (this.hasConsumer(agent)) throw new Error(`agent ${agent} already consumed purchase ${this.id}`);
    const quote = this.quoteNext();
    const rebates: Rebate[] = [];
    if (quote.rebating) {
      const target = share(this.cost, quote.position);
      for (const c of this.consumers) {
        const delta = c.net - target;
        if (delta > 0n) {
          c.net = target;
          rebates.push({ agent: c.agent, amount: delta });
        }
      }
    }
    this.consumers.push({ agent, position: quote.position, net: quote.costPart, fee: quote.fee, joinedAt: now });
    return { quote, rebates };
  }

  /** Add the founding group of a pool in one step (purchase must be new); `gas` as the pool priced it. */
  joinGroup(agents: string[], now: number, gas?: SettleGas): Quote {
    if (this.consumers.length) throw new Error("group can only found a new purchase");
    if (new Set(agents).size !== agents.length) throw new Error("duplicate agents in group");
    const quote = quoteGroup(this.policy, this.cost, agents.length, gas);
    agents.forEach((agent, i) =>
      this.consumers.push({ agent, position: i + 1, net: quote.costPart, fee: quote.fee, joinedAt: now }),
    );
    return quote;
  }

  /** Sum of net cost contributions (>= cost; the excess is CoPay's rounding dust + floor margin). */
  totalNet(): Micros {
    return this.consumers.reduce((s, c) => s + c.net, 0n);
  }

  totalFees(): Micros {
    return this.consumers.reduce((s, c) => s + c.fee, 0n);
  }

  snapshot(): PurchaseSnapshot {
    return {
      id: this.id,
      rail: this.rail,
      key: this.key,
      cost: this.cost.toString(),
      fetchedAt: this.fetchedAt,
      ttlMs: this.ttlMs,
      policy: { feeBps: this.policy.feeBps, feeMin: this.policy.feeMin.toString(), priceFloor: this.policy.priceFloor.toString(), floorBps: this.policy.floorBps },
      consumers: this.consumers.map((c) => ({ ...c, net: c.net.toString(), fee: c.fee.toString() })),
    };
  }

  static restore(s: PurchaseSnapshot): Purchase {
    const policy: PricingPolicy = { feeBps: s.policy.feeBps, feeMin: BigInt(s.policy.feeMin), priceFloor: BigInt(s.policy.priceFloor), floorBps: s.policy.floorBps };
    const p = new Purchase(s.id, s.rail, s.key, BigInt(s.cost), s.fetchedAt, s.ttlMs, policy);
    for (const c of s.consumers) p.consumers.push({ ...c, net: BigInt(c.net), fee: BigInt(c.fee) });
    return p;
  }

  /** CoPay's gross margin on this purchase: everything collected minus the upstream cost. */
  margin(): Micros {
    return this.totalNet() + this.totalFees() - this.cost;
  }
}
