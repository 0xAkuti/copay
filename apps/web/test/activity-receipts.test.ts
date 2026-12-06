import { describe, expect, it } from "vitest";
import { purchaseReceipts, safeExplorer } from "../src/lib/activity-receipts";

const buyer = { tx: "0.0.123@1234567890.123456789", network: "hedera:mainnet", explorer: "https://hashscan.io/mainnet/transaction/0.0.123@1234567890.123456789" };
const provider = { tx: `0x${"a".repeat(64)}`, network: "eip155:8453", explorer: `https://basescan.org/tx/0x${"a".repeat(64)}` };
const purchase = { id: "purchase-1", rail: "hedera" };

describe("activity payment receipts", () => {
  it("keeps a durable buyer receipt after its ledger event leaves the recent feed", () => {
    expect(purchaseReceipts({ ...purchase, receipt: buyer, receiptStatus: "available", providerReceipt: provider }, [])).toEqual({
      receipt: buyer, receiptStatus: "available", providerReceipt: provider,
    });
  });

  it("separates credit-only purchases from missing payment receipts", () => {
    expect(purchaseReceipts({ ...purchase, receipt: null, receiptStatus: "ledger_only" }, []).receiptStatus).toBe("ledger_only");
    expect(purchaseReceipts({ ...purchase, receipt: null, receiptStatus: "unavailable" }, []).receiptStatus).toBe("unavailable");
    expect(purchaseReceipts(purchase, []).receiptStatus).toBe("unavailable");
    expect(purchaseReceipts({ ...purchase, receipt: { tx: 42 }, receiptStatus: "available" }, []).receiptStatus).toBe("unavailable");
  });

  it("uses only a matching buyer payment when an older gateway omits receipt fields", () => {
    const upstream = { type: "cost", ref: purchase.id, rail: "hedera", tx: provider.tx, explorer: provider.explorer };
    const otherRail = { type: "payment", ref: purchase.id, rail: "tachi", tx: "wrong", explorer: "https://signet.tachibtcscan.com/tx/wrong" };
    const payment = { type: "payment", ref: purchase.id, rail: "hedera", tx: buyer.tx, explorer: buyer.explorer };
    const result = purchaseReceipts(purchase, [upstream, otherRail, payment], buyer.network);
    expect(result.receipt).toEqual(buyer);
    expect(result.providerReceipt).toBeNull();
    expect(purchaseReceipts(purchase, [upstream, otherRail], buyer.network).receipt).toBeNull();
  });

  it("does not overwrite an explicit receipt status with the partial feed", () => {
    const payment = { type: "payment", ref: purchase.id, rail: "hedera", tx: buyer.tx, explorer: buyer.explorer };
    expect(purchaseReceipts({ ...purchase, receipt: null, receiptStatus: "unavailable" }, [payment], buyer.network).receipt).toBeNull();
  });

  it("retains transaction IDs while refusing links on a mismatched network", () => {
    const result = purchaseReceipts({ ...purchase, receipt: { ...buyer, explorer: provider.explorer }, providerReceipt: { ...provider, explorer: buyer.explorer } }, []);
    expect(result.receipt).toEqual({ ...buyer, explorer: undefined });
    expect(result.providerReceipt).toEqual({ ...provider, explorer: undefined });
    expect(safeExplorer(buyer.explorer, "hedera:testnet")).toBeUndefined();
    expect(safeExplorer(provider.explorer, "eip155:84532")).toBeUndefined();
  });

  it("accepts known explorer links and rejects unsafe or unrelated URLs", () => {
    expect(safeExplorer(buyer.explorer)).toBe(buyer.explorer);
    expect(safeExplorer(provider.explorer)).toBe(provider.explorer);
    expect(safeExplorer("https://hashscan.io/mainnet/topic/0.0.123")).toBeDefined();
    for (const url of ["javascript:alert(1)", "http://basescan.org/tx/123", "https://basescan.org.evil.example/tx/123", "https://basescan.org@evil.example/tx/123", "https://user@basescan.org/tx/123", "https://basescan.org:8443/tx/123", "https://basescan.org/tx/", "https://hashscan.io/mainnet/account/0.0.123"])
      expect(safeExplorer(url)).toBeUndefined();
  });
});
