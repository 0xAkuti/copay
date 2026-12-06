/** Two local Claude sessions; no payment unless a role is given --execute. See docs/two-claude-carpool.md. */
import { parseArgs } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";
import { CoPay } from "@copay/sdk";
import { createPayer } from "@copay/sdk/payers";
import { privateKeyToAccount } from "viem/accounts";
import { createPublicClient, http, type Hex, type PublicClient } from "viem";
import { mainnet } from "viem/chains";
import { CarpoolRun } from "./carpool-run.ts";
import { RESOURCES, checkQuote, runRole, type Identity, type Role } from "./carpool-demo.ts";
import { ActivityError, ActivityTransport, ASSET, GATEWAY, PER_CALL, PER_CALL_USD, ensure, mainnetRail, object, usdMicros } from "./mainnet-activity-guards.ts";

const REPO = fileURLToPath(new URL("../../", import.meta.url));
const RUNS = fileURLToPath(new URL("../../../.secrets/carpool-runs", import.meta.url));
const MIRROR = "https://mainnet-public.mirrornode.hedera.com";
const emit = (stage: string, data: Record<string, unknown>) => console.log(JSON.stringify({ stage, ...data }));
async function json(url: string) {
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(20_000), cache: "no-store" });
  ensure(response.ok, "A read-only gateway or mirror-node request failed.");
  return response.json() as Promise<unknown>;
}

async function preflight(role?: Role) {
  const ensClient = createPublicClient({ chain: mainnet, transport: http(undefined, { retryCount: 0, timeout: 20_000 }) }) as PublicClient;
  const resolved = await CoPay.fromEns("copayagent.eth", { ensClient });
  ensure(resolved.url.replace(/\/$/, "") === GATEWAY, "ENS no longer resolves to the expected mainnet gateway.");
  const rail = mainnetRail(await json(`${GATEWAY}/`));
  const readonly = new ActivityTransport(rail.payTo, async () => { throw new ActivityError("Preflight cannot submit resource requests."); });
  const client = new CoPay({ url: GATEWAY, fetch: readonly.fetch, defaults: { rail: "hedera", maxWaitSeconds: 0, maxPriceUsd: PER_CALL_USD } });
  const catalog = await client.catalog();
  for (const resource of RESOURCES) {
    const entry = catalog.find(item => item.id === resource.id);
    ensure(entry && entry.method === "GET" && entry.ttlSeconds >= 600 && usdMicros(entry.buyNowPriceUsd) <= PER_CALL, "A demo API is unavailable or exceeds the $0.02 cap.");
    checkQuote(await client.quote(resource.id, resource.params, { maxAgeSeconds: 0 }), "BUY_NOW");
    emit("quote", { resource: resource.id, freshPriceUsd: entry.buyNowPriceUsd, params: resource.params });
  }
  if (!role) return { ensClient, rail };
  const prefix = `MAINNET_DEMO_${role.toUpperCase()}`;
  const key = process.env[`${prefix}_PRIVATE_KEY`];
  const accountId = process.env[`${prefix}_HEDERA_ACCOUNT`];
  ensure(key && /^0x[\da-f]{64}$/i.test(key) && accountId && /^0\.0\.\d+$/.test(accountId), `Set ${prefix}_PRIVATE_KEY and ${prefix}_HEDERA_ACCOUNT in the local env file.`);
  const account = privateKeyToAccount(key as Hex);
  const info = object(await json(`${MIRROR}/api/v1/accounts/${accountId}`));
  ensure(info.account === accountId && String(info.evm_address).toLowerCase() === account.address.toLowerCase() && object(info.key)._type === "ECDSA_SECP256K1", "The local key does not match the mainnet account.");
  const tokens = object(await json(`${MIRROR}/api/v1/accounts/${accountId}/tokens?token.id=${ASSET}`)).tokens;
  ensure(Array.isArray(tokens), "USDC balance unavailable.");
  const token = tokens.map(object).find(item => item.token_id === ASSET);
  ensure(token && Number.isSafeInteger(token.balance) && Number(token.balance) >= 40_000, "This wallet needs at least 0.04 native Hedera USDC.");
  const identity: Identity = { role, accountId, address: account.address };
  emit("wallet", { ...identity, usdc: Number(token.balance) / 1_000_000 });
  return { ensClient, rail, wallet: { key: key as Hex, account, identity } };
}

