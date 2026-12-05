import type { Hex } from "viem";
import { quoteGroup, type PricingPolicy, type Quote, type SettleGas } from "./pricing.ts";
import type { RailId } from "./purchase.ts";
import type { Micros } from "./units.ts";

/** An agent's commitment to buy `key` with others, paying at most `maxPrice`, until `deadline`. */
export interface Pledge {
  id: string;
  agent: string;
  rail: RailId;
  key: Hex;
  /** Most the agent pays in total (cost share + fee). */
  maxPrice: Micros;
  /** Unix ms; after this the pledge lapses and nothing is charged. */
  deadline: number;
  createdAt: number;
  /** Opaque payment authorization (e.g. signed EIP-712 charge), consumed when the pool fires. */
  auth?: unknown;
}

export interface GroupSolution {
  members: Pledge[];
  quote: Quote;
}

/**
 * Largest feasible group: sort pledges by maxPrice (desc) and take the largest n whose n-th
 * pledge still covers the per-member group price. Larger groups only lower the price, so the
 * largest feasible n is also the cheapest for everyone in it. One pledge per agent.
 */
export function solveGroup(pledges: Pledge[], cost: Micros, policy: PricingPolicy, maxGroup = 64, gas?: SettleGas): GroupSolution | null {
  const byAgent = new Map<string, Pledge>();
  for (const p of pledges) {
    const prev = byAgent.get(p.agent);
    if (!prev || p.maxPrice > prev.maxPrice) byAgent.set(p.agent, p);
  }
  const sorted = [...byAgent.values()].sort((a, b) =>
    a.maxPrice === b.maxPrice ? a.createdAt - b.createdAt : a.maxPrice > b.maxPrice ? -1 : 1,
  );
  for (let n = Math.min(sorted.length, maxGroup); n >= 1; n--) {
    const quote = quoteGroup(policy, cost, n, gas);
    if (sorted[n - 1]!.maxPrice >= quote.total) return { members: sorted.slice(0, n), quote };
  }
  return null;
}

export interface FireDecision {
  fire: boolean;
  solution: GroupSolution | null;
  reason: "no-group" | "waiting" | "deadline" | "full";
}

/**
 * Pools wait as long as they safely can, since more members means a lower price for all. A pool
 * fires when a feasible group exists and either one of its members' deadlines is within `leadMs`,
 * or the group reached `maxGroup`.
 */
export class Pool {
  readonly pledges = new Map<string, Pledge>();

  constructor(
    readonly rail: RailId,
    readonly key: Hex,
    /** Expected upstream cost for this key. */
    readonly cost: Micros,
    readonly policy: PricingPolicy,
    readonly maxGroup = 64,
    /** Settlement gas each group pays on this rail, if any (read when solving, so it can be updated). */
    readonly gas: () => SettleGas | undefined = () => undefined,
  ) {}

  add(p: Pledge): void {
    if (p.key !== this.key || p.rail !== this.rail) throw new Error("pledge for another pool");
    for (const q of this.pledges.values()) if (q.agent === p.agent) this.pledges.delete(q.id);
    this.pledges.set(p.id, p);
  }

  remove(id: string): Pledge | undefined {
    const p = this.pledges.get(id);
    this.pledges.delete(id);
    return p;
  }

  /** Drop lapsed pledges; they are never charged. */
  expire(now: number): Pledge[] {
    const out: Pledge[] = [];
    for (const p of this.pledges.values()) if (p.deadline <= now) out.push(p);
    for (const p of out) this.pledges.delete(p.id);
    return out;
  }

  solve(): GroupSolution | null {
    return solveGroup([...this.pledges.values()], this.cost, this.policy, this.maxGroup, this.gas());
  }

  /** Price a newcomer would pay if it joined now and the pool fired with it. */
  quoteWith(maxPrice: Micros, agent: string): Quote {
    const others = [...this.pledges.values()].filter((p) => p.agent !== agent);
    const probe: Pledge = { id: "_probe", agent, rail: this.rail, key: this.key, maxPrice, deadline: 0, createdAt: 0 };
    const gas = this.gas();
    const sol = solveGroup([...others, probe], this.cost, this.policy, this.maxGroup, gas);
    return sol?.members.some((m) => m.id === "_probe") ? sol.quote : quoteGroup(this.policy, this.cost, others.length + 1, gas);
  }

  shouldFire(now: number, leadMs: number): FireDecision {
    const solution = this.solve();
    if (!solution) return { fire: false, solution, reason: "no-group" };
    if (solution.members.length >= this.maxGroup) return { fire: true, solution, reason: "full" };
    const earliest = Math.min(...solution.members.map((m) => m.deadline));
    if (earliest - now <= leadMs) return { fire: true, solution, reason: "deadline" };
    return { fire: false, solution, reason: "waiting" };
  }

  get size(): number {
    return this.pledges.size;
  }
}
