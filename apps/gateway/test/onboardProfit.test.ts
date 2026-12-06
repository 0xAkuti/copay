import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import type { SettlementClient } from "@copay/rails";
import { mountOnboarding, type NativeOnboarding } from "../src/onboard.ts";

const AGENT = "0x00000000000000000000000000000000000000a1";

function setup(profit: { v: bigint }, sponsor: "always" | "profit" | "never" = "profit") {
  const app = new Hono();
  const booked: bigint[] = [];
  let submitted = 0;
  const rail: NativeOnboarding = {
    kind: "hedera",
    faucet: false,
    prepare: async () => ({ allowance: "0" }),
    submit: async () => {
      submitted++;
      return { id: `0.0.1@${submitted}`, cost: 50_000n };
    },
    explorerTx: (id) => id,
  };
  let t = 0;
  mountOnboarding(app, {
    settlements: new Map([["hedera", {} as SettlementClient]]),
    rails: new Map([["hedera", rail]]),
    now: () => (t += 11 * 60_000),
    log: () => {},
    bookCost: (_r, amount) => {
      booked.push(amount);
      profit.v -= amount;
    },
    sponsor,
    sponsorFrom: () => profit.v,
  });
  const onboard = (address = AGENT) =>
    app.request("/v1/onboard/hedera", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address, transaction: "AA==" }) });
  return { onboard, booked, submitted: () => submitted };
}

describe("onboarding paid out of profit", () => {
  it("sponsors only while the rail's profit covers the fee", async () => {
    const profit = { v: 70_000n };
    const s = setup(profit);
    expect((await s.onboard()).status).toBe(200);
    expect(s.booked).toEqual([50_000n]);
    // 20_000 left, below the 50_000 fee just paid: the agent is told to pay its own way.
    const res = await s.onboard("0x00000000000000000000000000000000000000b2");
    expect(res.status).toBe(402);
    expect(((await res.json()) as { error: string }).error).toBe("onboarding_not_sponsored");
    expect(s.submitted()).toBe(1);
    profit.v += 40_000n;
    expect((await s.onboard("0x00000000000000000000000000000000000000b2")).status).toBe(200);
  });

  it("never sponsors when set to never, however profitable", async () => {
    const s = setup({ v: 10_000_000n }, "never");
    const res = await s.onboard();
    expect(res.status).toBe(402);
    expect(((await res.json()) as { error: string }).error).toBe("onboarding_not_sponsored");
    expect(s.submitted()).toBe(0);
  });
});
