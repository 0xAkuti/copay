import { constants } from "node:fs";
import { mkdir, open, readdir, realpath, rename, rm, rmdir, lstat } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { ActivityError, RunJournal, ensure } from "./mainnet-activity-guards.ts";

export type CarpoolRole = "alice" | "bob";
export type CarpoolManifest = { version: 1; runId: string; createdAt: string };
export type CarpoolRunStatus = {
  manifest: CarpoolManifest;
  roles: Record<CarpoolRole, { claimed: boolean; complete: boolean; failed: boolean }>;
  summaries: string[];
};

const ACTIVE = "active-run.json";
const LOCK = ".create.lock";
const MANIFEST = "manifest.json";
const roles: CarpoolRole[] = ["alice", "bob"];
const isMissing = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";

function validRunId(runId: string) {
  ensure(typeof runId === "string" && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(runId), "Invalid run ID: use lowercase letters, digits, hyphens, or underscores.");
}

function validName(name: string) {
  ensure(typeof name === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,119}\.json$/.test(name) && !name.includes(".."), "Invalid handoff name: expected a plain .json filename.");
}

function validRole(role: CarpoolRole) {
  ensure(roles.includes(role), "Invalid agent role.");
}

async function syncDirectory(directory: string) {
  const file = await open(directory, "r");
  try { await file.sync(); } finally { await file.close(); }
}

async function readJson(directory: string, name: string): Promise<unknown | undefined> {
  let file;
  try { file = await open(join(directory, name), constants.O_RDONLY | constants.O_NOFOLLOW); }
  catch (error) { if (isMissing(error)) return undefined; throw error; }
  try {
    ensure((await file.stat()).isFile(), "Expected a regular JSON file.");
    return JSON.parse(await file.readFile("utf8")) as unknown;
  } finally { await file.close(); }
}

async function atomicJson(directory: string, name: string, value: unknown) {
  const data = JSON.stringify(value);
  ensure(data !== undefined, "Cannot publish an undefined JSON value.");
  const temporary = join(directory, `.${name}.${randomUUID()}.tmp`);
  const file = await open(temporary, "wx", 0o600);
  let renamed = false;
  try {
    await file.writeFile(`${data}\n`);
    await file.sync();
    await file.close();
    await rename(temporary, join(directory, name));
    renamed = true;
    await syncDirectory(directory);
  } finally {
    await file.close();
    if (!renamed) await rm(temporary, { force: true });
  }
}

function manifestFrom(value: unknown, runId: string): CarpoolManifest {
  ensure(value !== null && typeof value === "object" && !Array.isArray(value), "Run manifest is missing or invalid.");
  const manifest = value as Record<string, unknown>;
  ensure(manifest.version === 1 && manifest.runId === runId && typeof manifest.createdAt === "string" && Number.isFinite(Date.parse(manifest.createdAt)), "Run manifest does not match this run.");
  // Return only this public schema, never extra fields from an edited manifest.
  return { version: 1, runId, createdAt: manifest.createdAt };
}

async function regularFileExists(path: string) {
  try {
    ensure((await lstat(path)).isFile(), "Expected a regular journal file.");
    return true;
  } catch (error) { if (isMissing(error)) return false; throw error; }
}

/** Durable coordination only: no network requests, wallet access, or payments. */
export class CarpoolRun {
  private constructor(readonly directory: string, readonly runId: string) {}

