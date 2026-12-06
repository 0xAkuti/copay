import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ActivityTransport, ASSET, GATEWAY, NETWORK, RunJournal, confirmSettlement, mainnetRail, usdMicros, type Step } from "../src/mainnet-activity-guards.ts";

const payTo = "0.0.1234";
const step = (id = "a", expected: Step["expected"] = "BUY_NOW"): Step => ({ id, url: `${GATEWAY}/v1/r/example?pair=HBAR-USDC`, expected, maxAge: expected === "BUY_NOW" ? 0 : 600, buyer: "ALICE" });
function headers(s: Step, paid = false) {
  const payload = Buffer.from(JSON.stringify({ accepted: { scheme: "exact", network: NETWORK, asset: ASSET, amount: "20000", payTo } })).toString("base64");
  return { "CoPay-Rail": "hedera", "CoPay-Max-Wait": "0", "CoPay-Max-Age": String(s.maxAge), "CoPay-Max-Price": s.expected === "OWNED" ? "0" : "0.02", ...(paid ? { "payment-signature": payload } : {}) };
}
function offer(overrides: Record<string, unknown> = {}, expected: Step["expected"] = "BUY_NOW") {
  return { accepts: [{ scheme: "exact", network: NETWORK, asset: ASSET, amount: "20000", payTo, ...overrides }], extensions: { copay: { decisions: { hedera: { decision: expected } } } } };
}

test("only native USDC on the one mainnet Hedera rail is accepted", () => {
  const rail = { id: "hedera", network: NETWORK, asset: ASSET, token: "USDC", payTo };
  assert.equal(mainnetRail({ rails: [rail] }).payTo, payTo);
  for (const replacement of [{ network: "hedera:testnet" }, { asset: "0.0.429274" }, { id: "tachi" }, { token: "tUSD" }, { payTo: "0x1234" }])
    assert.throws(() => mainnetRail({ rails: [{ ...rail, ...replacement }] }));
  assert.throws(() => mainnetRail({ rails: [rail, rail] }));
  assert.equal(usdMicros("0.02"), 20_000n);
  for (const amount of ["0.0200001", "-1", "NaN", 0.02]) assert.throws(() => usdMicros(amount));
});

test("signed payments require a confirmed mainnet transaction even if the data response is 200", () => {
  assert.doesNotThrow(() => confirmSettlement(undefined, false));
  const payment = { success: true, network: NETWORK, transaction: "0.0.123@123.456" };
  assert.doesNotThrow(() => confirmSettlement(payment, true));
  for (const failed of [undefined, { ...payment, success: false }, { ...payment, network: "hedera:testnet" }, { ...payment, transaction: "" }])
    assert.throws(() => confirmSettlement(failed, true));
});

