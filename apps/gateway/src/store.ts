/**
 * SQLite persistence (node:sqlite, no native deps). The ledger is the source of truth for money:
 * an append-only table replayed on boot, so credit balances can't drift. Purchases are upserted
 * snapshots (needed to keep reusing responses and paying rebates after a restart); responses are
 * kept until their purchase's TTL. In-flight pool pledges are deliberately not persisted: their HTTP
 * requests die with the process, and an unfired pledge is never charged.
 */
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { LedgerRecord, PurchaseSnapshot } from "@copay/core";

const SCHEMA_VERSION = "1";

export interface StoredResponseRow {
  resource: string;
  status: number;
  contentType: string;
  body: Uint8Array;
}

export class Store {
  private readonly db: DatabaseSync;
  private readonly q;

  constructor(readonly path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS ledger (
        seq INTEGER PRIMARY KEY, ts INTEGER NOT NULL, type TEXT NOT NULL, rail TEXT NOT NULL,
        agent TEXT, amount TEXT NOT NULL, record TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS ledger_agent ON ledger (agent, rail);
      CREATE TABLE IF NOT EXISTS purchases (
        id TEXT PRIMARY KEY, rail TEXT NOT NULL, key TEXT NOT NULL, fetched_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL, consumers INTEGER NOT NULL, snapshot TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS purchases_expiry ON purchases (expires_at);
      CREATE TABLE IF NOT EXISTS responses (
        purchase_id TEXT PRIMARY KEY, resource TEXT NOT NULL, status INTEGER NOT NULL,
        content_type TEXT NOT NULL, body BLOB NOT NULL, expires_at INTEGER NOT NULL
      );
    `);
    const v = this.getMeta("schema_version");
    if (v && v !== SCHEMA_VERSION) throw new Error(`store ${path} has schema ${v}, expected ${SCHEMA_VERSION}`);
    this.setMeta("schema_version", SCHEMA_VERSION);
    this.q = {
      appendLedger: this.db.prepare("INSERT INTO ledger (seq, ts, type, rail, agent, amount, record) VALUES (?, ?, ?, ?, ?, ?, ?)"),
      upsertPurchase: this.db.prepare(
        "INSERT INTO purchases (id, rail, key, fetched_at, expires_at, consumers, snapshot) VALUES (?, ?, ?, ?, ?, ?, ?) " +
          "ON CONFLICT(id) DO UPDATE SET consumers = excluded.consumers, snapshot = excluded.snapshot",
      ),
      putResponse: this.db.prepare(
        "INSERT OR REPLACE INTO responses (purchase_id, resource, status, content_type, body, expires_at) VALUES (?, ?, ?, ?, ?, ?)",
      ),
      getMeta: this.db.prepare("SELECT v FROM meta WHERE k = ?"),
      setMeta: this.db.prepare("INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v"),
    };
  }

  appendLedger(r: LedgerRecord): void {
    this.q.appendLedger.run(r.seq, r.ts, r.type, r.rail, "agent" in r ? r.agent : null, r.amount.toString(), JSON.stringify(r, bigintToString));
  }

  upsertPurchase(s: PurchaseSnapshot): void {
    this.q.upsertPurchase.run(s.id, s.rail, s.key, s.fetchedAt, s.fetchedAt + s.ttlMs, s.consumers.length, JSON.stringify(s));
  }

  putResponse(purchaseId: string, r: StoredResponseRow, expiresAt: number): void {
    this.q.putResponse.run(purchaseId, r.resource, r.status, r.contentType, r.body, expiresAt);
  }

  getMeta(k: string): string | undefined {
    return (this.q?.getMeta ?? this.db.prepare("SELECT v FROM meta WHERE k = ?")).get(k)?.v as string | undefined;
  }

  setMeta(k: string, v: string): void {
    (this.q?.setMeta ?? this.db.prepare("INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v")).run(k, v);
  }

  /** Everything needed to resume: the full ledger, live purchases and their responses. */
  load(now: number): { ledger: LedgerRecord[]; purchases: PurchaseSnapshot[]; responses: Map<string, StoredResponseRow> } {
    const ledger = (this.db.prepare("SELECT amount, record FROM ledger ORDER BY seq").all() as Array<{ amount: string; record: string }>).map(
      (row) => ({ ...JSON.parse(row.record), amount: BigInt(row.amount) }) as LedgerRecord,
    );
    const purchases = (this.db.prepare("SELECT snapshot FROM purchases WHERE expires_at >= ? ORDER BY fetched_at").all(now) as Array<{ snapshot: string }>).map(
      (row) => JSON.parse(row.snapshot) as PurchaseSnapshot,
    );
    const responses = new Map<string, StoredResponseRow>();
    for (const row of this.db.prepare("SELECT * FROM responses WHERE expires_at >= ?").all(now) as Array<Record<string, unknown>>) {
      responses.set(row.purchase_id as string, {
        resource: row.resource as string,
        status: Number(row.status),
        contentType: row.content_type as string,
        body: new Uint8Array(row.body as Uint8Array),
      });
    }
    return { ledger, purchases, responses };
  }

  /** Drop response bodies past their TTL (purchases and the ledger are kept as history). */
  pruneResponses(now: number): number {
    return Number(this.db.prepare("DELETE FROM responses WHERE expires_at < ?").run(now).changes);
  }

  close(): void {
    this.db.close();
  }
}

function bigintToString(_k: string, v: unknown) {
  return typeof v === "bigint" ? v.toString() : v;
}
