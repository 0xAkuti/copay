import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_POLICY,
  Purchase,
  canonicalize,
  floorFor,
  formatUsd,
  quoteGroup,
  quoteJoin,
  rebateHorizon,
  requestKey,
  share,
  usd,
  type PricingPolicy,
} from "../src/index.ts";

const P: PricingPolicy = { feeBps: 1500, feeMin: 1_000n, priceFloor: 2_000n };
const KEY = "0x" + "11".repeat(32);

describe("units", () => {
  it("parses and formats USD", () => {
    expect(usd("0.05")).toBe(50_000n);
    expect(usd("1")).toBe(1_000_000n);
    expect(usd(0.123456)).toBe(123_456n);
    expect(usd("0.1000000")).toBe(100_000n);
    expect(() => usd("0.0000001")).toThrow();
    expect(() => usd("-1")).toThrow();
    expect(formatUsd(50_000n)).toBe("0.05");
    expect(formatUsd(1_000_000n)).toBe("1");
    expect(formatUsd(-1_500n)).toBe("-0.0015");
  });
});

describe("request keys", () => {
  it("is order-, case- and default-port-insensitive", () => {
    const a = canonicalize({ url: "HTTPS://API.Example.com:443/v1/price/?b=2&a=1" });
    const b = canonicalize({ method: "get", url: "https://api.example.com/v1/price", query: { a: 1, b: "2" } });
    expect(a).toBe(b);
    expect(a).toBe("GET https://api.example.com/v1/price?a=1&b=2");
  });

  it("applies ignore, bucket and case rules", () => {
    const rules = { ignoreParams: ["nocache"], bucketParams: { ts: 60 }, caseInsensitiveParams: ["symbol"] };
    const k1 = requestKey({ url: "https://x.io/p?symbol=BTC&ts=125&nocache=1" }, rules);
    const k2 = requestKey({ url: "https://x.io/p?ts=170&symbol=btc" }, rules);
    expect(k1.key).toBe(k2.key);
    expect(k1.canonical).toBe("GET https://x.io/p?symbol=btc&ts=120");
    expect(requestKey({ url: "https://x.io/p?ts=181&symbol=btc" }, rules).key).not.toBe(k1.key);
  });

  it("hashes JSON bodies with sorted keys", () => {
    const a = requestKey({ method: "POST", url: "https://x.io/q", body: { b: [1, { y: 2, x: 1 }], a: "z" } });
    const b = requestKey({ method: "POST", url: "https://x.io/q", body: { a: "z", b: [1, { x: 1, y: 2 }] } });
    expect(a.key).toBe(b.key);
  });
});

