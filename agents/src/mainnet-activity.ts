/**
 * Free preflight by default. Paid execution is once-only and capped at four $0.02 requests.
 * From the repo root (keys remain outside the repository):
 *   node --env-file=../.secrets/keys.env --import tsx agents/src/mainnet-activity.ts
 *   node --env-file=../.secrets/keys.env --import tsx agents/src/mainnet-activity.ts --execute --owned
 * An existing journal always blocks execution, including after a timeout or partial failure.
 * Never delete it to retry an uncertain payment: reconcile its mainnet receipts first.
 */
import { parseArgs } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";
import { CoPay, type CoPayResult } from "@copay/sdk";
import { createPayer } from "@copay/sdk/payers";
import { privateKeyToAccount } from "viem/accounts";
import { createPublicClient, http, type Hex, type PublicClient } from "viem";
import { mainnet } from "viem/chains";
import { ActivityError, ActivityTransport, ASSET, GATEWAY, NETWORK, PER_CALL, PER_CALL_USD, RunJournal, confirmSettlement, ensure, mainnetRail, object, usdMicros, type Step } from "./mainnet-activity-guards.ts";

const RESOURCES: Array<{ id: string; params: Record<string, string> }> = [
  { id: "usevouch-price", params: { pair: "HBAR-USDC" } },
  { id: "coingecko-onchain-token-price", params: { addresses: "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2", network: "eth" } },
];
const NAMES = ["MAINNET_DEMO_ALICE", "MAINNET_DEMO_BOB"] as const;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const JOURNAL = fileURLToPath(new URL("../../../.secrets/mainnet-activity.jsonl", import.meta.url));
const MIRROR = "https://mainnet.mirrornode.hedera.com";

async function json(url: string) {
  const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(20_000), cache: "no-store" });
  ensure(res.ok, "A free preflight request failed.");
  return res.json() as Promise<unknown>;
}
function gatewayMatches(url: string) { ensure(url.replace(/\/$/, "") === GATEWAY, "ENS does not resolve to the expected mainnet gateway."); }
function output(stage: string, data: Record<string, unknown>) { console.log(JSON.stringify({ stage, ...data })); }
function statsSummary(value: unknown) {
  const stats = object(value);
  return { purchases: stats.purchases, consumers: stats.consumers, savingsUsd: stats.savingsUsd, rails: stats.rails };
}
function decision(value: unknown) {
  const rails = object(value).rails;
  ensure(Array.isArray(rails) && rails.length === 1, "Quote has unexpected rails.");
  const quoted = object(rails[0]);
  ensure(quoted.rail === "hedera" && quoted.network === NETWORK, "Quote is not for Hedera mainnet.");
  return quoted;
}
function summarize(result: CoPayResult) {
  const r = result.receipt;
  return { status: result.status, decision: r?.decision, purchaseId: r?.purchaseId, paidUsd: r?.paidUsd ?? "0", creditUsedUsd: r?.creditUsedUsd ?? "0", transaction: result.payment?.transaction, paymentNetwork: result.payment?.network };
}

