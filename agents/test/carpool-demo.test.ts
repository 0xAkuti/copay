import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import type { CoPayResult } from "@copay/sdk";
import { RESOURCES, runRole, summarize, type Identity, type Role } from "../src/carpool-demo.ts";
import { ActivityTransport, ASSET, GATEWAY, NETWORK, type Step } from "../src/mainnet-activity-guards.ts";

type Options = Parameters<typeof runRole>[0];
const identities: Record<Role, Identity> = {
  alice: { role: "alice", accountId: "0.0.1001", address: `0x${"a".repeat(40)}` },
  bob: { role: "bob", accountId: "0.0.1002", address: `0x${"b".repeat(40)}` },
};
const payTo = "0.0.1234";
const purchaseId = (id: string) => `0x${id === RESOURCES[0]!.id ? "1".repeat(64) : "2".repeat(64)}`;
const dataFor = (id: string) => ({ resource: id, answer: "same acquired response" });

function memoryRun() {
  const files = new Map<string, unknown>();
  const waiting = new Map<string, Array<(value: unknown) => void>>();
  const run: Options["run"] = {
    runId: "offline-demo", directory: "/tmp/offline-demo",
    async publish(name, value) {
      assert.equal(files.has(name), false, `duplicate publication: ${name}`);
      files.set(name, value);
      for (const resolve of waiting.get(name) ?? []) resolve(value);
      waiting.delete(name);
    },
    async wait<T>(name: string): Promise<T> {
      if (files.has(name)) return files.get(name) as T;
      return new Promise<T>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error(`Missing mocked handoff ${name}`)), 1000);
        const finish = (value: unknown) => { clearTimeout(timeout); resolve(value as T); };
        waiting.set(name, [...(waiting.get(name) ?? []), finish]);
      });
    },
  };
  return { run, files };
}

function handoff(role: Role, id = RESOURCES[0]!.id) {
  const resource = RESOURCES.find(item => item.id === id)!;
  return {
    ...identities[role], at: new Date().toISOString(), runId: "offline-demo", gateway: GATEWAY,
    network: NETWORK, resource: id, params: resource.params, decision: role === "alice" ? "BUY_NOW" : "HIT",
    purchaseId: purchaseId(id),
    dataHash: createHash("sha256").update(JSON.stringify(dataFor(id))).digest("hex"),
  };
}

function worker(role: Role, run: Options["run"], config: {
  allCredits?: boolean;
  quotePurchaseId?: string;
  mutateResult?: (result: CoPayResult, expected: Step["expected"]) => void;
} = {}) {
  const events: Record<string, unknown>[] = [];
  const emitted: Array<{ stage: string; data: Record<string, unknown> }> = [];
  const fetches: Array<{ id: string; expected: Step["expected"] }> = [];
  const sends: boolean[] = [];
  const quotes: string[] = [];
  let current: CoPayResult;
  let activeId = "";
  let cashMicros = "0";
  const record = async (entry: Record<string, unknown>) => { events.push(entry); };
  const transport = new ActivityTransport(payTo, record, async (input) => {
    const signed = new Request(input).headers.has("payment-signature");
    sends.push(signed);
    if (!signed && cashMicros !== "0" && current.receipt?.decision !== "OWNED") {
      return Response.json({
        accepts: [{ scheme: "exact", network: NETWORK, asset: ASSET, amount: cashMicros, payTo }],
        extensions: { copay: { decisions: { hedera: { decision: current.receipt!.decision, purchase: { id: purchaseId(activeId) } } } } },
      }, { status: 402 });
    }
    return Response.json(current.data);
  }, 2);
  const client: Options["client"] = {
    async quote(id, _params, opts) {
      quotes.push(id);
      const decision = opts?.maxPriceUsd === "0" ? "OWNED" : role === "alice" ? "BUY_NOW" : "HIT";
      return { rails: [{ rail: "hedera", network: NETWORK, decision, quote: { total: "12000" }, purchase: { id: config.quotePurchaseId ?? purchaseId(id) } }] };
    },
    async fetch<T>(id: string, params: Record<string, string> = {}, opts = {}): Promise<CoPayResult<T>> {
      const options = opts as { maxPriceUsd?: string; maxAgeSeconds?: number };
      const expected = options.maxPriceUsd === "0" ? "OWNED" : role === "alice" ? "BUY_NOW" : "HIT";
      fetches.push({ id, expected });
      activeId = id;
      const price = expected === "OWNED" ? "0" : role === "alice" ? "0.012" : "0.007";
      const credits = expected === "OWNED" ? "0" : config.allCredits ? price : role === "alice" ? "0.002" : "0.001";
      cashMicros = expected === "OWNED" || config.allCredits ? "0" : role === "alice" ? "10000" : "6000";
      current = {
        ok: true, status: 200, data: dataFor(id), summary: expected,
        receipt: { decision: expected, rail: "hedera", purchaseId: purchaseId(id), ageSeconds: 1, consumers: expected === "BUY_NOW" ? 1 : 2, paidUsd: price, creditUsedUsd: credits },
        ...(cashMicros === "0" ? {} : { payment: { success: true, network: NETWORK, transaction: `${identities[role].accountId}@123.456` } }),
      };
      config.mutateResult?.(current, expected);
      const headers = { "copay-rail": "hedera", "copay-max-wait": "0", "copay-max-age": String(options.maxAgeSeconds), "copay-max-price": options.maxPriceUsd! };
      const url = `${GATEWAY}/v1/r/${id}?${new URLSearchParams(params)}`;
      const initial = await transport.fetch(url, { headers });
      if (initial.status === 402) {
        const payload = Buffer.from(JSON.stringify({ accepted: { amount: cashMicros, network: NETWORK, asset: ASSET, scheme: "exact", payTo } })).toString("base64");
        await transport.fetch(url, { headers: { ...headers, "payment-signature": payload } });
      }
      return current as CoPayResult<T>;
    },
    async account() { return { agent: identities[role].address, creditsUsd: { hedera: "0.006" }, history: [] }; },
  };
  return {
    events, emitted, fetches, sends, quotes,
    start: () => runRole({ role, identity: identities[role], peer: identities[role === "alice" ? "bob" : "alice"], client, run, transport, record, emit: (stage, data) => emitted.push({ stage, data }), waitMs: 1000 }),
  };
}

