import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, readdir, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { CarpoolRun } from "../src/carpool-run.ts";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const helperUrl = new URL("../src/carpool-run.ts", import.meta.url).href;

async function fixture(fn: (root: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), "copay-carpool-run-"));
  try { await fn(root); } finally { await rm(root, { recursive: true, force: true }); }
}

function worker(root: string, runId: string, action: "create" | "claim", barrier: string) {
  const script = `
    import { CarpoolRun } from ${JSON.stringify(helperUrl)};
    import { access, writeFile } from "node:fs/promises";
    import { setTimeout as delay } from "node:timers/promises";
    const [root, id, barrier, repo, action] = process.argv.slice(1);
    await writeFile(barrier + "." + id + ".ready", "ready");
    for (;;) { try { await access(barrier); break; } catch { await delay(5); } }
    try {
      const run = action === "create" ? await CarpoolRun.create(root, id) : await CarpoolRun.open(root, "demo-001");
      if (action === "claim") { const journal = await run.claim("alice", repo); await journal.close(); }
      console.log(JSON.stringify({ ok: true, runId: run.runId }));
    } catch (error) { console.log(JSON.stringify({ ok: false, error: error.message })); }
  `;
  const child = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script, root, runId, barrier, repo, action], { cwd: repo, stdio: ["ignore", "pipe", "pipe"] });
  return new Promise<{ ok: boolean; runId?: string; error?: string }>((resolve, reject) => {
    let stdout = "", stderr = "";
    const timeout = setTimeout(() => { child.kill("SIGKILL"); reject(new Error("Local test worker timed out.")); }, 10_000);
    child.stdout.on("data", data => { stdout += String(data); });
    child.stderr.on("data", data => { stderr += String(data); });
    child.on("error", error => { clearTimeout(timeout); reject(error); });
    child.on("close", code => {
      clearTimeout(timeout);
      if (code !== 0) return reject(new Error(`Local test worker failed: ${stderr}`));
      try { resolve(JSON.parse(stdout.trim())); } catch (error) { reject(error); }
    });
  });
}

async function releaseWorkers(barrier: string, ids: string[]) {
  const deadline = Date.now() + 5_000;
  while (!(await Promise.all(ids.map(async id => {
    try { await stat(`${barrier}.${id}.ready`); return true; } catch { return false; }
  }))).every(Boolean)) {
    assert.ok(Date.now() < deadline, "Workers should reach the local barrier.");
    await delay(10);
  }
  await writeFile(barrier, "start");
}

test("separate processes cannot create competing active runs", async () => fixture(async root => {
  const runs = join(root, "runs"), barrier = join(root, "start");
  const pending = [worker(runs, "demo-001", "create", barrier), worker(runs, "demo-002", "create", barrier)];
  await releaseWorkers(barrier, ["demo-001", "demo-002"]);
  const results = await Promise.all(pending);
  assert.equal(results.filter(result => result.ok).length, 1);
  const winner = results.find(result => result.ok)!;
  assert.deepEqual(JSON.parse(await readFile(join(runs, "active-run.json"), "utf8")), { version: 1, runId: winner.runId });
  assert.equal((await readdir(runs)).filter(name => name.startsWith("demo-")).length, 1);
  assert.equal((await CarpoolRun.open(runs, winner.runId!)).runId, winner.runId);
}));

test("only two completed roles unlock a new ID, preserving previous runs", async () => fixture(async root => {
  const first = await CarpoolRun.create(root, "demo-001");
  await assert.rejects(() => CarpoolRun.create(root, "demo-002"), /incomplete/);
  await first.publish("alice.complete.json", { complete: true });
  await assert.rejects(() => CarpoolRun.create(root, "demo-002"), /incomplete/);
  await first.publish("bob.complete.json", { complete: true });
  await assert.rejects(() => CarpoolRun.create(root, "demo-001"), /already exists/);
  const second = await CarpoolRun.create(root, "demo-002");
  assert.equal(second.runId, "demo-002");
  assert.deepEqual(await (await CarpoolRun.open(root, "demo-001")).read("alice.complete.json"), { complete: true });
  await assert.rejects(() => CarpoolRun.create(root, "demo-003"), /incomplete/);
}));

