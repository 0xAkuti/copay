/** Token amounts in 6-decimal base units (USDC on Hedera, TestUSD on Tachi). 1 USD = 1_000_000n. */
export type Micros = bigint;

export const USD_DECIMALS = 6;
const ONE = 10n ** BigInt(USD_DECIMALS);

/** Parse a decimal USD amount ("0.05", 0.05) into micros. Rejects more than 6 decimals. */
export function usd(value: string | number): Micros {
  const s = typeof value === "number" ? value.toFixed(USD_DECIMALS) : value.trim();
  const m = /^(\d+)(?:\.(\d*))?$/.exec(s);
  if (!m) throw new Error(`invalid USD amount: ${value}`);
  const fracDigits = m[2] ?? "";
  if (/[1-9]/.test(fracDigits.slice(USD_DECIMALS))) throw new Error(`more than ${USD_DECIMALS} decimals: ${value}`);
  const whole = BigInt(m[1]!);
  const frac = BigInt(fracDigits.slice(0, USD_DECIMALS).padEnd(USD_DECIMALS, "0"));
  return whole * ONE + frac;
}

export function formatUsd(m: Micros): string {
  const neg = m < 0n;
  const a = neg ? -m : m;
  const frac = (a % ONE).toString().padStart(USD_DECIMALS, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${a / ONE}${frac ? "." + frac : ""}`;
}

export function ceilDiv(a: bigint, b: bigint): bigint {
  if (b <= 0n) throw new Error("division by non-positive");
  return (a + b - 1n) / b;
}

export const max = (a: bigint, b: bigint): bigint => (a > b ? a : b);
export const min = (a: bigint, b: bigint): bigint => (a < b ? a : b);
