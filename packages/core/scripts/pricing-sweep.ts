/**
 * Pricing sweep: what agents pay and what CoPay earns per purchase, for a range of upstream costs
 * and demand, under the current and the previous pricing policy. Pure arithmetic over the real
 * pricing code (no network). Prints markdown tables for ECONOMICS.md.
 *
 *   node --import tsx packages/core/scripts/pricing-sweep.ts
 */
import { DEFAULT_POLICY, Purchase, formatUsd, quoteGroup, quoteJoin, usd, type Micros, type PricingPolicy, type SettleGas } from "../src/index.ts";

const POLICIES: Record<string, PricingPolicy> = {
  "previous (floor $0.002)": { feeBps: 1500, feeMin: 1_000n, priceFloor: 2_000n },
  "current (floor 10% of C, min $0.0005)": DEFAULT_POLICY,
};
const COSTS = ["0.001", "0.003", "0.01", "0.05", "0.25"];
const DEMAND = [1, 2, 3, 5, 10, 25];
/** Hedera pool settlement gas at testnet's rate (see apps/gateway/src/hedera.ts). */
const HEDERA_GAS: SettleGas = { base: 4_670n, perMember: 4_540n };

/** Saving vs buying alone: "−46%", or "+25%" when sharing costs more. */
const vs = (saved: number) => `${saved >= 0 ? "−" : "+"}${Math.round(Math.abs(saved) * 100)}%`;
const usdS = (m: Micros) => `$${formatUsd(m)}`;

/** k agents ask for the same response within its TTL: one buys, k-1 are served from it (HITs). */
function sequential(policy: PricingPolicy, cost: Micros, k: number) {
  const p = new Purchase("0x01", "r", "0x02", cost, 0, 1e9, policy);
  for (let i = 0; i < k; i++) p.join(`a${i}`, 0);
  const paid = p.totalNet() + p.totalFees();
  const alone = quoteJoin(policy, cost, 1).total;
  return { avg: paid / BigInt(k), saved: 1 - Number(paid) / Number(alone * BigInt(k)), margin: p.margin() };
}

for (const [name, policy] of Object.entries(POLICIES)) {
  console.log(`\n### ${name}: k agents share one purchase (buy-now + HITs, after rebates)\n`);
  console.log(`| upstream C | buy-now | ${DEMAND.map((k) => `k = ${k}`).join(" | ")} |`);
  console.log(`|---|---|${DEMAND.map(() => "---").join("|")}|`);
  for (const c of COSTS) {
    const cost = usd(c);
    const cells = DEMAND.map((k) => {
      const s = sequential(policy, cost, k);
      return k === 1 ? `margin ${usdS(s.margin)}` : `${usdS(s.avg)} (${vs(s.saved)}), margin ${usdS(s.margin)}`;
    });
    console.log(`| $${c} | ${usdS(quoteJoin(policy, cost, 1).total)} | ${cells.join(" | ")} |`);
  }
}

console.log(`\n### Pools on Hedera (current policy, with each member's share of ≈ $0.0047 + $0.0045/member settlement gas)\n`);
const N = [2, 3, 5, 10];
console.log(`| upstream C | buy-now | ${N.map((n) => `pool of ${n}`).join(" | ")} |`);
console.log(`|---|---|${N.map(() => "---").join("|")}|`);
for (const c of COSTS) {
  const cost = usd(c);
  const alone = quoteJoin(DEFAULT_POLICY, cost, 1).total;
  const cells = N.map((n) => {
    const q = quoteGroup(DEFAULT_POLICY, cost, n, HEDERA_GAS);
    const margin = (q.costPart + q.fee) * BigInt(n) - cost;
    const saved = 1 - Number(q.total) / Number(alone);
    return saved > 0 ? `${usdS(q.total)} (${vs(saved)}), margin ${usdS(margin)}` : `not offered (${usdS(q.total)})`;
  });
  console.log(`| $${c} | ${usdS(alone)} | ${cells.join(" | ")} |`);
}