test("separate processes claim a role once; closing does not permit rerunning it", async () => fixture(async root => {
  const runs = join(root, "runs"), barrier = join(root, "start");
  const run = await CarpoolRun.create(runs, "demo-001");
  const pending = [worker(runs, "worker-a", "claim", barrier), worker(runs, "worker-b", "claim", barrier)];
  await releaseWorkers(barrier, ["worker-a", "worker-b"]);
  const results = await Promise.all(pending);
  assert.equal(results.filter(result => result.ok).length, 1);
  await assert.rejects(() => run.claim("alice", repo), /already exists/);
  const journal = await run.claim("bob", repo);
  await journal.record({ event: "before_submission", resource: "example" });
  await journal.close();
  assert.match(await readFile(join(run.directory, "bob.jsonl"), "utf8"), /before_submission/);
  for (const name of ["alice.jsonl", "bob.jsonl", "manifest.json"])
    assert.equal((await stat(join(run.directory, name))).mode & 0o777, 0o600);
}));

test("JSON publication replaces complete documents atomically and preserves private modes", async () => fixture(async root => {
  const run = await CarpoolRun.create(root, "demo-001");
  const name = "alice-usevouch-price.result.json";
  await run.publish(name, { sequence: 0, data: "old" });
  let writing = true;
  const writer = (async () => {
    try { for (let sequence = 1; sequence <= 12; sequence++) await run.publish(name, { sequence, data: "new".repeat(1_000) }); }
    finally { writing = false; }
  })();
  while (writing) {
    const value = await run.read<{ sequence: number; data: string }>(name);
    assert.ok(value && Number.isInteger(value.sequence) && typeof value.data === "string");
  }
  await writer;
  assert.equal((await run.read<{ sequence: number }>(name))?.sequence, 12);
  assert.equal((await stat(join(run.directory, name))).mode & 0o777, 0o600);
  assert.ok(!(await readdir(run.directory)).some(file => file.endsWith(".tmp")));
  await assert.rejects(() => run.publish(name, undefined), /undefined/);
  await assert.rejects(() => run.publish("manifest.json", {}), /immutable/);
}));

test("wait returns ready handoffs, fails on peer failure even if ready, and times out", async () => fixture(async root => {
  const run = await CarpoolRun.create(root, "demo-001");
  const pending = run.wait<{ purchaseId: string }>("alice-price.result.json", "alice", 2_000);
  await delay(20);
  await run.publish("alice-price.result.json", { purchaseId: "purchase-1" });
  assert.deepEqual(await pending, { purchaseId: "purchase-1" });
  await assert.rejects(() => run.wait("bob.identity.json", "bob", 10), /Timed out/);
  await run.publish("alice.failed.json", { error: "failed before completing" });
  await assert.rejects(() => run.wait("alice-price.result.json", "alice", 1_000), /alice worker failed/);
  await assert.rejects(() => run.claim("alice", repo), /already finished or failed/);
  await assert.rejects(() => run.wait("bob.identity.json", "bob", Number.NaN), /Invalid wait/);
  const waiting = assert.rejects(() => run.wait("bob.identity.json", "bob", 2_000), /bob worker failed/);
  await delay(20);
  await run.publish("bob.failed.json", { error: "worker stopped" });
  await waiting;
}));

test("an orphaned manifest can be inspected but cannot claim a role without its active marker", async () => fixture(async root => {
  const orphan = await CarpoolRun.create(root, "demo-001");
  await rm(join(root, "active-run.json"));
  const reopened = await CarpoolRun.open(root, "demo-001");
  assert.equal((await reopened.status()).manifest.runId, "demo-001");
  await assert.rejects(() => reopened.claim("alice", repo), /Only the active run/);
  const active = await CarpoolRun.create(root, "demo-002");
  await assert.rejects(() => orphan.claim("bob", repo), /Only the active run/);
  const journal = await active.claim("alice", repo);
  await journal.close();
  assert.ok(!(await readdir(orphan.directory)).some(file => file.endsWith(".jsonl")));
}));