test("two concurrent roles share both responses, preserve cash/credits, and reread for free", async () => {
  const { run, files } = memoryRun();
  const alice = worker("alice", run);
  const bob = worker("bob", run);
  const [a, b] = await Promise.all([alice.start(), bob.start()]);
  assert.equal(a.cashPaidUsd, "0.02");
  assert.equal(a.creditUsedUsd, "0.004");
  assert.equal(b.cashPaidUsd, "0.012");
  assert.equal(b.creditUsedUsd, "0.002");
  assert.deepEqual(alice.fetches.map(item => item.expected), ["BUY_NOW", "OWNED", "BUY_NOW", "OWNED"]);
  assert.deepEqual(bob.fetches.map(item => item.expected), ["HIT", "HIT"]);
  assert.equal(alice.sends.filter(Boolean).length, 2);
  assert.equal(bob.sends.filter(Boolean).length, 2);
  assert.ok(files.has("alice.complete.json") && files.has("bob.complete.json"));
  for (const resource of RESOURCES) {
    const first = files.get(`alice-${resource.id}.result.json`) as Record<string, unknown>;
    const reused = files.get(`bob-${resource.id}.result.json`) as Record<string, unknown>;
    const owned = files.get(`alice-${resource.id}.owned.json`) as Record<string, unknown>;
    assert.equal(first.purchaseId, reused.purchaseId);
    assert.deepEqual(first.data, reused.data);
    assert.equal(first.dataHash, reused.dataHash);
    assert.equal(owned.cashPaidUsd, "0");
    assert.equal(owned.transaction, undefined);
  }
});

test("fully credit-covered requests use no signed payments but still complete matching handoffs", async () => {
  const { run } = memoryRun();
  const alice = worker("alice", run, { allCredits: true });
  const bob = worker("bob", run, { allCredits: true });
  const [a, b] = await Promise.all([alice.start(), bob.start()]);
  assert.equal(a.cashPaidUsd, "0");
  assert.equal(b.cashPaidUsd, "0");
  assert.equal(a.creditUsedUsd, "0.024");
  assert.equal(b.creditUsedUsd, "0.014");
  assert.equal([...alice.sends, ...bob.sends].some(Boolean), false);
});

test("Bob rejects another run's handoff before quoting or requesting data", async () => {
  const { run } = memoryRun();
  await run.publish(`alice-${RESOURCES[0]!.id}.result.json`, { ...handoff("alice"), runId: "other-run" });
  const bob = worker("bob", run);
  await assert.rejects(bob.start(), /Peer receipt does not match/);
  assert.equal(bob.quotes.length, 0);
  assert.equal(bob.sends.length, 0);
});

