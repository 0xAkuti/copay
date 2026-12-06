import type { LedgerRecord } from "@copay/core";
import type { Rails } from "./payments.ts";

export interface ActivityReceipt {
  tx: string;
  network: string;
  explorer?: string;
}

export interface PurchaseReceipts {
  receipt: ActivityReceipt | null;
  receiptStatus: "available" | "ledger_only" | "unavailable";
  providerReceipt: ActivityReceipt | null;
}

const evmExplorers = new Map([
  ["eip155:8453", "basescan.org"],
  ["eip155:84532", "sepolia.basescan.org"],
  ["eip155:1413695561", "signet.tachibtcscan.com"],
]);

/** Provider transactions use their recorded network, which may differ from the buyer's rail. */
function providerExplorer(network: string, tx: string): string | undefined {
  const hedera = network === "hedera:mainnet" || network === "eip155:295" ? "mainnet"
    : network === "hedera:testnet" || network === "eip155:296" ? "testnet" : undefined;
  if (hedera) return `https://hashscan.io/${hedera}/transaction/${encodeURIComponent(tx)}`;
  const host = evmExplorers.get(network);
  const explorerTx = network === "eip155:1413695561" ? tx.slice(2) : tx;
  return host && /^0x[\da-fA-F]{64}$/.test(tx) ? `https://${host}/tx/${explorerTx}` : undefined;
}

export function ledgerExplorer(record: LedgerRecord, rails: Rails): string | undefined {
  if (!("tx" in record) || !record.tx) return undefined;
  if (record.type === "cost" && record.category === "upstream")
    return record.txNetwork ? providerExplorer(record.txNetwork, record.tx) : undefined;
  return rails.byId(record.rail)?.explorerTx(record.tx);
}

type IndexedReceipts = { buyer?: LedgerRecord & { type: "payment" }; provider?: LedgerRecord & { type: "cost" }; cash: boolean; credit: boolean };

/** Rebuilt from the complete durable ledger, then updated as records are appended. */
export class PurchaseReceiptIndex {
  private readonly purchases = new Map<string, IndexedReceipts>();
  constructor(records: readonly LedgerRecord[], private readonly rails: Rails) {
    for (const record of records) this.add(record);
  }

  add(record: LedgerRecord): void {
    const payment = record.type === "payment";
    const credit = record.type === "credit_spend";
    const provider = record.type === "cost" && record.category === "upstream";
    if (!payment && !credit && !provider) return;
    const key = `${record.rail}|${record.ref}`;
    const entry = this.purchases.get(key) ?? { cash: false, credit: false };
    if (payment) {
      entry.cash = true;
      // Prefer the first recorded buyer payment, without replacing it with a later consumer's.
      if (record.tx && !entry.buyer) entry.buyer = record;
    }
    if (credit) entry.credit = true;
    if (provider && record.tx && record.txNetwork && !entry.provider) entry.provider = record;
    this.purchases.set(key, entry);
  }

  forPurchase(id: string, rail: string): PurchaseReceipts {
    const entry = this.purchases.get(`${rail}|${id}`);
    const buyer = entry?.buyer;
    const network = this.rails.byId(rail)?.network;
    const receipt = buyer?.tx && network
      ? { tx: buyer.tx, network, explorer: ledgerExplorer(buyer, this.rails) }
      : null;
    const provider = entry?.provider;
    const providerReceipt = provider?.tx && provider.txNetwork
      ? { tx: provider.tx, network: provider.txNetwork, explorer: providerExplorer(provider.txNetwork, provider.tx) }
      : null;
    return {
      receipt,
      receiptStatus: receipt ? "available" : entry?.credit && !entry.cash ? "ledger_only" : "unavailable",
      providerReceipt,
    };
  }
}
