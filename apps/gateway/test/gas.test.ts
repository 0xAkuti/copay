import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Hex } from "viem";
import { usd } from "@copay/core";
import { randomNonce, signAuthorization } from "@copay/rails";
import { BASE, startHarness, type Harness } from "./harness.ts";

let h: Harness;
beforeAll(async () => {
  // A rail where settling costs CoPay money: $0.004 per settlement + $0.005 per member, $0.013 actually spent.
  h = await startHarness(["carol", "dave"], { settleGas: { base: 4_000n, perMember: 5_000n }, gasCostPerSettle: 13_000n });
}, 90_000);
afterAll(() => h?.stop());

describe("settlement gas", () => {
  it("pool members each pay an equal gas share on top of the price, and the gas spent is booked", async () => {
    const path = "/v1/r/btc-risk?asset=GAS";
    const q = await h.gw.app.request(`${BASE}${path}`, { headers: { "CoPay-Max-Wait": "30", "CoPay-Max-Price": "0.04" } });
    const pr = (await q.json()) as { accepts: Array<{ scheme: string; amount: string; extra: { message: { key: Hex } } }> };
    const pledgeReq = pr.accepts.find((a) => a.scheme === "copay-pledge")!;
    const key = pledgeReq.extra.message.key;

    const before = await Promise.all([h.A.carol!, h.A.dave!].map(h.bal));
    const pledged = [h.A.carol!, h.A.dave!].map(async (a) => {
      const auth = await signAuthorization(a, h.rail, { key, maxAmount: usd("0.04"), deadline: BigInt(Math.floor(h.clock.t / 1000) + 120), nonce: randomNonce() });
      const header = Buffer.from(JSON.stringify({ rail: "tachi", authorization: auth }, (_k, v) => (typeof v === "bigint" ? v.toString() : v))).toString("base64");
      return h.gw.app.request(`${BASE}${path}`, { headers: { "CoPay-Max-Wait": "30", "CoPay-Pledge": header } });
    });
    await new Promise((r) => setTimeout(r, 300));
    h.clock.t += 29_000;
    await h.gw.runPools();
    for (const r of await Promise.all(pledged)) expect(r.status).toBe(200);

    // $0.025 cost share + $0.00375 fee + gas $0.005 + $0.004/2 = $0.03575 each
    const after = await Promise.all([h.A.carol!, h.A.dave!].map(h.bal));
    expect(after.map((x, i) => before[i]! - x)).toEqual([35_750n, 35_750n]);
    const stats = (await (await h.gw.app.request(`${BASE}/v1/stats`)).json()) as { rails: Array<{ id: string; books: { cashIn: string; costsByCategory: { gas: string } } }> };
    expect(stats.rails[0]!.books).toMatchObject({ cashIn: "0.0715", costsByCategory: { gas: "0.013" } });
  });
});
