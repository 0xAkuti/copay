import { describe, expect, it } from "vitest";
import { CoPayEngine, solveGroup, usd, type Pledge, type PricingPolicy } from "../src/index.ts";

const P: PricingPolicy = { feeBps: 1500, feeMin: 1_000n, priceFloor: 2_000n };
const KEY = ("0x" + "ab".repeat(32)) as `0x${string}`;
const COST = usd("0.05");

function setup() {
  let t = 1_000_000;
  const clock = { now: () => t, advance: (ms: number) => (t += ms) };
  const engine = new CoPayEngine({ policy: P, now: clock.now, defaultTtlMs: 300_000, fireLeadMs: 2_000 });
  return { engine, clock };
}

const intent = (agent: string, extra: Partial<Parameters<CoPayEngine["decide"]>[0]> = {}) => ({
  agent,
  rail: "hedera",
  key: KEY,
  cost: COST,
  maxAgeMs: 60_000,
  maxWaitMs: 0,
  ...extra,
});

describe("engine: BUY-NOW → HIT → rebates", () => {
  it("serves later agents from the purchase and rebates the first buyer as credit", () => {
    const { engine, clock } = setup();
    const d1 = engine.decide(intent("alice"));
    expect(d1.kind).toBe("BUY_NOW");
    if (d1.kind !== "BUY_NOW") return;
    expect(d1.due).toBe(57_500n);
    const p = engine.commitBuyNow({ agent: "alice", rail: "hedera", key: KEY, cost: COST }, { cash: d1.due, credit: 0n });

    clock.advance(20_000);
    const d2 = engine.decide(intent("bob"));
    expect(d2.kind).toBe("HIT");
    if (d2.kind !== "HIT") return;
    expect(d2.quote.total).toBe(28_750n);
    engine.commitHit("bob", p.id, { cash: d2.due, credit: 0n });
    expect(engine.ledger.creditOf("alice", "hedera")).toBe(25_000n);

    // alice asks again: she already owns it
    expect(engine.decide(intent("alice")).kind).toBe("OWNED");

    // alice's credit pays for her next request on another key
    const other = engine.decide(intent("alice", { key: ("0x" + "cd".repeat(32)) as `0x${string}`, cost: usd("0.02") }));
    expect(other.kind).toBe("BUY_NOW");
    if (other.kind !== "BUY_NOW") return;
    expect(other.credit).toBe(23_000n); // $0.02 + $0.003 fee, all from credit
    expect(other.due).toBe(0n);

    const books = engine.ledger.books("hedera");
    expect(books.cashIn).toBe(57_500n + 28_750n);
    expect(books.costs).toBe(COST);
    expect(books.liabilities).toBe(25_000n);
    expect(books.profit).toBe(7_500n + 3_750n); // fees
  });

  it("respects maxAge: stale purchases are not served", () => {
    const { engine, clock } = setup();
    engine.commitBuyNow({ agent: "alice", rail: "hedera", key: KEY, cost: COST }, { cash: 57_500n, credit: 0n });
    clock.advance(61_000);
    expect(engine.decide(intent("bob")).kind).toBe("BUY_NOW");
    expect(engine.decide(intent("bob", { maxAgeMs: 120_000 })).kind).toBe("HIT");
  });

  it("isolates rails", () => {
    const { engine } = setup();
    engine.commitBuyNow({ agent: "alice", rail: "hedera", key: KEY, cost: COST }, { cash: 57_500n, credit: 0n });
    expect(engine.decide(intent("bob", { rail: "tachi" })).kind).toBe("BUY_NOW");
  });

  it("rejects when even buying now exceeds maxPrice and the agent won't wait", () => {
    const { engine } = setup();
    const d = engine.decide(intent("carol", { maxPrice: usd("0.02") }));
    expect(d.kind).toBe("REJECT");
  });

  it("credits overpayment from a stale (higher) quote", () => {
    const { engine } = setup();
    const p = engine.commitBuyNow({ agent: "a", rail: "hedera", key: KEY, cost: COST }, { cash: 57_500n, credit: 0n });
    const q = engine.decide(intent("b"));
    engine.commitHit("c", p.id, { cash: 28_750n, credit: 0n }); // c sneaks in first
    if (q.kind !== "HIT") throw new Error();
    engine.commitHit("b", p.id, { cash: q.due, credit: 0n }); // b paid the 2nd-position price, is 3rd
    expect(engine.ledger.creditOf("b", "hedera")).toBe(28_750n - (16_667n + 2_500n));
  });

  it("refuses underpayment", () => {
    const { engine } = setup();
    expect(() =>
      engine.commitBuyNow({ agent: "a", rail: "hedera", key: KEY, cost: COST }, { cash: 1n, credit: 0n }),
    ).toThrow(/underpaid/);
  });

  it("prunes expired purchases: no more matches at once, out of memory after the grace period", () => {
    const { engine, clock } = setup();
    const p = engine.commitBuyNow({ agent: "a", rail: "hedera", key: KEY, cost: COST }, { cash: 57_500n, credit: 0n });
    clock.advance(300_001); // past the 300 s TTL
    expect(engine.prune()).toBe(1);
    expect(engine.decide(intent("b", { maxAgeMs: 10_000_000 })).kind).toBe("BUY_NOW");
    expect(engine.purchases.has(p.id)).toBe(true); // a HIT decided just before expiry can still commit
    clock.advance(10 * 60_000);
    engine.prune();
    expect(engine.purchases.has(p.id)).toBe(false);
    expect(engine.ledger.creditOf("a", "hedera")).toBe(0n);
  });
});