  /** A crashed creator's lock is deliberately not reclaimed automatically. */
  static async create(root: string, runId: string): Promise<CarpoolRun> {
    validRunId(runId);
    await mkdir(root, { recursive: true, mode: 0o700 });
    const directory = await realpath(root);
    const lock = join(directory, LOCK);
    try { await mkdir(lock, { mode: 0o700 }); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new ActivityError("Another run creation is in progress, or a prior creator stopped. Reconcile the creation lock before retrying.");
      throw error;
    }
    try {
      await syncDirectory(directory);
      const active = await readJson(directory, ACTIVE);
      if (active !== undefined) {
        ensure(active !== null && typeof active === "object" && !Array.isArray(active), "Invalid active-run marker.");
        const marker = active as Record<string, unknown>;
        ensure(marker.version === 1 && typeof marker.runId === "string", "Invalid active-run marker.");
        const previous = await CarpoolRun.open(directory, marker.runId);
        const status = await previous.status();
        ensure(roles.every(role => status.roles[role].complete && !status.roles[role].failed), "Previous run is incomplete or failed. Reconcile it before creating another run.");
      }
      const runDirectory = join(directory, runId);
      try { await mkdir(runDirectory, { mode: 0o700 }); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new ActivityError("Run ID already exists. Existing runs are never restarted or overwritten.");
        throw error;
      }
      await atomicJson(runDirectory, MANIFEST, { version: 1, runId, createdAt: new Date().toISOString() });
      await atomicJson(directory, ACTIVE, { version: 1, runId });
      return new CarpoolRun(runDirectory, runId);
    } finally {
      await rmdir(lock);
      await syncDirectory(directory);
    }
  }

  static async open(root: string, runId: string): Promise<CarpoolRun> {
    validRunId(runId);
    const directory = join(await realpath(root), runId);
    ensure((await lstat(directory)).isDirectory(), "Run must be a directory, not a symbolic link.");
    manifestFrom(await readJson(directory, MANIFEST), runId);
    return new CarpoolRun(directory, runId);
  }

  async claim(role: CarpoolRole, repo: string): Promise<RunJournal> {
    validRole(role);
    await CarpoolRun.open(dirname(this.directory), this.runId);
    const active = await readJson(dirname(this.directory), ACTIVE);
    ensure(active !== null && typeof active === "object" && !Array.isArray(active) && (active as Record<string, unknown>).version === 1 && (active as Record<string, unknown>).runId === this.runId, "Only the active run can claim an agent role. Reconcile any incomplete or orphaned run.");
    ensure(await this.read(`${role}.complete.json`) === undefined && await this.read(`${role}.failed.json`) === undefined, "Agent role has already finished or failed; it cannot be restarted.");
    const journal = await RunJournal.create(join(this.directory, `${role}.jsonl`), repo);
    try {
      await journal.record({ event: "role_claimed", runId: this.runId, role });
      return journal;
    } catch (error) { await journal.close(); throw error; }
  }

  async publish(name: string, value: unknown): Promise<void> {
    validName(name);
    ensure(name !== MANIFEST, "The run manifest is immutable.");
    await atomicJson(this.directory, name, value);
  }

  async read<T = unknown>(name: string): Promise<T | undefined> {
    validName(name);
    return await readJson(this.directory, name) as T | undefined;
  }

  async wait<T = unknown>(name: string, peerRole: CarpoolRole, timeoutMs = 300_000): Promise<T> {
    validName(name);
    validRole(peerRole);
    ensure(Number.isFinite(timeoutMs) && timeoutMs >= 0, "Invalid wait timeout.");
    const deadline = performance.now() + timeoutMs;
    for (;;) {
      ensure(await this.read(`${peerRole}.failed.json`) === undefined, `The ${peerRole} worker failed. Stop and reconcile this run.`);
      const value = await this.read<T>(name);
      if (value !== undefined) return value;
      const remaining = deadline - performance.now();
      ensure(remaining > 0, `Timed out waiting for ${name}; do not restart a claimed role.`);
      await delay(Math.min(500, remaining));
    }
  }

  async status(): Promise<CarpoolRunStatus> {
    const manifest = manifestFrom(await readJson(this.directory, MANIFEST), this.runId);
    const entries = await Promise.all(roles.map(async role => [role, {
      claimed: await regularFileExists(join(this.directory, `${role}.jsonl`)),
      complete: await this.read(`${role}.complete.json`) !== undefined,
      failed: await this.read(`${role}.failed.json`) !== undefined,
    }] as const));
    const summaries = (await readdir(this.directory, { withFileTypes: true }))
      .filter(entry => entry.isFile() && /^[a-zA-Z0-9][a-zA-Z0-9._-]*\.(result|summary)\.json$/.test(entry.name) && !entry.name.includes(".."))
      .map(entry => entry.name).sort();
    return { manifest, roles: Object.fromEntries(entries) as CarpoolRunStatus["roles"], summaries };
  }
}
