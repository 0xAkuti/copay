import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import { encodePaymentResponseHeader } from "@x402/core/http";
import { CoPayEngine, PRUNE_GRACE_MS, type LedgerEntry, type LedgerRecord } from "@copay/core";
import { PurchaseReceiptIndex, ledgerExplorer } from "../src/activity-receipts.ts";
import { createGateway } from "../src/app.ts";
import { Rails, type PaymentRail } from "../src/payments.ts";
import { Store } from "../src/store.ts";
import { Catalog, Upstream, type Resource } from "../src/upstream.ts";

const BASE = "https://copay.test";
const BUYER_TX = "0.0.123@1700000000.123456789";
const PROVIDER_TX = `0x${"ab".repeat(32)}`;
const KEY = `0x${"cd".repeat(32)}` as const;
const ref = "purchase-one";

const noSettlement = async (): Promise<never> => { throw new Error("Receipt tests must not settle payments"); };
const hedera: PaymentRail = {
  id: "hedera", network: "hedera:mainnet", tokenSymbol: "USDC",
  requirements: amount => ({ scheme: "exact", network: "hedera:mainnet", asset: "0.0.456858", amount: amount.toString(), payTo: "0.0.123", maxTimeoutSeconds: 60 }),
  verify: noSettlement, settle: noSettlement,
  explorerTx: tx => `https://hashscan.io/mainnet/transaction/${tx}`,
};
const rails = new Rails([hedera]);
const record = (entry: LedgerEntry, seq = 1): LedgerRecord => ({ ...entry, seq, ts: 1_700_000_000_000 + seq });
const buyer = (tx: string | undefined = BUYER_TX): LedgerRecord => record({ type: "payment", rail: "hedera", agent: "alice", amount: 11_500n, ref, tx }, 2);
const provider = (network?: string): LedgerRecord => record({ type: "cost", category: "upstream", rail: "hedera", amount: 10_000n, ref, tx: PROVIDER_TX, txNetwork: network });
const resource: Resource = {
  id: "provider-report", title: "Provider report", description: "Example shared report", method: "GET",
  url: "https://provider.example/report", kind: "x402", cost: 10_000n, ttlMs: 1_000,
  defaultMaxAgeMs: 1_000, source: "submitted", upstreamNetwork: "eip155:8453",
};