export async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { run: { type: "string" }, execute: { type: "boolean", default: false }, help: { type: "boolean", default: false } } });
  const command = positionals[0] ?? "check";
  if (values.help) {
    console.log("claude-carpool.ts check | new --run ID | status --run ID | alice|bob --run ID [--execute]\nWithout --execute, roles only check free quotes and wallet funding. Two local sessions share one run ID. Limits: $0.02/call, two paid calls/role, $0.08 total. Completed or uncertain runs cannot be replayed. Guide: docs/two-claude-carpool.md");
    return;
  }
  ensure(positionals.length <= 1 && ["check", "new", "status", "alice", "bob"].includes(command), "Unknown command. Use --help.");
  ensure(!values.execute || command === "alice" || command === "bob", "Only Alice or Bob can execute purchases.");
  if (command === "check") { await preflight(); emit("preflight", { paidRequests: 0, maxCombinedPriceUsd: "0.08" }); return; }
  ensure(values.run, "Use the same explicit --run ID in both sessions.");
  if (command === "new") {
    const run = await CarpoolRun.create(RUNS, values.run);
    emit("created", { runId: run.runId, directory: run.directory, maxPerRoleUsd: "0.04", maxCombinedUsd: "0.08" });
    return;
  }
  const run = await CarpoolRun.open(RUNS, values.run);
  if (command === "status") { console.log(JSON.stringify(await run.status(), null, 2)); return; }
  const role = command as Role;
  const peerRole = role === "alice" ? "bob" : "alice";
  const setup = await preflight(role);
  const wallet = setup.wallet!;
  if (!values.execute) { emit("dry-run", { role, runId: run.runId, paidRequests: 0, maxPaidCalls: 2, maxRolePriceUsd: "0.04" }); return; }

  const journal = await run.claim(role, REPO);
  try {
    await run.publish(`${role}.identity.json`, wallet.identity);
    emit("waiting", { role, for: `${peerRole} to start with run ${run.runId}` });
    const peer = object(await run.wait(`${peerRole}.identity.json`, peerRole));
    ensure(peer.role === peerRole && typeof peer.accountId === "string" && /^0\.0\.\d+$/.test(peer.accountId) && typeof peer.address === "string" && /^0x[\da-f]{40}$/i.test(peer.address), "Invalid peer wallet identity.");
    const transport = new ActivityTransport(setup.rail.payTo, entry => journal.record(entry), fetch, 2);
    const x402 = await createPayer({ hedera: { accountId: wallet.identity.accountId, privateKeyHex: wallet.key, network: "mainnet" }, maxPerPaymentAtomic: PER_CALL.toString() });
    const client = await CoPay.fromEns("copayagent.eth", { ensClient: setup.ensClient, account: wallet.account, x402, fetch: transport.fetch,
      defaults: { rail: "hedera", maxWaitSeconds: 0, maxPriceUsd: PER_CALL_USD, fallbackToBuyNow: false } });
    ensure(client.url.replace(/\/$/, "") === GATEWAY, "Gateway identity changed.");
    await runRole({ role, identity: wallet.identity, peer: peer as Identity, client, run, transport, record: entry => journal.record(entry), emit });
  } catch (error) {
    const reason = error instanceof ActivityError ? error.message : "Run stopped. A payment may have settled; inspect retained receipts before taking any further action.";
    await journal.record({ event: "stopped", reason });
    await run.publish(`${role}.failed.json`, { at: new Date().toISOString(), role, reason });
    throw new ActivityError(reason);
  } finally { await journal.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error(error instanceof ActivityError ? error.message : "Preflight or run failed. No automatic retry; check status and retained receipts. Raw errors are suppressed to protect credentials.");
    process.exitCode = 1;
  });
}
