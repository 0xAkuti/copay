// Reuse only CoPay’s pure pricing functions; no gateway or wallet code runs here.
import { formatUsd } from "../../../../packages/core/src/units.ts";
export { DEFAULT_POLICY, floorFor, quoteGroup, quoteJoin, rebateHorizon } from "../../../../packages/core/src/pricing.ts";
export const money = (micros: bigint) => `$${formatUsd(micros)}`;
export const EXAMPLE_COST = 10_000n;
