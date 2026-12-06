import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { x402Client } from "@x402/core/client";
import { toClientEvmSigner } from "@x402/evm";
import { BatchSettlementEvmScheme } from "@x402/evm/batch-settlement/client";
import { AuthCaptureEvmScheme } from "@x402/evm/auth-capture/client";
import { wrapFetchWithPayment } from "@x402/fetch";
import type { PrivateKeyAccount } from "viem/accounts";
import { TACHI_CHAIN_ID } from "@copay/rails";
import { CoPay } from "@copay/sdk";
import { X402_DEPLOYMENTS, createPayer } from "@copay/sdk/payers";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BASE, startHarness, type Harness } from "./harness.ts";

/** Stock @x402/evm clients paying CoPay with batch-settlement and auth-capture on a Tachi stand-in. */
let h: Harness;
const allowed = () => [{ network: `eip155:${TACHI_CHAIN_ID}` as const, asset: h.rail.token, maxAmountPerPayment: "1000000" }];
// No chain reads: agents on Tachi (no eth_* RPC) pay with a bare signer.
const signer = (a: PrivateKeyAccount) => toClientEvmSigner(a);
const batchPayer = (a: PrivateKeyAccount) =>
  wrapFetchWithPayment(h.appFetch, x402Client.fromConfig({ schemes: [{ network: "eip155:*", client: new BatchSettlementEvmScheme(signer(a)) as never }], spendControls: { allowedAssets: allowed() } }));
const authCapturePayer = (a: PrivateKeyAccount) =>
  wrapFetchWithPayment(h.appFetch, x402Client.fromConfig({ schemes: [{ network: "eip155:*", client: new AuthCaptureEvmScheme(signer(a)) as never }], spendControls: { allowedAssets: allowed() } }));

beforeAll(async () => {
  h = await startHarness(["erin", "frank", "gina", "hana", "ivan"], { x402Schemes: true });
}, 120_000);
afterAll(() => h?.stop());

