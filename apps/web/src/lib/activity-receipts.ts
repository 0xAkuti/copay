export type ActivityReceipt = { tx: string; network: string; explorer?: string };
export type ReceiptStatus = "available" | "ledger_only" | "unavailable";
export type PurchaseReceipts = {
  receipt: ActivityReceipt | null;
  receiptStatus: ReceiptStatus;
  providerReceipt: ActivityReceipt | null;
};

type ReceiptEntry = { type: string; rail: string; ref?: string; tx?: string; explorer?: string };

const transactionRoots: Record<string, string> = {
  "hedera:mainnet": "https://hashscan.io/mainnet/transaction/",
  "hedera:testnet": "https://hashscan.io/testnet/transaction/",
  "eip155:295": "https://hashscan.io/mainnet/transaction/",
  "eip155:296": "https://hashscan.io/testnet/transaction/",
  "eip155:1413695561": "https://signet.tachibtcscan.com/tx/",
  "eip155:8453": "https://basescan.org/tx/",
  "eip155:84532": "https://sepolia.basescan.org/tx/",
};

export function safeExplorer(value: unknown, network?: string): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return undefined;
    const roots = network ? [transactionRoots[network]].filter(Boolean) : [
      ...Object.values(transactionRoots),
      "https://hashscan.io/mainnet/topic/", "https://hashscan.io/testnet/topic/",
    ];
    return roots.some(root => url.href.startsWith(root) && url.pathname.length > new URL(root).pathname.length) ? url.href : undefined;
  } catch { return undefined; }
}

function parseReceipt(value: unknown): ActivityReceipt | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const receipt = value as Record<string, unknown>;
  if (typeof receipt.tx !== "string" || !receipt.tx || typeof receipt.network !== "string" || !receipt.network) return null;
  return { tx: receipt.tx, network: receipt.network, explorer: safeExplorer(receipt.explorer, receipt.network) };
}

/** The purchase's receipt is authoritative, even after its event leaves the recent feed. */
export function purchaseReceipts(purchase: Record<string, unknown>, entries: ReceiptEntry[], buyerNetwork?: string): PurchaseReceipts {
  if ("receiptStatus" in purchase || "receipt" in purchase) {
    const receipt = parseReceipt(purchase.receipt);
    const receiptStatus = receipt ? "available" : purchase.receiptStatus === "ledger_only" ? "ledger_only" : "unavailable";
    return { receipt, receiptStatus, providerReceipt: parseReceipt(purchase.providerReceipt) };
  }
  // Compatibility while the gateway is being upgraded. Never substitute a provider payment
  // for the agent's receipt, or infer a network from the shape of a transaction hash.
  const payment = entries.find(entry => entry.ref === purchase.id && entry.rail === purchase.rail && entry.type === "payment" && entry.tx);
  const receipt = payment?.tx && buyerNetwork ? {
    tx: payment.tx, network: buyerNetwork, explorer: safeExplorer(payment.explorer, buyerNetwork),
  } : null;
  return { receipt, receiptStatus: receipt ? "available" : "unavailable", providerReceipt: null };
}

export function receiptNetworkName(network: string): string {
  if (["hedera:mainnet", "eip155:295"].includes(network)) return "Hedera";
  if (["hedera:testnet", "eip155:296"].includes(network)) return "Hedera testnet";
  if (network === "eip155:1413695561") return "Tachi";
  if (network === "eip155:8453") return "Base";
  if (network === "eip155:84532") return "Base Sepolia";
  return network;
}
