import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CoPay } from "@copay/sdk";
import { createPayer } from "@copay/sdk/payers";
import { TACHI_CHAIN_ID } from "@copay/rails";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { BASE, startHarness, type Harness } from "./harness.ts";

let h: Harness;
const agents: Record<string, CoPay> = {};

async function agent(a: PrivateKeyAccount) {
  const x402 = await createPayer({ evm: { account: a, tokens: [{ chainId: TACHI_CHAIN_ID, token: h.rail.token }] } });
  return new CoPay({ url: BASE, account: a, x402, fetch: h.appFetch });
}

beforeAll(async () => {
  h = await startHarness(["alice", "bob", "carol", "dave", "erin"]);
  for (const [n, a] of Object.entries(h.A)) agents[n] = await agent(a);
}, 90_000);

afterAll(() => h?.stop());

describe("@copay/sdk against the gateway", () => {
  it("discovers the catalog", async () => {
    const c = await agents.alice!.catalog("risk");
    expect(c.map((r) => r.id)).toEqual(["btc-risk"]);
    expect(c[0]!.buyNowPriceUsd).toBe("0.0575");
  });

  it("buy-now, then a second agent shares it and the first gets a rebate credit", async () => {
    const a = await agents.alice!.fetch<{ risk: number }>("btc-risk", { asset: "BTC" });
    expect(a.ok).toBe(true);
    expect(a.data.risk).toBe(0.42);
    expect(a.receipt?.decision).toBe("BUY_NOW");
    expect(a.payment?.success).toBe(true);
    expect(a.summary).toMatch(/bought fresh; paid \$0.0575/);

    h.clock.t += 10_000;
    const b = await agents.bob!.fetch("btc-risk", { asset: "BTC" }, { maxAgeSeconds: 60 });
    expect(b.receipt).toMatchObject({ decision: "HIT", position: 2, paidUsd: "0.02875" });
    expect(h.up.calls).toBe(1);
    expect((await agents.alice!.account()).creditsUsd.tachi).toBe("0.025");
  });

  it("credits are applied automatically on the next purchase", async () => {
    const before = await h.bal(h.A.alice!);
    const r = await agents.alice!.fetch("btc-risk", { asset: "ETH" });
    expect(r.receipt).toMatchObject({ decision: "BUY_NOW", creditUsedUsd: "0.025" });
    expect(before - (await h.bal(h.A.alice!))).toBe(32_500n);
    expect((await agents.alice!.account()).creditsUsd.tachi).toBe("0");
  });

  it("two patient agents pool through pledges and pay the group price", async () => {
    const opts = { maxAgeSeconds: 60, maxWaitSeconds: 30, maxPriceUsd: "0.03" };
    const p = [agents.carol!, agents.dave!].map((c) => c.fetch("btc-risk", { asset: "DOGE" }, opts));
    await new Promise((r) => setTimeout(r, 300));
    h.clock.t += 29_000;
    await h.gw.runPools();
    const [c, d] = await Promise.all(p);
    for (const r of [c!, d!]) {
      expect(r.receipt).toMatchObject({ decision: "JOIN", groupSize: 2, paidUsd: "0.02875" });
      expect(r.summary).toBe("pooled with 1 other agent(s); paid $0.02875");
    }
  });

  it("an unformed pool is never charged, and the price cap is respected on fallback", async () => {
    const before = await h.bal(h.A.erin!);
    const p = agents.erin!.fetch("btc-risk", { asset: "PEPE" }, { maxWaitSeconds: 10, maxPriceUsd: "0.04" });
    await new Promise((r) => setTimeout(r, 200));
    h.clock.t += 11_000;
    await h.gw.runPools();
    const r = await p;
    expect(r.ok).toBe(false);
    expect(r.summary).toMatch(/no offer within max price/);
    expect(await h.bal(h.A.erin!)).toBe(before);
  });

  it("onboards a brand-new agent gaslessly, then pools; an unfunded member is dropped, not fatal", async () => {
    const fresh = await agent(privateKeyToAccount(generatePrivateKey()));
    const broke = await agent(privateKeyToAccount(generatePrivateKey())); // never onboarded: no funds, no allowance
    const ob = await fresh.onboard("tachi", { faucet: true });
    expect(Object.keys(ob.txs).sort()).toEqual(["faucet", "permit"]);
    expect(await h.settlement.tokenBalance(fresh.agent as `0x${string}`)).toBe(50_000_000n);

    const opts = { maxAgeSeconds: 60, maxWaitSeconds: 30, maxPriceUsd: "0.03", fallbackToBuyNow: false };
    const p = [fresh, broke, agents.carol!].map((c) => c.fetch("btc-risk", { asset: "XMR" }, opts));
    await new Promise((r) => setTimeout(r, 300));
    h.clock.t += 29_000;
    await h.gw.runPools();
    const [f, b, c] = await Promise.all(p);
    expect(b!.ok).toBe(false);
    expect(b!.status).toBe(503);
    for (const r of [f!, c!]) expect(r.receipt).toMatchObject({ decision: "JOIN", groupSize: 2, paidUsd: "0.02875" });
  });

  it("withdraws rebate credit on-chain", async () => {
    // erin buys, two others reuse it → erin accrues credit
    h.clock.t += 1_000;
    await agents.erin!.fetch("btc-risk", { asset: "ADA" });
    await agents.bob!.fetch("btc-risk", { asset: "ADA" });
    const credit = (await agents.erin!.account()).creditsUsd.tachi;
    expect(credit).toBe("0.025");
    const before = await h.bal(h.A.erin!);
    const w = await agents.erin!.withdraw("tachi");
    expect(w.paidUsd).toBe("0.025");
    expect((await h.bal(h.A.erin!)) - before).toBe(25_000n);
  });

  it("caps relayed onboardings per hour across all agents", async () => {
    await (await agent(privateKeyToAccount(generatePrivateKey()))).onboard("tachi");
    const third = await agent(privateKeyToAccount(generatePrivateKey()));
    await expect(third.onboard("tachi")).rejects.toMatchObject({ status: 429 });
    h.clock.t += 3_600_000;
    expect((await third.onboard("tachi")).ok).toBe(true);
  });
});