test("Bob rejects a quote for another purchase before any resource request", async () => {
  const { run } = memoryRun();
  await run.publish(`alice-${RESOURCES[0]!.id}.result.json`, handoff("alice"));
  const bob = worker("bob", run, { quotePurchaseId: `0x${"f".repeat(64)}` });
  await assert.rejects(bob.start(), /quote no longer refers/);
  assert.equal(bob.fetches.length, 0);
  assert.equal(bob.sends.length, 0);
});

test("a different returned purchase retains payment evidence, stops, and publishes no success", async () => {
  const { run, files } = memoryRun();
  await run.publish(`alice-${RESOURCES[0]!.id}.result.json`, handoff("alice"));
  const bob = worker("bob", run, { mutateResult: result => { result.receipt!.purchaseId = `0x${"f".repeat(64)}`; } });
  await assert.rejects(bob.start(), /Response changed during the request/);
  assert.equal(bob.sends.filter(Boolean).length, 1);
  assert.ok(bob.events.some(entry => entry.event === "result" && entry.purchaseId === `0x${"f".repeat(64)}`));
  assert.equal(files.has(`bob-${RESOURCES[0]!.id}.result.json`), false);
  assert.equal(files.has("bob.complete.json"), false);
});

test("an OWNED response claiming a nonzero price stops without making another payment", async () => {
  const { run, files } = memoryRun();
  await run.publish(`bob-${RESOURCES[0]!.id}.result.json`, handoff("bob"));
  const alice = worker("alice", run, { mutateResult: (result, expected) => { if (expected === "OWNED") result.receipt!.paidUsd = "0.001"; } });
  await assert.rejects(alice.start(), /Free reuse check failed/);
  assert.equal(alice.sends.filter(Boolean).length, 1);
  assert.ok(alice.events.some(entry => entry.event === "owned" && entry.priceUsd === "0.001"));
  assert.equal(files.has(`alice-${RESOURCES[0]!.id}.owned.json`), false);
  assert.equal(files.has("alice.complete.json"), false);
});

test("a malformed receipt retains its transaction before amount parsing fails", async () => {
  const { run, files } = memoryRun();
  await run.publish(`alice-${RESOURCES[0]!.id}.result.json`, handoff("alice"));
  const bob = worker("bob", run, { mutateResult: result => { result.receipt!.paidUsd = "invalid"; } });
  await assert.rejects(bob.start(), /Invalid USD amount/);
  assert.equal(bob.sends.filter(Boolean).length, 1);
  const evidence = bob.events.find(entry => entry.event === "response");
  assert.equal(evidence?.transaction, `${identities.bob.accountId}@123.456`);
  assert.equal(evidence?.paidUsd, "invalid");
  assert.equal(evidence?.paymentSuccess, true);
  assert.equal(evidence?.paymentNetwork, NETWORK);
  assert.equal(files.has(`bob-${RESOURCES[0]!.id}.result.json`), false);
});

test("Bob rejects changed response data even when the purchase ID still matches", async () => {
  const { run, files } = memoryRun();
  await run.publish(`alice-${RESOURCES[0]!.id}.result.json`, handoff("alice"));
  const bob = worker("bob", run, { mutateResult: result => { result.data = { answer: "different response" }; } });
  await assert.rejects(bob.start(), /Response changed during the request/);
  assert.equal(bob.fetches.length, 1);
  assert.ok(bob.events.some(entry => entry.event === "result" && entry.transaction));
  assert.equal(files.has(`bob-${RESOURCES[0]!.id}.result.json`), false);
});

test("receipt amounts keep exact six-decimal precision", () => {
  const result: CoPayResult = { ok: true, status: 200, data: {}, summary: "HIT", receipt: { decision: "HIT", rail: "hedera", purchaseId: purchaseId(RESOURCES[0]!.id), ageSeconds: 1, consumers: 2, paidUsd: "0.000003", creditUsedUsd: "0.000002" } };
  assert.equal(summarize(result).cashPaidUsd, "0.000001");
});

test("cash accounting uses the signed transfer amount when the final price falls", () => {
  const result: CoPayResult = { ok: true, status: 200, data: {}, summary: "HIT", receipt: { decision: "HIT", rail: "hedera", purchaseId: purchaseId(RESOURCES[0]!.id), ageSeconds: 1, consumers: 3, paidUsd: "0.004", creditUsedUsd: "0.001" } };
  const receipt = summarize(result, 6000n);
  assert.equal(receipt.priceUsd, "0.004");
  assert.equal(receipt.creditUsedUsd, "0.001");
  assert.equal(receipt.cashPaidUsd, "0.006");
});
