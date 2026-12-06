import type { RailId } from "./purchase.ts";
import type { Micros } from "./units.ts";

/** Every money movement CoPay makes or owes. Mirrored to HCS for an auditable P&L. */
export type LedgerEntry =
  | { type: "payment"; rail: RailId; agent: string; amount: Micros; ref: string; tx?: string }
  | { type: "credit_spend"; rail: RailId; agent: string; amount: Micros; ref: string }
  | { type: "rebate"; rail: RailId; agent: string; amount: Micros; ref: string }
  | { type: "adjustment"; rail: RailId; agent: string; amount: Micros; ref: string; note: string }
  | { type: "payout"; rail: RailId; agent: string; amount: Micros; ref: string; tx?: string }
  | { type: "cost"; rail: RailId; category: CostCategory; amount: Micros; ref: string; tx?: string; txNetwork?: string; note?: string };

export type CostCategory = "upstream" | "inference" | "gas" | "hcs" | "other";

export type LedgerRecord = LedgerEntry & { seq: number; ts: number };

export interface RailBooks {
  /** Cash received from agents (on-chain payments). */
  cashIn: Micros;
  /** Cash spent: upstream purchases, inference, gas, HCS, ... */
  costs: Micros;
  costsByCategory: Record<CostCategory, Micros>;
  /** Credits paid out to agents in cash. */
  payouts: Micros;
  /** Outstanding credits CoPay owes agents (rebates not yet spent or withdrawn). */
  liabilities: Micros;
  /** cashIn − costs − payouts − liabilities. */
  profit: Micros;
}

/** Append-only ledger with per-(agent, rail) credit balances. */
export class Ledger {
  private readonly records: LedgerRecord[] = [];
  private readonly credits = new Map<string, Micros>();
  private readonly listeners: Array<(r: LedgerRecord) => void> = [];

  constructor(private readonly now: () => number = Date.now) {}

  onRecord(fn: (r: LedgerRecord) => void): void {
    this.listeners.push(fn);
  }

  record(entry: LedgerEntry): LedgerRecord {
    if (entry.amount < 0n) throw new Error("negative ledger amount");
    this.apply(entry);
    const rec = { ...entry, seq: this.records.length + 1, ts: this.now() } as LedgerRecord;
    this.records.push(rec);
    for (const l of this.listeners) l(rec);
    return rec;
  }

  /**
   * Rebuild from persisted records (in seq order) without notifying listeners. Must be called on an
   * empty ledger; credit balances are recomputed by replay, so they can't drift from the log.
   */
  restore(records: readonly LedgerRecord[]): void {
    if (this.records.length) throw new Error("restore into a non-empty ledger");
    for (const r of records) {
      if (r.seq !== this.records.length + 1) throw new Error(`ledger gap at seq ${r.seq}`);
      this.apply(r);
      this.records.push(r);
    }
  }

  creditOf(agent: string, rail: RailId): Micros {
    return this.credits.get(creditKey(rail, agent)) ?? 0n;
  }

  private apply(entry: LedgerEntry): void {
    const k = creditKey(entry.rail, "agent" in entry ? entry.agent : "");
    switch (entry.type) {
      case "rebate":
      case "adjustment":
        this.credits.set(k, (this.credits.get(k) ?? 0n) + entry.amount);
        break;
      case "credit_spend":
      case "payout": {
        const bal = this.credits.get(k) ?? 0n;
        if (bal < entry.amount) throw new Error(`insufficient credit: ${bal} < ${entry.amount}`);
        this.credits.set(k, bal - entry.amount);
        break;
      }
    }
  }

  /** Everything CoPay spent itself (upstream, gas, ...) since `since` (ms), across rails. */
  costsSince(since: number): Micros {
    let sum = 0n;
    for (let i = this.records.length - 1; i >= 0; i--) {
      const r = this.records[i]!;
      if (r.ts < since) break;
      if (r.type === "cost") sum += r.amount;
    }
    return sum;
  }

  entries(): readonly LedgerRecord[] {
    return this.records;
  }

  books(rail: RailId): RailBooks {
    const b: RailBooks = {
      cashIn: 0n,
      costs: 0n,
      costsByCategory: { upstream: 0n, inference: 0n, gas: 0n, hcs: 0n, other: 0n },
      payouts: 0n,
      liabilities: 0n,
      profit: 0n,
    };
    for (const r of this.records) {
      if (r.rail !== rail) continue;
      if (r.type === "payment") b.cashIn += r.amount;
      else if (r.type === "payout") b.payouts += r.amount;
      else if (r.type === "cost") {
        b.costs += r.amount;
        b.costsByCategory[r.category] += r.amount;
      }
    }
    for (const [k, v] of this.credits) if (k.startsWith(rail + "|")) b.liabilities += v;
    b.profit = b.cashIn - b.costs - b.payouts - b.liabilities;
    return b;
  }
}

const creditKey = (rail: RailId, agent: string) => `${rail}|${agent.toLowerCase()}`;