test("read reports only missing files as undefined, and does not suppress invalid JSON", async () => fixture(async root => {
  const run = await CarpoolRun.create(root, "demo-001");
  assert.equal(await run.read("absent.json"), undefined);
  await writeFile(join(run.directory, "broken.json"), "{");
  await assert.rejects(() => run.read("broken.json"), SyntaxError);
  await mkdir(join(run.directory, "directory.json"));
  await assert.rejects(() => run.read("directory.json"), /regular JSON/);
  const external = join(root, "external.json");
  await writeFile(external, "{}");
  await symlink(external, join(run.directory, "linked.json"));
  await assert.rejects(() => run.read("linked.json"));
}));

test("unsafe names, linked runs, missing or mismatched manifests never open or create runs", async () => fixture(async root => {
  for (const id of ["../outside", "demo/other", "demo\\other", ".", "", "UPPER", "x".repeat(65)]) {
    await assert.rejects(() => CarpoolRun.create(join(root, "unused"), id), /Invalid run ID/);
    await assert.rejects(() => CarpoolRun.open(root, id), /Invalid run ID/);
  }
  assert.deepEqual(await readdir(root), []);
  await assert.rejects(() => CarpoolRun.open(root, "missing"));
  assert.deepEqual(await readdir(root), []);
  const run = await CarpoolRun.create(root, "demo-001");
  for (const name of ["../outside.json", "/outside.json", "x/y.json", "x\\y.json", "a..b.json", ".hidden.json", "name", "alice.jsonl"]) {
    await assert.rejects(() => run.publish(name, {}), /Invalid handoff/);
    await assert.rejects(() => run.read(name), /Invalid handoff/);
    await assert.rejects(() => run.wait(name, "alice", 0), /Invalid handoff/);
  }
  await symlink(run.directory, join(root, "linked"));
  await assert.rejects(() => CarpoolRun.open(root, "linked"), /not a symbolic link/);
  await writeFile(join(run.directory, "manifest.json"), JSON.stringify({ version: 1, runId: "wrong", createdAt: new Date().toISOString() }));
  await assert.rejects(() => CarpoolRun.open(root, "demo-001"), /does not match/);
}));

test("status exposes only safe metadata and filenames, never handoff or failure contents", async () => fixture(async root => {
  const run = await CarpoolRun.create(root, "demo-001");
  const journal = await run.claim("alice", repo);
  await journal.close();
  await run.publish("alice.complete.json", { neverReturn: "private-payload" });
  await run.publish("bob.failed.json", { neverReturn: "private-error" });
  await run.publish("alice-price.result.json", { neverReturn: "private-result" });
  await run.publish("bob.summary.json", { neverReturn: "private-summary" });
  const status = await run.status();
  assert.deepEqual(status.roles, { alice: { claimed: true, complete: true, failed: false }, bob: { claimed: false, complete: false, failed: true } });
  assert.deepEqual(status.summaries, ["alice-price.result.json", "bob.summary.json"]);
  assert.ok(!JSON.stringify(status).includes("private-"));
  await run.publish("bob.complete.json", {});
  await assert.rejects(() => CarpoolRun.create(root, "demo-002"), /failed/);
}));

test("a stale creation lock and a corrupt active marker fail closed without deleting history", async () => fixture(async root => {
  await mkdir(join(root, ".create.lock"));
  await assert.rejects(() => CarpoolRun.create(root, "demo-001"), /creation lock/);
  assert.equal((await stat(join(root, ".create.lock"))).isDirectory(), true);
  await rm(join(root, ".create.lock"), { recursive: true });
  await writeFile(join(root, "active-run.json"), "{");
  await assert.rejects(() => CarpoolRun.create(root, "demo-001"), SyntaxError);
  assert.deepEqual(await readdir(root), ["active-run.json"]);
  await writeFile(join(root, "active-run.json"), JSON.stringify({ version: 1, runId: "../outside" }));
  await assert.rejects(() => CarpoolRun.create(root, "demo-001"), /Invalid run ID/);
}));