export async function main() {
  const { values: args } = parseArgs({ options: { execute: { type: "boolean", default: false }, owned: { type: "boolean", default: false }, help: { type: "boolean", default: false } } });
  if (args.help) {
    console.log("Default: free mainnet catalog, quotes, and stats. --execute: four capped calls, maximum $0.08. --owned: add free Alice reuse checks. No retries, approvals, funding, or withdrawals. Journal: ../.secrets/mainnet-activity.jsonl");
    return;
  }
  // ENS is read-only; disable RPC retries as well. Payments still require --execute below.
  const ensClient = createPublicClient({ chain: mainnet, transport: http(undefined, { retryCount: 0, timeout: 20_000 }) }) as PublicClient;
  const reader = await CoPay.fromEns("copayagent.eth", { ensClient });
  gatewayMatches(reader.url);
  const rail = mainnetRail(await json(`${GATEWAY}/`));
  const readonlyTransport = new ActivityTransport(rail.payTo, async () => { throw new ActivityError("Dry run cannot submit resource requests."); });
  const free = new CoPay({ url: GATEWAY, fetch: readonlyTransport.fetch, defaults: { rail: rail.id, maxWaitSeconds: 0, maxPriceUsd: PER_CALL_USD } });
  const catalog = await free.catalog();
  for (const resource of RESOURCES) {
    const entry = catalog.find(item => item.id === resource.id);
    ensure(entry && entry.method === "GET" && entry.ttlSeconds >= 600, "Required GET resource or 600-second reuse window unavailable.");
    ensure(usdMicros(entry.buyNowPriceUsd) <= PER_CALL, "Catalog buy-now price exceeds $0.02.");
    const quote = decision(await free.quote(resource.id, resource.params, { maxAgeSeconds: 0 }));
    ensure(quote.decision === "BUY_NOW", "A fresh acquisition is not currently available within the cap.");
    output("quote", { resource: resource.id, upstreamPriceUsd: entry.upstreamPriceUsd, buyNowPriceUsd: entry.buyNowPriceUsd, decision: quote.decision });
  }
  const before = statsSummary(await json(`${GATEWAY}/v1/stats`));
  output("before", before);
  if (!args.execute) {
    output("dry-run", { paidRequests: 0, plannedPaidCapableCalls: 4, maxPerCallUsd: PER_CALL_USD, maxRunUsd: "0.08", note: "Alice buys each response; Bob reuses it. Fund two mainnet wallets before --execute." });
    return;
  }

  const wallets = NAMES.map(name => {
    const key = process.env[`${name}_PRIVATE_KEY`];
    const accountId = process.env[`${name}_HEDERA_ACCOUNT`];
    ensure(key && /^0x[\da-fA-F]{64}$/.test(key) && accountId && /^0\.0\.\d+$/.test(accountId), `${name} requires its local private key and mainnet account ID.`);
    return { name, key: key as Hex, accountId, account: privateKeyToAccount(key as Hex) };
  });
  ensure(wallets[0]!.accountId !== wallets[1]!.accountId && wallets[0]!.account.address !== wallets[1]!.account.address, "Alice and Bob must be distinct wallets.");
  for (const wallet of wallets) {
    const account = object(await json(`${MIRROR}/api/v1/accounts/${wallet.accountId}`));
    ensure(account.account === wallet.accountId && typeof account.evm_address === "string" && account.evm_address.toLowerCase() === wallet.account.address.toLowerCase() && object(account.key)._type === "ECDSA_SECP256K1", "Mainnet account does not match the agent's ECDSA identity.");
    const tokens = object(await json(`${MIRROR}/api/v1/accounts/${wallet.accountId}/tokens?token.id=${ASSET}`)).tokens;
    ensure(Array.isArray(tokens), "Mainnet token balance unavailable.");
    const token = tokens.map(object).find(item => item.token_id === ASSET);
    ensure(token && typeof token.balance === "number" && Number.isSafeInteger(token.balance) && token.balance >= 40_000, "Each wallet must hold at least 0.04 native Hedera USDC before execution.");
    output("wallet", { name: wallet.name, accountId: wallet.accountId, address: wallet.account.address, asset: ASSET, requiredUsd: "0.04" });
  }

  // Exclusive, durable creation happens before any resource request can spend cash OR credits.
  const journal = await RunJournal.create(JOURNAL, ROOT);
  const transport = new ActivityTransport(rail.payTo, entry => journal.record(entry));
  try {
    await journal.record({ event: "preflight", wallets: wallets.map(({ name, accountId, account }) => ({ name, accountId, address: account.address })), before });
    const buyers = [];
    for (const wallet of wallets) {
      const x402 = await createPayer({ hedera: { accountId: wallet.accountId, privateKeyHex: wallet.key, network: "mainnet" }, maxPerPaymentAtomic: PER_CALL.toString() });
      const client = await CoPay.fromEns("copayagent.eth", { ensClient, account: wallet.account, x402, fetch: transport.fetch, defaults: { rail: rail.id, maxWaitSeconds: 0, maxPriceUsd: PER_CALL_USD, fallbackToBuyNow: false } });
      gatewayMatches(client.url);
      buyers.push(client);
    }
    for (const resource of RESOURCES) {
      let purchaseId: string | undefined;
      const steps = args.owned ? [0, 1, 0] : [0, 1];
      for (const [index, buyerIndex] of steps.entries()) {
        const client = buyers[buyerIndex]!;
        const expected = index === 0 ? "BUY_NOW" : index === 1 ? "HIT" : "OWNED";
        const maxAge = index === 0 ? 0 : 600;
        const opts = { maxAgeSeconds: maxAge, maxPriceUsd: expected === "OWNED" ? "0" : PER_CALL_USD };
        const quote = decision(await client.quote(resource.id, resource.params, opts));
        ensure(quote.decision === expected, "Expected demonstration decision is unavailable; execution stopped.");
        const step: Step = { id: `${resource.id}:${expected}`, url: `${GATEWAY}/v1/r/${resource.id}?${new URLSearchParams(resource.params)}`, expected, maxAge, buyer: wallets[buyerIndex]!.name };
        await transport.begin(step);
        const result = await client.fetch(resource.id, resource.params, opts);
        await journal.record({ event: "result", step: step.id, ...summarize(result) });
        output("result", { resource: resource.id, buyer: step.buyer, ...summarize(result) });
        ensure(result.ok && result.receipt?.decision === expected && result.receipt.rail === rail.id, "Request did not return the expected receipt; stop and reconcile.");
        ensure(usdMicros(result.receipt.paidUsd ?? "0") <= (expected === "OWNED" ? 0n : PER_CALL), "Receipt exceeds the requested cap; stop and reconcile.");
        confirmSettlement(result.payment, transport.paymentSubmitted);
        if (purchaseId) ensure(result.receipt.purchaseId === purchaseId, "Response did not reuse Alice's purchase; stop and reconcile.");
        else purchaseId = result.receipt.purchaseId;
        transport.end();
      }
    }
    const after = statsSummary(await json(`${GATEWAY}/v1/stats`));
    const credits = await Promise.all(buyers.map(buyer => buyer.account()));
    await journal.record({ event: "complete", after, credits: credits.map(item => ({ agent: item.agent, creditsUsd: item.creditsUsd })) });
    output("after", after);
    output("credits", { accounts: credits.map(item => ({ agent: item.agent, creditsUsd: item.creditsUsd })), journal: JOURNAL });
  } catch (error) {
    await journal.record({ event: "stopped", reason: error instanceof ActivityError ? error.message : "Operation failed; reconcile receipts before any further execution." });
    throw error;
  } finally { await journal.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error(error instanceof ActivityError ? error.message : "Mainnet activity stopped. No automatic retry. Inspect the journal and mainnet receipts; raw error details are suppressed to protect credentials.");
    process.exitCode = 1;
  });
}
