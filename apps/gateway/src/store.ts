/**
 * SQLite persistence (node:sqlite, no native deps). The ledger is the source of truth for money:
 * an append-only table replayed on boot, so credit balances can't drift. Purchases are upserted
 * snapshots (needed to keep reusing responses and paying rebates after a restart); response bodies
 * live only here (read on demand) until their purchase's TTL plus a grace period. In-flight pool pledges are deliberately not persisted: their HTTP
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
      CREATE INDEX IF NOT EXISTS purchases_history ON purchases (fetched_at DESC, id);
      CREATE TABLE IF NOT EXISTS responses (
        purchase_id TEXT PRIMARY KEY, resource TEXT NOT NULL, status INTEGER NOT NULL,
        content_type TEXT NOT NULL, body BLOB NOT NULL, expires_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS purchase_metadata (
        purchase_id TEXT PRIMARY KEY, resource TEXT NOT NULL
      );
      INSERT OR IGNORE INTO purchase_metadata (purchase_id, resource)
        SELECT purchase_id, resource FROM responses;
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
      getResponse: this.db.prepare("SELECT resource, status, content_type, body FROM responses WHERE purchase_id = ?"),
      putPurchaseMetadata: this.db.prepare("INSERT INTO purchase_metadata (purchase_id, resource) VALUES (?, ?) ON CONFLICT(purchase_id) DO UPDATE SET resource = excluded.resource"),
      getResponseResource: this.db.prepare("SELECT resource FROM purchase_metadata WHERE purchase_id = ?"),
      recentPurchases: this.db.prepare("SELECT p.snapshot, m.resource FROM purchases p LEFT JOIN purchase_metadata m ON m.purchase_id = p.id ORDER BY p.fetched_at DESC, p.id LIMIT ?"),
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
    this.q.putPurchaseMetadata.run(purchaseId, r.resource);
    this.q.putResponse.run(purchaseId, r.resource, r.status, r.contentType, r.body, expiresAt);
  }

  getMeta(k: string): string | undefined {
    return (this.q?.getMeta ?? this.db.prepare("SELECT v FROM meta WHERE k = ?")).get(k)?.v as string | undefined;
  }

  setMeta(k: string, v: string): void {
    (this.q?.setMeta ?? this.db.prepare("INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v")).run(k, v);
  }

  /** A stored response body (read on demand: bodies live here, not in memory). */
  getResponse(purchaseId: string): StoredResponseRow | undefined {
    const row = this.q.getResponse.get(purchaseId) as Record<string, unknown> | undefined;
    return row
      ? { resource: row.resource as string, status: Number(row.status), contentType: row.content_type as string, body: new Uint8Array(row.body as Uint8Array) }
      : undefined;
  }

  /** Resource identity is retained even after its response body expires. */
  responseResource(purchaseId: string): string | undefined {
    return (this.q.getResponseResource.get(purchaseId) as { resource: string } | undefined)?.resource;
  }

  /** Lifetime purchase count and consumers (the engine only holds live purchases). */
  purchaseTotals(): { purchases: number; consumers: number } {
    const row = this.db.prepare("SELECT count(*) AS n, coalesce(sum(consumers), 0) AS c FROM purchases").get() as { n: number; c: number };
    return { purchases: Number(row.n), consumers: Number(row.c) };
  }

  /** Recent acquisition history is independent of response reuse expiry. */
  recentPurchases(limit = 15): Array<{ snapshot: PurchaseSnapshot; resource?: string }> {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new Error("invalid purchase history limit");
    return (this.q.recentPurchases.all(limit) as Array<{ snapshot: string; resource: string | null }>).map(row => ({
      snapshot: JSON.parse(row.snapshot) as PurchaseSnapshot,
      resource: row.resource ?? undefined,
    }));
  }

  /** Everything needed to resume: the full ledger and live purchases (responses are read on demand). */
  load(now: number): { ledger: LedgerRecord[]; purchases: PurchaseSnapshot[] } {
    const ledger = (this.db.prepare("SELECT amount, record FROM ledger ORDER BY seq").all() as Array<{ amount: string; record: string }>).map(
      (row) => ({ ...JSON.parse(row.record), amount: BigInt(row.amount) }) as LedgerRecord,
    );
    const purchases = (this.db.prepare("SELECT snapshot FROM purchases WHERE expires_at >= ? ORDER BY fetched_at").all(now) as Array<{ snapshot: string }>).map(
      (row) => JSON.parse(row.snapshot) as PurchaseSnapshot,
    );
    return { ledger, purchases };
  }

  /** Drop response bodies past their expiry (purchases and the ledger are kept as history). */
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
