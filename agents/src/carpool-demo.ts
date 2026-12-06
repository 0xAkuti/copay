import { createHash } from "node:crypto";
import type { CoPay, CoPayResult } from "@copay/sdk";
import type { CarpoolRun } from "./carpool-run.ts";
import { ActivityTransport, GATEWAY, NETWORK, PER_CALL, PER_CALL_USD, confirmSettlement, ensure, object, usdMicros, type Step } from "./mainnet-activity-guards.ts";

export const RESOURCES: Array<{ id: string; params: Record<string, string> }> = [
  { id: "usevouch-price", params: { pair: "HBAR-USDC" } },
  { id: "coingecko-onchain-token-price", params: { addresses: "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2", network: "eth" } },
];
export type Role = "alice" | "bob";
export type Identity = { role: Role; accountId: string; address: string };
type Client = Pick<CoPay, "quote" | "fetch" | "account">;
type Run = Pick<CarpoolRun, "runId" | "directory" | "publish" | "wait">;
type RecordEvent = (entry: Record<string, unknown>) => Promise<void>;
type Emit = (stage: string, data: Record<string, unknown>) => void;

export function money(micros: bigint) {
  return `${micros / 1_000_000n}.${String(micros % 1_000_000n).padStart(6, "0")}`.replace(/\.?0+$/, "");
}

export function checkQuote(value: unknown, expected: Step["expected"], purchaseId?: string) {
  const rails = object(value).rails;
  ensure(Array.isArray(rails) && rails.length === 1, "Quote must contain one mainnet rail.");
  const quote = object(rails[0]);
  ensure(quote.rail === "hedera" && quote.network === NETWORK && quote.decision === expected, `Expected ${expected} on Hedera mainnet; no fallback purchase is allowed.`);
  if (expected !== "OWNED") {
    const total = object(quote.quote).total;
    ensure(typeof total === "string" && /^\d+$/.test(total) && BigInt(total) <= PER_CALL, "Quote exceeds the $0.02 per-call cap.");
  }
  if (expected === "HIT") ensure(object(quote.purchase).id === purchaseId, "Bob's quote no longer refers to Alice's purchase.");
  return quote;
}

export function summarize(result: CoPayResult, cashPaidMicros?: bigint) {
  const priceUsd = result.receipt?.paidUsd ?? "0";
  const creditUsedUsd = result.receipt?.creditUsedUsd ?? "0";
  const price = usdMicros(priceUsd);
  const credits = usdMicros(creditUsedUsd);
  ensure(credits <= price, "Receipt credits exceed its price; reconcile before continuing.");
  const transaction = result.payment?.transaction ?? result.receipt?.tx;
  return {
    status: result.status, decision: result.receipt?.decision, purchaseId: result.receipt?.purchaseId,
    priceUsd, creditUsedUsd, cashPaidUsd: money(cashPaidMicros ?? (price - credits)), transaction,
    explorer: transaction ? `https://hashscan.io/mainnet/transaction/${encodeURIComponent(transaction)}` : undefined,
    dataHash: createHash("sha256").update(JSON.stringify(result.data) ?? "null").digest("hex"),
  };
}

function responseEvidence(result: CoPayResult) {
  return { status: result.status, decision: result.receipt?.decision, purchaseId: result.receipt?.purchaseId,
    paidUsd: result.receipt?.paidUsd, creditUsedUsd: result.receipt?.creditUsedUsd,
    transaction: result.payment?.transaction ?? result.receipt?.tx, paymentSuccess: result.payment?.success, paymentNetwork: result.payment?.network };
}

function checkHandoff(value: unknown, runId: string, identity: Identity, resource: typeof RESOURCES[number]) {
  const handoff = object(value);
  ensure(handoff.runId === runId && handoff.role === identity.role && handoff.accountId === identity.accountId &&
    handoff.address === identity.address && handoff.gateway === GATEWAY && handoff.network === NETWORK &&
    handoff.resource === resource.id && JSON.stringify(handoff.params) === JSON.stringify(resource.params), "Peer receipt does not match this run, wallet, or request.");
  ensure(handoff.decision === (identity.role === "alice" ? "BUY_NOW" : "HIT"), "Unexpected peer purchase decision.");
  ensure(typeof handoff.purchaseId === "string" && /^0x[\da-f]{64}$/i.test(handoff.purchaseId), "Missing peer purchase ID.");
  ensure(typeof handoff.dataHash === "string" && /^[\da-f]{64}$/.test(handoff.dataHash), "Missing peer response hash.");
  const age = Date.now() - Date.parse(String(handoff.at));
  ensure(Number.isFinite(age) && age >= -5_000 && age < 540_000, "Peer response is too old for the ten-minute reuse window.");
  return { purchaseId: handoff.purchaseId, dataHash: handoff.dataHash };
}