describe("x402 batch-settlement and auth-capture rails", () => {
  it("402 offers exact, batch-settlement and auth-capture on the same rail", async () => {
    const r = await h.gw.app.request(`${BASE}/v1/r/btc-risk?asset=OFFERS`, { headers: { "CoPay-Max-Wait": "0" } });
    expect(r.status).toBe(402);
    const pr = (await r.json()) as { accepts: Array<{ scheme: string; amount: string; payTo: string }> };
    expect(pr.accepts.map((a) => a.scheme)).toEqual(["exact", "batch-settlement", "auth-capture"]);
    expect(new Set(pr.accepts.map((a) => a.payTo.toLowerCase()))).toEqual(new Set([h.relayer.address.toLowerCase()]));
  });

  it("batch-settlement: one deposit, then voucher-only requests, claimed and settled in one batch", async () => {
    const pay = batchPayer(h.A.erin!);
    const before = await h.bal(h.A.erin!);
    const receipts = [];
    for (const asset of ["B1", "B2", "B3"]) {
      const r = await pay(`${BASE}/v1/r/btc-risk?asset=${asset}`, { headers: { "CoPay-Max-Wait": "0" } });
      expect(r.status, await r.clone().text()).toBe(200);
      receipts.push(JSON.parse(r.headers.get("copay-receipt")!));
    }
    expect(receipts.map((x) => x.decision)).toEqual(["BUY_NOW", "BUY_NOW", "BUY_NOW"]);
    const deposited = before - (await h.bal(h.A.erin!));
    expect(deposited).toBeGreaterThan(0n); // escrowed once, on the first request

    const copayBefore = await h.settlement.tokenBalance(h.relayer.address);
    const res = await h.schemes!.channels.claimAndSettle();
    expect(res.claims.length).toBe(1);
    const earned = (await h.settlement.tokenBalance(h.relayer.address)) - copayBefore;
    const paid = receipts.reduce((s, x) => s + BigInt(Math.round(Number(x.paidUsd) * 1e6)), 0n);
    expect(earned).toBe(paid);
  });

  it("auth-capture: the payment is collected through the escrow", async () => {
    const pay = authCapturePayer(h.A.frank!);
    const before = await h.bal(h.A.frank!);
    const copayBefore = await h.settlement.tokenBalance(h.relayer.address);
    const r = await pay(`${BASE}/v1/r/btc-risk?asset=AC1`, { headers: { "CoPay-Max-Wait": "0" } });
    expect(r.status, await r.clone().text()).toBe(200);
    const receipt = JSON.parse(r.headers.get("copay-receipt")!);
    const paid = BigInt(Math.round(Number(receipt.paidUsd) * 1e6));
    expect(before - (await h.bal(h.A.frank!))).toBe(paid);
    expect((await h.settlement.tokenBalance(h.relayer.address)) - copayBefore).toBe(paid);
  });

  it("the SDK payer pays with the scheme it prefers", async () => {
    // The harness deployed its own contracts on the Tachi chain id: pin those instead of Signet's.
    const d = h.schemes!.deployment;
    const signet = X402_DEPLOYMENTS[TACHI_CHAIN_ID];
    X402_DEPLOYMENTS[TACHI_CHAIN_ID] = {
      batchSettlement: d.batchSettlement.router,
      erc3009DepositCollector: d.batchSettlement.erc3009DepositCollector,
      escrow: d.authCapture.escrow,
      eip3009Collector: d.authCapture.eip3009Collector,
      operatorRefundCollector: d.authCapture.operatorRefundCollector,
    };
    try {
      for (const scheme of ["batch-settlement", "auth-capture"] as const) {
        const x402 = await createPayer({ evm: { account: h.A.gina!, tokens: [{ chainId: TACHI_CHAIN_ID, token: h.rail.token }], prefer: [scheme, "exact"] } });
        const r = await wrapFetchWithPayment(h.appFetch, x402)(`${BASE}/v1/r/btc-risk?asset=SDK-${scheme}`, { headers: { "CoPay-Max-Wait": "0" } });
        expect(r.status, (await r.clone().text()).slice(0, 1500)).toBe(200);
        const sent = JSON.parse(Buffer.from(r.headers.get("payment-response")!, "base64").toString()) as { success: boolean };
        expect(sent.success).toBe(true);
      }
      // With channelDir a restarted payer keeps paying its open channel by voucher (no new deposit).
      const channelDir = mkdtempSync(join(tmpdir(), "copay-channels-"));
      const freshPayer = async () =>
        wrapFetchWithPayment(h.appFetch, await createPayer({ evm: { account: h.A.hana!, tokens: [{ chainId: TACHI_CHAIN_ID, token: h.rail.token }], prefer: ["batch-settlement"], channelDir } }));
      const before = await h.bal(h.A.hana!);
      expect((await (await freshPayer())(`${BASE}/v1/r/btc-risk?asset=SDK-R1`, { headers: { "CoPay-Max-Wait": "0" } })).status).toBe(200);
      const afterDeposit = await h.bal(h.A.hana!);
      expect(afterDeposit).toBeLessThan(before);
      const r2 = await (await freshPayer())(`${BASE}/v1/r/btc-risk?asset=SDK-R2`, { headers: { "CoPay-Max-Wait": "0" } });
      expect(r2.status, (await r2.clone().text()).slice(0, 500)).toBe(200);
      expect(await h.bal(h.A.hana!)).toBe(afterDeposit);

      // CoPay.fetch (not wrapFetchWithPayment) keeps the channel in step too: deposit once, then vouchers.
      const ivan = new CoPay({
        url: BASE,
        account: h.A.ivan!,
        fetch: h.appFetch,
        x402: await createPayer({ evm: { account: h.A.ivan!, tokens: [{ chainId: TACHI_CHAIN_ID, token: h.rail.token }], prefer: ["batch-settlement"] } }),
      });
      for (const asset of ["CP1", "CP2", "CP3"]) {
        const r = await ivan.fetch("btc-risk", { asset }, { maxAgeSeconds: 0, maxWaitSeconds: 0 });
        expect(r.status, r.summary).toBe(200);
      }
    } finally {
      X402_DEPLOYMENTS[TACHI_CHAIN_ID] = signet!;
    }
  });

  it("auth-capture: when the upstream fails the hold is voided and the agent keeps its money", async () => {
    const pay = authCapturePayer(h.A.frank!);
    const before = await h.bal(h.A.frank!);
    h.up.fail = true;
    try {
      const r = await pay(`${BASE}/v1/r/btc-risk?asset=AC2`, { headers: { "CoPay-Max-Wait": "0" } });
      expect(r.status).toBe(503);
      expect(await h.bal(h.A.frank!)).toBeLessThan(before); // held in escrow meanwhile
    } finally {
      h.up.fail = false;
    }
    await new Promise((r) => setTimeout(r, 3_000));
    expect(await h.bal(h.A.frank!)).toBe(before);
  });
});
