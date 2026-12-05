import { ceilDiv, max, type Micros } from "./units.ts";

/**
 * Pricing policy.
 *
 * Equal-split rule: when the k-th consumer joins a purchase of upstream cost C, it contributes
 * ceil(C/k) toward the cost, and every earlier consumer is rebated down to ceil(C/k). So at any
 * time every consumer of a purchase has paid the same share (CoPay keeps rounding dust < k micros).
 *
 * Price floor: once ceil(C/k) would drop below `priceFloor`, newcomers pay the floor and nobody is
 * rebated any more. Popular responses become margin, which is the main profit lever.
 *
 * Fee: on top of the cost share, max(feeBps × share, feeMin).
 */
export interface PricingPolicy {
  /** Fee in basis points of the cost share (1500 = 15%). */
  feeBps: number;
  /** Minimum fee per consumer. */
  feeMin: Micros;
  /** Lowest cost share a consumer pays; below it, rebates stop. */
  priceFloor: Micros;
}

export const DEFAULT_POLICY: PricingPolicy = {
  feeBps: 1500,
  feeMin: 1_000n, // $0.001
  priceFloor: 2_000n, // $0.002
};

export interface Quote {
  /** 1-based position of the newcomer among the purchase's consumers (or group size). */
  position: number;
  /** Contribution toward the upstream cost. */
  costPart: Micros;
  fee: Micros;
  /** What the newcomer pays: costPart + fee. */
  total: Micros;
  /** Whether this join rebates earlier consumers (false past the price-floor horizon). */
  rebating: boolean;
}

export function feeFor(policy: PricingPolicy, costPart: Micros): Micros {
  return max((costPart * BigInt(policy.feeBps)) / 10_000n, policy.feeMin);
}

/** Equal share of `cost` among `k` consumers, rounded up. */
export function share(cost: Micros, k: number): Micros {
  return ceilDiv(cost, BigInt(k));
}

/** Quote for the k-th consumer of an existing purchase (k = 1 is the buyer who triggers it). */
export function quoteJoin(policy: PricingPolicy, cost: Micros, k: number): Quote {
  if (!Number.isInteger(k) || k < 1) throw new Error(`invalid position ${k}`);
  const s = share(cost, k);
  const rebating = k === 1 || s >= policy.priceFloor;
  const costPart = k === 1 ? cost : rebating ? s : policy.priceFloor;
  const fee = feeFor(policy, costPart);
  return { position: k, costPart, fee, total: costPart + fee, rebating: rebating && k > 1 };
}

/** Per-member quote when `n` agents buy together (a pool firing). */
export function quoteGroup(policy: PricingPolicy, cost: Micros, n: number): Quote {
  if (!Number.isInteger(n) || n < 1) throw new Error(`invalid group size ${n}`);
  const costPart = n === 1 ? cost : max(share(cost, n), policy.priceFloor);
  const fee = feeFor(policy, costPart);
  return { position: n, costPart, fee, total: costPart + fee, rebating: false };
}

/** Largest k for which joining still rebates earlier consumers (the rebate horizon). */
export function rebateHorizon(policy: PricingPolicy, cost: Micros): number {
  // ceil(C/k) >= 1 for every k when C >= 1, so a floor of <= 1 micro never stops rebates.
  if (policy.priceFloor <= 1n) return Number.POSITIVE_INFINITY;
  // largest k with ceil(C/k) >= f  <=>  C/k > f - 1  <=>  k < C/(f-1)  <=>  k <= ceil(C/(f-1)) - 1
  const k = ceilDiv(cost, policy.priceFloor - 1n) - 1n;
  return Math.max(1, Number(k));
}