describe("engine: pools", () => {
  it("waits, then fires before the earliest member deadline with the largest feasible group", () => {
    const { engine, clock } = setup();
    const join = (agent: string, maxPrice: bigint, waitMs: number) => {
      const d = engine.decide(intent(agent, { maxWaitMs: waitMs, maxPrice }));
      expect(d.kind).toBe("JOIN");
      if (d.kind !== "JOIN") throw new Error();
      return engine.pledge({ agent, rail: "hedera", key: KEY, maxPrice, deadline: d.deadline }, COST);
    };
    join("alice", usd("0.03"), 30_000);
    expect(engine.tick().ready).toHaveLength(0); // alone, $0.03 < $0.0575
    join("bob", usd("0.03"), 20_000); // 2 × ($0.025 + $0.00375) = feasible at $0.02875
    expect(engine.tick().ready).toHaveLength(0); // feasible, but waiting for more
    join("carol", usd("0.01"), 25_000); // too cheap for n=3 ($0.0167 + fee)

    clock.advance(18_500); // bob's deadline within lead time
    const { ready } = engine.tick();
    expect(ready).toHaveLength(1);
    const { pool, solution } = ready[0]!;
    expect(solution.members.map((m) => m.agent).sort()).toEqual(["alice", "bob"]);
    expect(solution.quote.total).toBe(28_750n);

    const p = engine.commitGroup({ pool, members: solution.members, settleTx: "0xsettle" });
    expect(p.consumers.map((c) => c.net)).toEqual([25_000n, 25_000n]);

    // carol is still pledged; the purchase now exists, so she can HIT at k=3 if her price allows
    const d = engine.decide(intent("carol", { maxPrice: usd("0.02") }));
    expect(d.kind).toBe("HIT");
    if (d.kind === "HIT") expect(d.quote.total).toBe(16_667n + 2_500n);
  });

  it("prices the rail's settlement gas into the pool and books it as paid, but never rebates it", () => {
    const gas = { base: 4_000n, perMember: 5_000n };
    const engine = new CoPayEngine({ policy: P, now: () => 0, settleGas: (rail) => (rail === "hedera" ? gas : undefined) });
    for (const agent of ["alice", "bob"]) engine.pledge({ agent, rail: "hedera", key: KEY, maxPrice: usd("0.04"), deadline: 1_000 }, COST);
    const { ready } = engine.tick();
    const { pool, solution } = ready[0]!;
    expect(solution.quote).toMatchObject({ costPart: 25_000n, fee: 3_750n, gas: 7_000n, total: 35_750n });
    const p = engine.commitGroup({ pool, members: solution.members, settleTx: "0xsettle" });
    expect(p.consumers.map((c) => c.net)).toEqual([25_000n, 25_000n]);
    expect(engine.ledger.books("hedera").cashIn).toBe(2n * 35_750n);
  });

  it("doesn't offer a pool that gas makes dearer than buying now, at any size", () => {
    const engine = new CoPayEngine({ policy: P, now: () => 0, maxGroup: 32, settleGas: () => ({ base: 4_700n, perMember: 4_500n }) });
    expect(engine.decide({ agent: "a", rail: "hedera", key: KEY, cost: usd("0.003"), maxAgeMs: 60_000, maxWaitMs: 30_000 }).kind).toBe("BUY_NOW");
    expect(engine.decide({ agent: "a", rail: "hedera", key: KEY, cost: usd("0.05"), maxAgeMs: 60_000, maxWaitMs: 30_000 }).kind).toBe("JOIN");
  });

  it("expired pledges are never charged", () => {
    const { engine, clock } = setup();
    engine.pledge({ agent: "solo", rail: "hedera", key: KEY, maxPrice: usd("0.01"), deadline: clock.now() + 5_000 }, COST);
    clock.advance(6_000);
    const { ready, expired } = engine.tick();
    expect(ready).toHaveLength(0);
    expect(expired.map((p) => p.agent)).toEqual(["solo"]);
    expect(engine.ledger.entries()).toHaveLength(0);
  });

  it("solver picks the largest feasible n and dedupes agents", () => {
    const mk = (agent: string, maxPrice: bigint, i: number): Pledge => ({
      id: `${agent}${i}`, agent, rail: "r", key: KEY, maxPrice, deadline: 1e12, createdAt: i,
    });
    const s = solveGroup(
      [mk("a", 60_000n, 1), mk("a", 1_000_000n, 2), mk("b", 21_000n, 3), mk("c", 20_000n, 4), mk("d", 5_000n, 5)],
      COST,
      P,
    );
    // n=3: 16,667 + 2,500 = 19,167 ≤ 20,000 ✓ ; n=4: 12,500 + 1,875 = 14,375 > 5,000 ✗
    expect(s?.members.map((m) => m.id)).toEqual(["a2", "b3", "c4"]);
    expect(s?.quote.total).toBe(19_167n);
  });
});

