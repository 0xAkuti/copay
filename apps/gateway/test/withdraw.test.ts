import { describe, expect, it } from "vitest";
import { CoPayEngine } from "@copay/core";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { agentAuthMessage, createGateway } from "../src/app.ts";
import { Rails, type PaymentRail } from "../src/payments.ts";
import { Catalog, Upstream } from "../src/upstream.ts";

const BASE = "https://copay.test";

/** A rail with no settlement contract that pays out directly, like Hedera (HTS transfer). */
function directRail(payouts: Array<{ agent: string; amount: bigint }>, gate?: Promise<void>): PaymentRail {
  return {
    id: "direct",
    network: "test:direct",
    tokenSymbol: "USDC",
    requirements: (amount) => ({ scheme: "exact", network: "test:direct", asset: "usdc", amount: amount.toString(), payTo: "copay", maxTimeoutSeconds: 60, extra: {} }),
    verify: async () => ({ ok: false }),
    settle: async () => ({ ok: false }),
    explorerTx: (tx) => `https://explorer.test/tx/${tx}`,
    payout: async (agent, amount) => {
      await gate;
      payouts.push({ agent, amount });
      return `tx-${payouts.length}`;
    },
  };
}

function setup(gate?: Promise<void>) {
  const payouts: Array<{ agent: string; amount: bigint }> = [];
  const engine = new CoPayEngine();
  const noFetch = (async () => new Response("unused")) as unknown as typeof fetch;
  const gw = createGateway({ engine, rails: new Rails([directRail(payouts, gate)]), catalog: new Catalog(), upstream: new Upstream(noFetch, noFetch), settlements: new Map(), publicUrl: BASE });
  const agent = privateKeyToAccount(generatePrivateKey());
  engine.ledger.record({ type: "rebate", rail: "direct", agent: agent.address.toLowerCase(), amount: 25_000n, ref: "test" });
  const withdraw = async () => {
    const ts = Math.floor(Date.now() / 1000);
    const signature = await agent.signMessage({ message: agentAuthMessage("POST", "/v1/withdraw", ts) });
    return gw.app.request(`${BASE}/v1/withdraw`, {
      method: "POST",
      headers: { "content-type": "application/json", "CoPay-Agent": agent.address, "CoPay-Timestamp": String(ts), "CoPay-Signature": signature },
      body: JSON.stringify({ rail: "direct" }),
    });
  };
  return { engine, agent, payouts, withdraw };
}

describe("withdrawals on rails without a settlement contract", () => {
  it("pays credit out through the rail and debits it once", async () => {
    const { engine, agent, payouts, withdraw } = setup();
    const r = await withdraw();
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ paidUsd: "0.025", tx: "tx-1", explorer: "https://explorer.test/tx/tx-1" });
    expect(payouts).toEqual([{ agent: agent.address.toLowerCase(), amount: 25_000n }]);
    expect(engine.ledger.creditOf(agent.address.toLowerCase(), "direct")).toBe(0n);
    expect((await withdraw()).status).toBe(400); // nothing left
  });

  it("refuses a second withdrawal while one is in flight", async () => {
    let release!: () => void;
    const { payouts, withdraw } = setup(new Promise((r) => (release = r)));
    const first = withdraw();
    await new Promise((r) => setTimeout(r, 50));
    const second = await withdraw();
    expect(second.status).toBe(409);
    release();
    expect((await first).status).toBe(200);
    expect(payouts).toHaveLength(1);
  });
});