test("an exclusive durable journal blocks concurrent and later execution", async () => {
  const root = await mkdtemp(join(tmpdir(), "copay-mainnet-journal-"));
  try {
    const repo = join(root, "repo");
    await mkdir(repo);
    const path = join(root, "private", "run.jsonl");
    const journal = await RunJournal.create(path, repo);
    assert.equal((await stat(path)).mode & 0o777, 0o600);
    await journal.record({ event: "intent", step: "first" });
    assert.match(await readFile(path, "utf8"), /"event":"intent"/);
    await assert.rejects(() => RunJournal.create(path, repo), /already exists/);
    await journal.close();
    await assert.rejects(() => RunJournal.create(path, repo), /already exists/);
    await assert.rejects(() => RunJournal.create(join(repo, "unsafe.jsonl"), repo), /outside the repository/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("default transport cannot fetch a resource or submit payment without an intent", async () => {
  let calls = 0;
  const transport = new ActivityTransport(payTo, async () => {}, async () => { calls++; return Response.json({}); });
  await assert.rejects(() => transport.fetch(step().url, { headers: headers(step()) }), /no matching journaled intent/);
  await assert.rejects(() => transport.fetch(`${GATEWAY}/v1/stats`, { headers: { "payment-signature": "dummy" } }), /not permitted/);
  await assert.rejects(() => transport.fetch("https://copay-testnet.akuti.xyz/v1/stats"), /mainnet gateway/);
  await assert.rejects(() => transport.fetch(`${GATEWAY}/v1/onboard/hedera`, { method: "POST" }), /Only GET/);
  assert.equal(calls, 0);
});

test("intent and payment submission are journaled before transport; SDK retries are blocked", async () => {
  const events: string[] = [];
  const s = step();
  const transport = new ActivityTransport(payTo, async e => { events.push(`${e.event}:${e.payment ?? ""}`); }, async (_req, init) => {
    assert.equal(init?.redirect, "error");
    events.push("fetch");
    return events.filter(x => x === "fetch").length === 1 ? Response.json(offer(), { status: 402 }) : Response.json({ data: true });
  });
  await transport.begin(s);
  await transport.fetch(s.url, { headers: headers(s) });
  await transport.fetch(s.url, { headers: headers(s, true) });
  assert.equal(transport.paymentAtomic, 20_000n);
  await assert.rejects(() => transport.fetch(s.url, { headers: headers(s, true) }), /retries/);
  assert.deepEqual(events, ["intent:", "submitting:false", "fetch", "submitting:true", "fetch"]);
});

test("a failed journal flush or ambiguous network failure cannot cause an automatic retry", async () => {
  let calls = 0;
  const s = step();
  const blocked = new ActivityTransport(payTo, async () => { throw new Error("disk full"); }, async () => { calls++; return Response.json({}); });
  await assert.rejects(() => blocked.begin(s), /disk full/);
  await assert.rejects(() => blocked.fetch(s.url, { headers: headers(s) }));
  assert.equal(calls, 0);
  const ambiguous = new ActivityTransport(payTo, async () => {}, async () => { calls++; throw new Error("timeout"); });
  await ambiguous.begin(s);
  await assert.rejects(() => ambiguous.fetch(s.url, { headers: headers(s) }), /timeout/);
  await assert.rejects(() => ambiguous.fetch(s.url, { headers: headers(s) }), /retries/);
  assert.equal(calls, 1);
});

test("four reserved calls exhaust the $0.08 budget; OWNED cannot submit a payment", async () => {
  let sends = 0;
  const transport = new ActivityTransport(payTo, async () => {}, async () => { sends++; return Response.json({}); });
  for (let n = 0; n < 4; n++) { await transport.begin(step(String(n))); transport.end(); }
  await assert.rejects(() => transport.begin(step("fifth")), /budget exhausted/);
  const owned = step("owned", "OWNED");
  await transport.begin(owned);
  await transport.fetch(owned.url, { headers: headers(owned) });
  await assert.rejects(() => transport.fetch(owned.url, { headers: headers(owned, true) }), /paid OWNED/);
  assert.equal(sends, 1);
});

test("wrong asset, network, payee, cap, or changed decision is rejected before signing", async () => {
  for (const override of [{ asset: "0.0.429274" }, { network: "hedera:testnet" }, { payTo: "0.0.5678" }, { amount: "20001" }, { scheme: "copay-pledge" }]) {
    const transport = new ActivityTransport(payTo, async () => {}, async () => Response.json(offer(override), { status: 402 }));
    await transport.begin(step());
    await assert.rejects(() => transport.fetch(step().url, { headers: headers(step()) }));
  }
  const bob = step("bob", "HIT");
  const changed = new ActivityTransport(payTo, async () => {}, async () => Response.json(offer(), { status: 402 }));
  await changed.begin(bob);
  await assert.rejects(() => changed.fetch(bob.url, { headers: headers(bob) }), /Decision changed/);
});

test("Bob rejects another purchase or missing purchase metadata before returning a signing challenge", async () => {
  const purchaseId = `0x${"a".repeat(64)}`;
  const bob = { ...step("bob", "HIT"), purchaseId };
  for (const purchase of [undefined, { id: `0x${"b".repeat(64)}` }]) {
    let signed = 0;
    const transport = new ActivityTransport(payTo, async () => {}, async input => {
      if (new Request(input).headers.has("payment-signature")) signed++;
      const challenge = offer({}, "HIT");
      return Response.json({ ...challenge, extensions: { copay: { decisions: { hedera: { decision: "HIT", purchase } } } } }, { status: 402 });
    });
    await transport.begin(bob);
    await assert.rejects(() => transport.fetch(bob.url, { headers: headers(bob) }), /purchase|object/);
    assert.equal(signed, 0);
  }
  const accepted = new ActivityTransport(payTo, async () => {}, async () => Response.json({ ...offer({}, "HIT"), extensions: { copay: { decisions: { hedera: { decision: "HIT", purchase: { id: purchaseId } } } } } }, { status: 402 }));
  await accepted.begin(bob);
  assert.equal((await accepted.fetch(bob.url, { headers: headers(bob) })).status, 402);
});

test("a role's two-call cap also reserves credit-covered calls and does not block free owned checks", async () => {
  const transport = new ActivityTransport(payTo, async () => {}, async () => Response.json({}), 2);
  for (let n = 0; n < 2; n++) {
    const s = step(String(n));
    await transport.begin(s);
    await transport.fetch(s.url, { headers: headers(s) });
    transport.end();
  }
  await assert.rejects(() => transport.begin(step("third")), /budget exhausted/);
  const owned = step("owned", "OWNED");
  await transport.begin(owned);
  assert.equal((await transport.fetch(owned.url, { headers: headers(owned) })).status, 200);
  for (const cap of [0, 5, 1.5]) assert.throws(() => new ActivityTransport(payTo, async () => {}, fetch, cap));
});

test("the signed payment must match the validated native USDC offer", async () => {
  for (const changed of [{ amount: "20001" }, { payTo: "0.0.5678" }, { asset: "0.0.1" }]) {
    let calls = 0;
    const transport = new ActivityTransport(payTo, async () => {}, async () => { calls++; return Response.json(offer(), { status: 402 }); });
    const s = step();
    await transport.begin(s);
    await transport.fetch(s.url, { headers: headers(s) });
    const payload = Buffer.from(JSON.stringify({ accepted: { scheme: "exact", network: NETWORK, asset: ASSET, amount: "20000", payTo, ...changed } })).toString("base64");
    await assert.rejects(() => transport.fetch(s.url, { headers: { ...headers(s), "payment-signature": payload } }), /does not match/);
    assert.equal(calls, 1);
    assert.equal(transport.paymentAtomic, 0n);
  }
});