describe("purchase receipt index", () => {
  it("uses the existing Tachi explorer's unprefixed transaction URL", () => {
    const entry = provider("eip155:1413695561");
    expect(ledgerExplorer(entry, rails)).toBe(`https://signet.tachibtcscan.com/tx/${PROVIDER_TX.slice(2)}`);
    expect(new PurchaseReceiptIndex([entry], rails).forPurchase(ref, "hedera").providerReceipt)
      .toMatchObject({ tx: PROVIDER_TX, network: "eip155:1413695561", explorer: `https://signet.tachibtcscan.com/tx/${PROVIDER_TX.slice(2)}` });
  });

  it("keeps the buyer payment separate from a Base provider receipt", () => {
    const index = new PurchaseReceiptIndex([provider("eip155:8453"), buyer()], rails);
    const receipts = index.forPurchase(ref, "hedera");
    expect(receipts).toMatchObject({
      receiptStatus: "available",
      receipt: { tx: BUYER_TX, network: "hedera:mainnet" },
      providerReceipt: { tx: PROVIDER_TX, network: "eip155:8453", explorer: `https://basescan.org/tx/${PROVIDER_TX}` },
    });
    expect(new URL(receipts.receipt!.explorer!).hostname).toBe("hashscan.io");
    expect(ledgerExplorer(provider("eip155:8453"), rails)).toBe(`https://basescan.org/tx/${PROVIDER_TX}`);
  });

  it("does not invent a network for a historical upstream transaction", () => {
    const index = new PurchaseReceiptIndex([provider(), buyer()], rails);
    expect(index.forPurchase(ref, "hedera")).toMatchObject({ receiptStatus: "available", receipt: { tx: BUYER_TX }, providerReceipt: null });
    expect(ledgerExplorer(provider(), rails)).toBeUndefined();
    expect(new PurchaseReceiptIndex([provider()], rails).forPurchase(ref, "hedera")).toMatchObject({ receipt: null, providerReceipt: null, receiptStatus: "unavailable" });
  });

  it.each([
    ["eip155:295", "mainnet"],
    ["eip155:296", "testnet"],
  ])("links Hedera provider alias %s without changing its recorded network", (network, environment) => {
    const entry = provider(network);
    const receipts = new PurchaseReceiptIndex([entry, buyer()], rails).forPurchase(ref, "hedera");
    const explorer = `https://hashscan.io/${environment}/transaction/${PROVIDER_TX}`;
    expect(receipts.providerReceipt).toEqual({ tx: PROVIDER_TX, network, explorer });
    expect(ledgerExplorer(entry, rails)).toBe(explorer);
    expect(receipts.receipt?.network).toBe("hedera:mainnet");
    expect(new URL(receipts.receipt!.explorer!).pathname).toMatch(/^\/mainnet\/transaction\//);
  });

  it("distinguishes credit-only purchases from cash payments with missing transactions", () => {
    const credit = record({ type: "credit_spend", rail: "hedera", agent: "alice", amount: 11_500n, ref });
    expect(new PurchaseReceiptIndex([credit], rails).forPurchase(ref, "hedera")).toMatchObject({ receipt: null, receiptStatus: "ledger_only" });
    expect(new PurchaseReceiptIndex([credit, { ...buyer(), tx: undefined }], rails).forPurchase(ref, "hedera")).toMatchObject({ receipt: null, receiptStatus: "unavailable" });
    expect(new PurchaseReceiptIndex([], rails).forPurchase(ref, "hedera")).toMatchObject({ receipt: null, receiptStatus: "unavailable" });
  });

  it("indexes full history and accepts later payment records without crossing rails", () => {
    const entries = [buyer(), ...Array.from({ length: 145 }, (_, n) => record({ type: "cost", category: "hcs", rail: "hedera", amount: 1n, ref: `audit-${n}` }, n + 3))];
    expect(entries.slice(-100).some(entry => entry.ref === ref)).toBe(false);
    const index = new PurchaseReceiptIndex(entries, rails);
    expect(index.forPurchase(ref, "hedera").receipt?.tx).toBe(BUYER_TX);
    expect(index.forPurchase(ref, "tachi").receipt).toBeNull();
    const other = { ...buyer(), ref: "later-purchase", seq: 150 };
    index.add(other);
    expect(index.forPurchase("later-purchase", "hedera").receipt?.tx).toBe(BUYER_TX);
  });
});

describe("upstream receipt network", () => {
  it("captures the network reported by the actual payment response", async () => {
    const paid = vi.fn(async () => Response.json({ report: "ok" }, { headers: {
      "payment-response": encodePaymentResponseHeader({ success: true, transaction: PROVIDER_TX, network: "eip155:8453", payer: "0x0000000000000000000000000000000000000001" }),
    } }));
    const upstream = new Upstream(paid, noSettlement);
    expect(await upstream.fetch({ ...resource, upstreamNetwork: "hedera:mainnet" }, { url: resource.url })).toMatchObject({ tx: PROVIDER_TX, txNetwork: "eip155:8453" });
    expect(paid).toHaveBeenCalledOnce();
  });

  it("does not manufacture receipt-network evidence from catalog metadata", async () => {
    const paid = vi.fn(async () => Response.json({ report: "ok" }, { headers: {
      "payment-response": Buffer.from(JSON.stringify({ success: true, transaction: PROVIDER_TX })).toString("base64"),
    } }));
    const result = await new Upstream(paid, noSettlement).fetch(resource, { url: resource.url });
    expect(result.txNetwork).toBeUndefined();
  });
});

describe("durable activity purchase receipts", () => {
  it("backfills resource metadata in an existing database without changing its ledger", () => {
    const directory = mkdtempSync(join(tmpdir(), "copay-receipt-migration-"));
    const file = join(directory, "history.sqlite");
    let store = new Store(file);
    try {
      const engine = new CoPayEngine({ now: () => 1_000 });
      const purchase = engine.commitBuyNow({ agent: "alice", rail: "hedera", key: KEY, cost: 10_000n, ttlMs: 1_000 }, { cash: 11_500n, credit: 0n, tx: BUYER_TX });
      const ledger = engine.ledger.entries();
      ledger.forEach(entry => store.appendLedger(entry));
      store.upsertPurchase(purchase.snapshot());
      store.putResponse(purchase.id, { resource: resource.id, status: 200, contentType: "application/json", body: new TextEncoder().encode("{}") }, 2_000);
      store.close();
      // Same schema version as older deployments, before receipt metadata was added.
      const legacy = new DatabaseSync(file);
      legacy.exec("DROP TABLE purchase_metadata");
      legacy.close();
      store = new Store(file);
      expect(store.load(1_000).ledger).toEqual(ledger);
      expect(store.recentPurchases()[0]).toMatchObject({ resource: resource.id, snapshot: { id: purchase.id } });
      expect(store.pruneResponses(2_001)).toBe(1);
      expect(store.responseResource(purchase.id)).toBe(resource.id);
      store.close();
      store = new Store(file);
      expect(store.recentPurchases()).toHaveLength(1);
      expect(store.responseResource(purchase.id)).toBe(resource.id);
      expect(store.load(2_001).ledger).toEqual(ledger);
    } finally { store.close(); rmSync(directory, { recursive: true, force: true }); }
  });

  it("keeps receipts and resource names beyond the 100-event window, restart, and response expiry", async () => {
    const directory = mkdtempSync(join(tmpdir(), "copay-receipts-"));
    const file = join(directory, "history.sqlite");
    let store = new Store(file);
    const clock = { t: 1_700_000_000_000 };
    const noFetch = vi.fn(noSettlement);
    const build = () => {
      const engine = new CoPayEngine({ now: () => clock.t });
      const gw = createGateway({ engine, store, rails, catalog: new Catalog([resource]), upstream: new Upstream(noFetch, noFetch), settlements: new Map(), publicUrl: BASE, hostedMcp: false, now: () => clock.t });
      return { engine, gw };
    };
    const stats = async (gw: ReturnType<typeof createGateway>) => {
      const response = await gw.app.request(`${BASE}/v1/stats`);
      expect(response.status).toBe(200);
      return response.json() as Promise<{ recent: Array<{ ref: string; explorer?: string }>; recentPurchases: Array<Record<string, unknown>>; purchases: number }>;
    };
    try {
      const first = build();
      const purchase = first.engine.commitBuyNow(
        { agent: "alice", rail: "hedera", key: KEY, cost: 10_000n, ttlMs: resource.ttlMs, upstreamTx: PROVIDER_TX, upstreamTxNetwork: "eip155:8453" },
        { cash: 11_500n, credit: 0n, tx: BUYER_TX },
      );
      store.putResponse(purchase.id, { resource: resource.id, status: 200, contentType: "application/json", body: new TextEncoder().encode("{}") }, clock.t + resource.ttlMs + PRUNE_GRACE_MS);
      for (let n = 0; n < 145; n++) first.engine.recordCost("hedera", "hcs", 1n, `audit-${n}`);
      const before = await stats(first.gw);
      expect(before.recent).toHaveLength(100);
      expect(before.recent[0]?.ref).toBe("audit-144");
      expect(before.recent.at(-1)?.ref).toBe("audit-45");
      expect(before.recent.some(entry => entry.ref === purchase.id)).toBe(false);
      expect(before.recentPurchases).toHaveLength(1);
      expect(before.recentPurchases[0]).toMatchObject({ id: purchase.id, resource: resource.id, receiptStatus: "available", receipt: { tx: BUYER_TX, network: "hedera:mainnet" }, providerReceipt: { tx: PROVIDER_TX, network: "eip155:8453" } });

      store.close();
      store = new Store(file);
      const restarted = build();
      expect((await stats(restarted.gw)).recentPurchases[0]).toEqual(before.recentPurchases[0]);
      clock.t += resource.ttlMs + PRUNE_GRACE_MS + 1;
      expect(restarted.gw.prune()).toEqual({ purchases: 1, responses: 1 });
      expect(store.getResponse(purchase.id)).toBeUndefined();
      expect(store.responseResource(purchase.id)).toBe(resource.id);
      expect(restarted.engine.purchases.size).toBe(0);
      const afterExpiry = await stats(restarted.gw);
      expect(afterExpiry.purchases).toBe(1);
      expect(afterExpiry.recentPurchases[0]).toMatchObject({ id: purchase.id, resource: resource.id, receipt: { tx: BUYER_TX }, providerReceipt: { tx: PROVIDER_TX } });

      store.close();
      store = new Store(file);
      const afterRestart = await stats(build().gw);
      expect(afterRestart.recentPurchases[0]).toEqual(afterExpiry.recentPurchases[0]);
      expect(noFetch).not.toHaveBeenCalled();
      if (process.env.COPAY_RECEIPT_STATS_FIXTURE)
        writeFileSync(process.env.COPAY_RECEIPT_STATS_FIXTURE, JSON.stringify(afterRestart, null, 2));
    } finally { store.close(); rmSync(directory, { recursive: true, force: true }); }
  });
});