/** Each role runs in its own process. Only validated receipts are published to its peer. */
export async function runRole(o: { role: Role; identity: Identity; peer: Identity; client: Client; run: Run; transport: ActivityTransport; record: RecordEvent; emit: Emit; waitMs?: number }) {
  const { role, identity, peer, client, run, transport, record, emit } = o;
  ensure(role === identity.role && peer.role !== role && identity.accountId !== peer.accountId && identity.address.toLowerCase() !== peer.address.toLowerCase(), "Alice and Bob must be different wallets.");
  const receipts: ReturnType<typeof summarize>[] = [];
  for (const resource of RESOURCES) {
    let shared: { purchaseId: string; dataHash: string } | undefined;
    if (role === "bob") {
      emit("waiting", { for: `Alice to buy ${resource.id}`, runId: run.runId });
      shared = checkHandoff(await run.wait(`alice-${resource.id}.result.json`, "alice", o.waitMs), run.runId, peer, resource);
    }
    const expected = role === "alice" ? "BUY_NOW" : "HIT";
    const opts = { maxAgeSeconds: role === "alice" ? 0 : 600, maxPriceUsd: PER_CALL_USD };
    checkQuote(await client.quote(resource.id, resource.params, opts), expected, shared?.purchaseId);
    const step: Step = { id: `${resource.id}:${expected}`, url: `${GATEWAY}/v1/r/${resource.id}?${new URLSearchParams(resource.params)}`, expected, maxAge: opts.maxAgeSeconds, buyer: role, purchaseId: shared?.purchaseId };
    await transport.begin(step);
    const result = await client.fetch(resource.id, resource.params, opts);
    // Retain evidence before assertions: a mismatch may already have settled a payment.
    await record({ event: "response", resource: resource.id, ...responseEvidence(result) });
    const receipt = summarize(result, transport.paymentAtomic);
    await record({ event: "result", resource: resource.id, ...receipt });
    emit("receipt", { resource: resource.id, role, ...receipt });
    ensure(result.ok && result.receipt?.rail === "hedera" && receipt.decision === expected && receipt.purchaseId, "Unexpected receipt; stop and reconcile without repeating the request.");
    ensure(usdMicros(receipt.priceUsd) <= PER_CALL, "Receipt exceeds the price cap.");
    confirmSettlement(result.payment, transport.paymentSubmitted);
    if (usdMicros(receipt.cashPaidUsd) > 0n) confirmSettlement(result.payment, true);
    ensure(transport.paymentSubmitted || usdMicros(receipt.priceUsd) === usdMicros(receipt.creditUsedUsd), "Cash receipt has no matching signed payment; reconcile before continuing.");
    if (shared) ensure(receipt.purchaseId === shared.purchaseId && receipt.dataHash === shared.dataHash, "Response changed during the request. Payment may have settled; inspect the journal and do not retry.");
    transport.end();
    receipts.push(receipt);
    const output = { at: new Date().toISOString(), runId: run.runId, gateway: GATEWAY, network: NETWORK, ...identity, resource: resource.id, params: resource.params, ...receipt, data: result.data };
    await run.publish(`${role}-${resource.id}.result.json`, output);
    emit("data", { resource: resource.id, preview: JSON.stringify(result.data)?.slice(0, 1200), fullResponse: `${run.directory}/${role}-${resource.id}.result.json` });

    if (role === "alice") {
      emit("waiting", { for: `Bob to reuse ${resource.id}`, runId: run.runId });
      const joined = checkHandoff(await run.wait(`bob-${resource.id}.result.json`, "bob", o.waitMs), run.runId, peer, resource);
      ensure(joined.purchaseId === receipt.purchaseId && joined.dataHash === receipt.dataHash, "Bob did not receive the same purchase.");
      const ownedOpts = { maxAgeSeconds: 600, maxPriceUsd: "0" };
      checkQuote(await client.quote(resource.id, resource.params, ownedOpts), "OWNED");
      await transport.begin({ ...step, id: `${resource.id}:OWNED`, expected: "OWNED", maxAge: 600 });
      const owned = await client.fetch(resource.id, resource.params, ownedOpts);
      await record({ event: "response", resource: resource.id, ...responseEvidence(owned) });
      const ownedReceipt = summarize(owned, transport.paymentAtomic);
      await record({ event: "owned", resource: resource.id, ...ownedReceipt });
      ensure(owned.ok && owned.receipt?.rail === "hedera" && ownedReceipt.decision === "OWNED" && ownedReceipt.priceUsd === "0" &&
        ownedReceipt.purchaseId === receipt.purchaseId && ownedReceipt.dataHash === receipt.dataHash && !transport.paymentSubmitted, "Free reuse check failed; no further requests will be made.");
      transport.end();
      await run.publish(`alice-${resource.id}.owned.json`, ownedReceipt);
      emit("owned", { resource: resource.id, ...ownedReceipt });
    }
  }
  const account = await client.account();
  const summary = { runId: run.runId, ...identity, cashPaidUsd: money(receipts.reduce((sum, r) => sum + usdMicros(r.cashPaidUsd), 0n)), creditUsedUsd: money(receipts.reduce((sum, r) => sum + usdMicros(r.creditUsedUsd), 0n)), creditsUsd: account.creditsUsd, receipts,
    dashboard: "https://copay.akuti.xyz/catalog/activity?network=mainnet" };
  await record({ event: "complete", ...summary });
  await run.publish(`${role}.summary.json`, summary);
  await run.publish(`${role}.complete.json`, { at: new Date().toISOString(), runId: run.runId, role });
  emit("complete", summary);
  return summary;
}