describe("ledger", () => {
  it("sums CoPay's own spending over a time window, across rails", () => {
    let t = 0;
    const engine = new CoPayEngine({ policy: P, now: () => t });
    engine.recordCost("hedera", "upstream", 10_000n, "a");
    t = 3_600_000;
    engine.recordCost("tachi", "gas", 2_000n, "b");
    engine.ledger.record({ type: "payment", rail: "hedera", agent: "x", amount: 50_000n, ref: "c" });
    t = 7_200_000;
    engine.recordCost("hedera", "upstream", 5_000n, "d");
    expect(engine.ledger.costsSince(0)).toBe(17_000n);
    expect(engine.ledger.costsSince(3_600_000)).toBe(7_000n);
  });
});

describe("persistence", () => {
  it("restores credits, purchases and decisions from the ledger log and purchase snapshots", () => {
    let t = 1_000_000;
    const a = new CoPayEngine({ policy: P, now: () => t });
    const log: Parameters<CoPayEngine["restore"]>[0]["ledger"][number][] = [];
    const snaps = new Map<string, ReturnType<import("../src/index.ts").Purchase["snapshot"]>>();
    a.ledger.onRecord((r) => log.push(r));
    a.onPurchase((p) => snaps.set(p.id, JSON.parse(JSON.stringify(p.snapshot()))));

    const d1 = a.decide({ agent: "alice", rail: "r", key: KEY, cost: COST, maxAgeMs: 60_000, maxWaitMs: 0 });
    if (d1.kind !== "BUY_NOW") throw new Error(d1.kind);
    const p = a.commitBuyNow({ agent: "alice", rail: "r", key: KEY, cost: COST }, { cash: d1.due, credit: 0n });
    t += 5_000;
    a.commitHit("bob", p.id, { cash: p.quoteNext().total, credit: 0n });

    const b = new CoPayEngine({ policy: P, now: () => t });
    expect(b.restore({ ledger: JSON.parse(JSON.stringify(log, (_k, v) => (typeof v === "bigint" ? `${v}n` : v)), (_k, v) => (typeof v === "string" && /^\d+n$/.test(v) ? BigInt(v.slice(0, -1)) : v)), purchases: [...snaps.values()] })).toEqual({ purchases: 1, ledger: log.length });
    expect(b.ledger.creditOf("alice", "r")).toBe(a.ledger.creditOf("alice", "r"));
    expect(b.ledger.books("r")).toEqual(a.ledger.books("r"));
    expect(b.decide({ agent: "alice", rail: "r", key: KEY, cost: COST, maxAgeMs: 60_000, maxWaitMs: 0 }).kind).toBe("OWNED");
    const d3 = b.decide({ agent: "carol", rail: "r", key: KEY, cost: COST, maxAgeMs: 60_000, maxWaitMs: 0 });
    expect(d3.kind === "HIT" && d3.quote.position).toBe(3);
    expect(() => b.restore({ ledger: [], purchases: [] })).toThrow(/non-empty/);
  });

  it("skips expired purchases on restore", () => {
    let t = 0;
    const a = new CoPayEngine({ policy: P, now: () => t, defaultTtlMs: 1_000 });
    const snaps: ReturnType<import("../src/index.ts").Purchase["snapshot"]>[] = [];
    a.onPurchase((p) => snaps.push(p.snapshot()));
    a.commitBuyNow({ agent: "alice", rail: "r", key: KEY, cost: COST }, { cash: 57_500n, credit: 0n });
    t = 5_000;
    const b = new CoPayEngine({ policy: P, now: () => t });
    expect(b.restore({ ledger: a.ledger.entries(), purchases: snaps }).purchases).toBe(0);
  });
});
