import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { x402Client } from "@x402/core/client";
import { ExactEvmScheme } from "@x402/evm/exact/client";
import { wrapFetchWithPayment } from "@x402/fetch";
import type { PrivateKeyAccount } from "viem/accounts";
import { usd } from "@copay/core";
import { TACHI_CHAIN_ID } from "@copay/rails";
import { BASE, startHarness, type Harness } from "./harness.ts";

let h: Harness;
const payer = (a: PrivateKeyAccount) =>
  wrapFetchWithPayment(
    h.appFetch,
    x402Client.fromConfig({
      schemes: [{ network: "eip155:*", client: new ExactEvmScheme(a) }],
      spendControls: { allowedAssets: [{ network: `eip155:${TACHI_CHAIN_ID}`, asset: h.rail.token, maxAmountPerPayment: "1000000" }] },
    }),
  );

beforeAll(async () => {
  // Each upstream call costs CoPay $0.05; it spends at most $0.08 a day.
  h = await startHarness(["alice", "bob"], { dailySpendCap: usd("0.08") });
}, 90_000);
afterAll(() => h?.stop());

describe("daily spending cap", () => {
  it("pauses new purchases past the cap without charging anyone, keeps serving shared data", async () => {
    expect((await payer(h.A.alice!)(`${BASE}/v1/r/btc-risk?asset=CAP1`)).status).toBe(200);

    const before = await h.bal(h.A.bob!);
    const calls = h.up.calls;
    const r = await payer(h.A.bob!)(`${BASE}/v1/r/btc-risk?asset=CAP2`);
    expect(r.status).toBe(503);
    expect(await r.json()).toMatchObject({ error: "daily_budget_reached", charged: false });
    expect(await h.bal(h.A.bob!)).toBe(before);
    expect(h.up.calls).toBe(calls);

    // Data CoPay already holds costs it nothing new, so it is still sold.
    const hit = await payer(h.A.bob!)(`${BASE}/v1/r/btc-risk?asset=CAP1`, { headers: { "CoPay-Max-Age": "60" } });
    expect(hit.status).toBe(200);
  });
});