describe("pricing", () => {
  it("first buyer pays full cost + fee", () => {
    const q = quoteJoin(P, 50_000n, 1);
    expect(q).toMatchObject({ costPart: 50_000n, fee: 7_500n, total: 57_500n, rebating: false });
  });

  it("matches the worked example in the plan", () => {
    const p = new Purchase(KEY as `0x${string}`, "hedera", KEY as `0x${string}`, usd("0.05"), 0, 600_000, P);
    expect(p.join("A", 0).quote.total).toBe(57_500n);
    const b = p.join("B", 20_000);
    expect(b.quote.total).toBe(25_000n + 3_750n);
    expect(b.rebates).toEqual([{ agent: "A", amount: 25_000n }]);
    const c = p.join("C", 45_000);
    expect(c.quote.costPart).toBe(16_667n);
    expect(c.rebates).toEqual([
      { agent: "A", amount: 8_333n },
      { agent: "B", amount: 8_333n },
    ]);
    expect(p.consumers.map((x) => x.net)).toEqual([16_667n, 16_667n, 16_667n]);
  });

  it("stops rebating past the price floor and keeps the floor as margin", () => {
    const cost = 10_000n; // $0.01, floor $0.002 → horizon k = 5
    expect(rebateHorizon(P, cost)).toBe(5);
    expect(quoteJoin(P, cost, 5)).toMatchObject({ costPart: 2_000n, rebating: true });
    expect(quoteJoin(P, cost, 6)).toMatchObject({ costPart: 2_000n, rebating: false });
  });

  it("group quote shares the cost and respects the floor", () => {
    expect(quoteGroup(P, 36_000n, 3)).toMatchObject({ costPart: 12_000n, fee: 1_800n, total: 13_800n });
    expect(quoteGroup(P, 3_000n, 3).costPart).toBe(2_000n);
  });

  it("property: equal split, newcomer funds rebates, CoPay never loses, sharing never costs more", () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 1n, max: 10_000_000n }),
        fc.integer({ min: 1, max: 60 }),
        fc.record({
          feeBps: fc.integer({ min: 0, max: 5000 }),
          feeMin: fc.bigInt({ min: 0n, max: 5_000n }),
          priceFloor: fc.bigInt({ min: 0n, max: 50_000n }),
          floorBps: fc.integer({ min: 0, max: 5000 }),
        }),
        (cost, n, policy) => {
          const buyNow = quoteJoin(policy, cost, 1).total;
          const p = new Purchase(KEY as `0x${string}`, "r", KEY as `0x${string}`, cost, 0, 1e9, policy);
          for (let k = 1; k <= n; k++) {
            const before = p.totalNet();
            const { quote, rebates } = p.join(`a${k}`, k);
            const rebated = rebates.reduce((s, r) => s + r.amount, 0n);
            // CoPay's cost coverage never shrinks: rebates <= newcomer's cost contribution + dust
            expect(p.totalNet()).toBe(before - rebated + quote.costPart);
            expect(p.totalNet()).toBeGreaterThanOrEqual(cost);
            expect(quote.fee).toBeGreaterThanOrEqual(policy.feeMin);
            // Sharing a purchase never costs more than buying it alone.
            expect(quote.total).toBeLessThanOrEqual(buyNow);
          }
          // all rebating consumers have the same net; rounding dust < k
          const horizon = Math.min(n, rebateHorizon(policy, cost));
          const nets = p.consumers.slice(0, horizon).map((c) => c.net);
          if (horizon > 1) {
            expect(new Set(nets).size).toBe(1);
            expect(nets[0]).toBe(share(cost, horizon));
            expect(nets.reduce((s, x) => s + x, 0n) - cost).toBeLessThan(BigInt(horizon));
          }
          expect(p.margin()).toBeGreaterThanOrEqual(0n);
        },
      ),
      { numRuns: 300 },
    );
  });
});

describe("default policy", () => {
  it("is sane", () => {
    expect(DEFAULT_POLICY.feeBps).toBeGreaterThan(0);
    expect(DEFAULT_POLICY.priceFloor).toBeGreaterThan(0n);
  });

  it("floors at 10% of the upstream cost, so every resource rebates for about 10 consumers", () => {
    const D = DEFAULT_POLICY;
    expect(floorFor(D, usd("0.01"))).toBe(usd("0.001"));
    expect(floorFor(D, usd("0.25"))).toBe(usd("0.025"));
    expect(floorFor(D, usd("0.001"))).toBe(usd("0.0005")); // absolute minimum
    for (const c of ["0.01", "0.05", "0.25"]) expect(rebateHorizon(D, usd(c))).toBe(10);
    // A $0.003 upstream still shares with the 2nd consumer (a fixed $0.002 floor would not).
    expect(quoteJoin(D, usd("0.003"), 2)).toMatchObject({ costPart: 1_500n, rebating: true });
    expect(quoteJoin(P, usd("0.003"), 2)).toMatchObject({ costPart: 2_000n, rebating: false });
  });
});

describe("settlement gas in pools", () => {
  it("adds an equal gas share to each member, outside the cost share and the fee", () => {
    const gas = { base: 4_200n, perMember: 4_600n };
    const q = quoteGroup(P, usd("0.03"), 3, gas);
    expect(q).toMatchObject({ costPart: 10_000n, fee: 1_500n, gas: 6_000n, total: 17_500n });
    expect(quoteGroup(P, usd("0.03"), 3)).toMatchObject({ gas: 0n, total: 11_500n });
    // Bigger groups still cost each member less, so the solver's largest group stays the cheapest.
    for (let n = 2; n < 20; n++) expect(quoteGroup(P, usd("0.03"), n + 1, gas).total).toBeLessThanOrEqual(quoteGroup(P, usd("0.03"), n, gas).total);
  });
});
