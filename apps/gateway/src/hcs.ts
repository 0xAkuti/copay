/**
 * Mirrors CoPay's ledger to a Hedera Consensus Service topic, so anyone can audit revenue, costs,
 * rebates and payouts from the mirror node. Entries are batched (one HCS message per flush) to keep
 * fees negligible; each message is `{"v":1,"from":seq,"to":seq,"e":[...]}` with amounts in micro-USD.
 */
import { AccountId, Client, PrivateKey, TopicCreateTransaction, TopicId, TopicMessageSubmitTransaction } from "@hiero-ledger/sdk";
import type { Ledger, LedgerRecord } from "@copay/core";

export type HederaNetwork = "testnet" | "mainnet";

export function hederaClient(net: HederaNetwork, accountId: string, privateKeyHex: string): Client {
  const c = net === "mainnet" ? Client.forMainnet() : Client.forTestnet();
  c.setOperator(AccountId.fromString(accountId), PrivateKey.fromStringECDSA(privateKeyHex.replace(/^0x/, "")));
  return c;
}

export async function createLedgerTopic(client: Client, memo = "CoPay ledger v1"): Promise<string> {
  const op = client.operatorPublicKey!;
  const tx = await new TopicCreateTransaction().setTopicMemo(memo).setSubmitKey(op).setAdminKey(op).execute(client);
  const r = await tx.getReceipt(client);
  return r.topicId!.toString();
}

export interface HcsMirrorOptions {
  client: Client;
  topicId: string;
  flushMs?: number;
  /** Max entries per message (HCS chunks messages > 1 KB automatically, up to 20 chunks). */
  maxBatch?: number;
  log?: (msg: string, extra?: Record<string, unknown>) => void;
  /** Called with the last ledger seq confirmed on HCS (persist it to resume after a restart). */
  onFlushed?: (seq: number) => void;
}

export class HcsMirror {
  private queue: LedgerRecord[] = [];
  private timer?: NodeJS.Timeout;
  private flushing?: Promise<void>;
  readonly stats = { messages: 0, entries: 0, lastSequence: 0, lastTx: "" };

  constructor(private readonly o: HcsMirrorOptions) {}

  /** Mirror new records, first catching up on any already in the ledger after `fromSeq`. */
  attach(ledger: Ledger, fromSeq = 0): this {
    this.queue.push(...ledger.entries().filter((r) => r.seq > fromSeq));
    ledger.onRecord((r) => this.queue.push(r));
    this.timer = setInterval(() => void this.flush(), this.o.flushMs ?? 10_000);
    this.timer.unref();
    return this;
  }

  stop(): void {
    clearInterval(this.timer);
  }

  async flush(): Promise<void> {
    if (this.flushing) return this.flushing;
    this.flushing = (async () => {
      while (this.queue.length) {
        const batch = this.queue.slice(0, this.o.maxBatch ?? 40);
        const msg = JSON.stringify({ v: 1, from: batch[0]!.seq, to: batch.at(-1)!.seq, e: batch.map(compact) });
        try {
          const tx = await new TopicMessageSubmitTransaction().setTopicId(TopicId.fromString(this.o.topicId)).setMessage(msg).execute(this.o.client);
          const r = await tx.getReceipt(this.o.client);
          this.queue.splice(0, batch.length);
          this.stats.messages++;
          this.stats.entries += batch.length;
          this.stats.lastSequence = Number(r.topicSequenceNumber ?? 0);
          this.stats.lastTx = tx.transactionId.toString();
          this.o.onFlushed?.(batch.at(-1)!.seq);
        } catch (e) {
          this.o.log?.("hcs_failed", { error: (e as Error).message, pending: this.queue.length });
          return;
        }
      }
    })().finally(() => (this.flushing = undefined));
    return this.flushing;
  }
}

/** Short keys keep messages small; amounts as strings (micro-USD). */
function compact(r: LedgerRecord): Record<string, unknown> {
  const { seq, ts, type, rail, amount, ref } = r;
  const out: Record<string, unknown> = { s: seq, t: ts, k: type, r: rail, a: amount.toString(), ref };
  if ("agent" in r) out.ag = r.agent;
  if ("category" in r) out.c = r.category;
  if ("tx" in r && r.tx) out.tx = r.tx;
  if ("note" in r && r.note) out.n = r.note;
  return out;
}
