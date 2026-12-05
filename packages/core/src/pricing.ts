import { ceilDiv, max, min, type Micros } from "./units.ts";

/**
 * Pricing policy.
 *
 * Equal-split rule: when the k-th consumer joins a purchase of upstream cost C, it contributes
 * ceil(C/k) toward the cost, and every earlier consumer is rebated down to ceil(C/k). So at any
 * time every consumer of a purchase has paid the same share (CoPay keeps rounding dust < k micros).
 *
 * Price floor: once ceil(C/k) would drop below the floor, newcomers pay the floor and nobody is
 * rebated any more. Popular responses become margin, which is the main profit lever. The floor is
 * max(floorBps × C, priceFloor): relative to the upstream cost, so every resource keeps rebating
 * for about the same number of consumers (10 at 1000 bps), cheap ones included.
 *
 * Fee: on top of the cost share, max(feeBps × share, feeMin).
 *
 * Gas: where settling a pool costs CoPay real gas, each member also pays an equal share of it
 * (`SettleGas`); it is passed through, not margin, and never rebated.
 */
export interface PricingPolicy {
  /** Fee in basis points of the cost share (1500 = 15%). */
  feeBps: number;
  /** Minimum fee per consumer. */
  feeMin: Micros;
  /** Lowest cost share a consumer pays (absolute minimum of the floor); below it, rebates stop. */
  priceFloor: Micros;
  /** Floor relative to the upstream cost, in basis points (0 = the floor is just `priceFloor`). */
  floorBps?: number;
}

export const DEFAULT_POLICY: PricingPolicy = {
  feeBps: 1500,
  feeMin: 1_000n, // $0.001
  priceFloor: 500n, // $0.0005
  floorBps: 1000, // 10% of the upstream cost: rebates for up to ~10 consumers
};

/** Estimated gas cost of settling a pool of n members: base + perMember × n (micro-USD). */
export interface SettleGas {
  base: Micros;
  perMember: Micros;
}

/**
 * The cost share below which rebates stop, for an upstream of cost `cost`. Never above the cost
 * itself, so being served from a shared purchase never costs more than buying it alone.
 */
export function floorFor(policy: PricingPolicy, cost: Micros): Micros {
  return min(max((cost * BigInt(policy.floorBps ?? 0)) / 10_000n, policy.priceFloor), cost);
}

export interface Quote {
  /** 1-based position of the newcomer among the purchase's consumers (or group size). */
  position: number;
  /** Contribution toward the upstream cost. */
  costPart: Micros;
  fee: Micros;
  /** Share of the settlement gas (pools on rails where gas costs CoPay money; else 0). */
  gas: Micros;
  /** What the newcomer pays: costPart + fee + gas. */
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
  const floor = floorFor(policy, cost);
  const rebating = k === 1 || s >= floor;
  const costPart = k === 1 ? cost : rebating ? s : floor;
  const fee = feeFor(policy, costPart);
  return { position: k, costPart, fee, gas: 0n, total: costPart + fee, rebating: rebating && k > 1 };
}

/** Per-member quote when `n` agents buy together (a pool firing), including their gas share. */
export function quoteGroup(policy: PricingPolicy, cost: Micros, n: number, gas?: SettleGas): Quote {
  if (!Number.isInteger(n) || n < 1) throw new Error(`invalid group size ${n}`);
  const costPart = n === 1 ? cost : max(share(cost, n), floorFor(policy, cost));
  const fee = feeFor(policy, costPart);
  const g = gas ? gas.perMember + ceilDiv(gas.base, BigInt(n)) : 0n;
  return { position: n, costPart, fee, gas: g, total: costPart + fee + g, rebating: false };
}

/** Largest k for which joining still rebates earlier consumers (the rebate horizon). */
export function rebateHorizon(policy: PricingPolicy, cost: Micros): number {
  // ceil(C/k) >= 1 for every k when C >= 1, so a floor of <= 1 micro never stops rebates.
  const f = floorFor(policy, cost);
  if (f <= 1n) return Number.POSITIVE_INFINITY;
  // largest k with ceil(C/k) >= f  <=>  C/k > f - 1  <=>  k < C/(f-1)  <=>  k <= ceil(C/(f-1)) - 1
  const k = ceilDiv(cost, f - 1n) - 1n;
  return Math.max(1, Number(k));
}
