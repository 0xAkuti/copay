/**
 * CoPay gateway server.
 *
 *   node --env-file=../.secrets/keys.env --import tsx apps/gateway/src/index.ts
 *
 * Env:
 *   COPAY_PRIVATE_KEY        relayer / treasury / upstream payer key (required)
 *   HEDERA_NETWORK           testnet | mainnet            (default testnet)
 *   COPAY_HEDERA_ACCOUNT     CoPay's Hedera account id     (payTo + upstream payer)
 *   PUBLIC_URL, PORT         public base URL, listen port  (default http://localhost:8402, 8402)
 *   COPAY_ENS                ENS name advertised in the descriptor
 *   MAX_COST_USD             most CoPay pays per upstream call: curated and provider-submitted endpoints (default 2)
 *   BAZAAR_MAX_COST_USD      lower cap for listings imported automatically from bazaars (default 0.25)
 *   MAX_REUSE_HOURS          longest CoPay reuses one response, i.e. the oldest data agents can ask for (default 24)
 *   BASE_UPSTREAMS           mainnet | sepolia: also buy upstreams on Base in USDC (real money on mainnet); unset = off
 *   UPSTREAM_EVM_KEY         key paying Base upstreams (default COPAY_PRIVATE_KEY)
 *   DAILY_SPEND_CAP_USD      most CoPay spends (upstreams + gas) in any 24 h; new purchases pause past it (default: no cap)
 *   ENABLE_TACHI             1 to add the Tachi rail when deployments/tachi-signet.json exists
 *   COPAY_DB                 SQLite file (default ./data/copay.sqlite): ledger, purchases, responses survive restarts
 *   INCLUDE_PUBLIC_FEEDS     1 to also resell free public market feeds (test networks / demo)
 *   ONBOARD_MAX_PER_HOUR     gasless onboardings relayed per hour, all agents together (default 30)
 *   MAX_WAIT_SECONDS         longest pool wait accepted (default 600; keep below the proxy timeout, e.g. 75 behind Cloudflare)
 *   SUBMISSIONS_PER_HOUR     "add your endpoint" probes per hour, all submitters together (default 30)
 *   MCP_REGISTRY_AUTH        public proof record for the MCP registry (served at /.well-known/mcp-registry-auth)
 *   COPAY_HCS_TOPIC          HCS audit topic id, or "off" (default: deployments/hcs-<network>.json)
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { CoPayEngine, usd } from "@copay/core";
import { SettlementClient, networkByName, transportFor, type Deployment, type NetworkName } from "@copay/rails";
import type { Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { createGateway } from "./app.ts";
import type { Erc8004Deployment } from "./identity.ts";
import { HcsMirror, hederaClient } from "./hcs.ts";
import { Store } from "./store.ts";
import { HEDERA, facilitatorFeePayer, hederaGas, hederaOnboarding, hederaPayOptions, hederaUpstreamScheme, hederaUsdcPayout, mirrorResolver, type HederaNet } from "./hedera.ts";
import { EvmExactRail, HederaExactRail, Rails, type PaymentRail } from "./payments.ts";
import { PUBLIC_FEEDS } from "./feeds.ts";
import type { OnboardingRail } from "./onboard.ts";
import { Catalog, Upstream, UpstreamPayments, type CuratedListing } from "./upstream.ts";
import { BASE, baseUpstreamScheme, basePayOptions, paidUpstreamFetch, type BaseNet } from "./upstreamPay.ts";
import { publicFetch } from "./netguard.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const env = (k: string, d?: string) => process.env[k] ?? d;
const need = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`missing env ${k}`);
  return v;
};
const log = (msg: string, extra?: Record<string, unknown>) => console.log(JSON.stringify({ t: new Date().toISOString(), msg, ...extra }));

function deployment(name: NetworkName): Deployment | undefined {
  const f = join(root, "deployments", `${name}.json`);
  return existsSync(f) ? (JSON.parse(readFileSync(f, "utf8")) as Deployment) : undefined;
}

const key = need("COPAY_PRIVATE_KEY") as Hex;
const net = env("HEDERA_NETWORK", "testnet") as HederaNet;
const H = HEDERA[net];
const hederaAccount = need("COPAY_HEDERA_ACCOUNT");
const port = Number(env("PORT", "8402"));
const publicUrl = env("PUBLIC_URL", `http://localhost:${port}`)!;

const rails: PaymentRail[] = [];
const settlements = new Map<string, SettlementClient>();
const onboarding = new Map<string, OnboardingRail>();

// Hedera: agents pay USDC natively through Blocky402 (no HBAR needed on their side).
const hedera = hederaClient(net, hederaAccount, key);
rails.push(
  new HederaExactRail({
    id: H.rail,
    network: H.caip2,
    payTo: hederaAccount,
    asset: H.usdc,
    facilitatorUrl: H.facilitator,
    feePayer: await facilitatorFeePayer(H.facilitator, H.caip2),
    resolvePayer: mirrorResolver(net),
    explorerTx: (tx) => `${H.explorer}/transaction/${tx}`,
    payout: hederaUsdcPayout({ net, client: hedera, from: hederaAccount }),
  }),
);
const hederaNet = networkByName(net === "mainnet" ? "hedera-mainnet" : "hedera-testnet");
const hederaDep = deployment(hederaNet.name);
// Hedera gas costs real money (USD-pegged): book it, and price pool settlements into pool quotes.
const hgas = hederaGas({ net, rpcUrl: hederaNet.rpcUrl });
await hgas.refresh().catch((e) => log("hedera_gas_price_unavailable", { error: (e as Error).message }));
if (hederaDep && !hederaDep.tokenIsTestUSD) {
  // Pools settle through CoPaySettlement over the same USDC (via its ERC-20 facade).
  const t = transportFor(hederaNet, key);
  settlements.set(H.rail, new SettlementClient({ id: H.rail, chainId: hederaDep.chainId, settlement: hederaDep.settlement, token: hederaDep.token, tokenSymbol: "USDC", decimals: 6 }, t));
  // Agents approve it gaslessly: they sign a native allowance, CoPay pays the HBAR fee.
  onboarding.set(
    H.rail,
    hederaOnboarding({ net, client: hedera, feePayer: hederaAccount, settlement: hederaDep.settlement, maxPerHour: Number(env("ONBOARD_MAX_PER_HOUR", "30")), tinybarCost: hgas.tinybarCost }),
  );
}

// Tachi: EIP-3009 exact, CoPay facilitates; pools via the same settlement contract.
const tachiDep = deployment("tachi-signet");
if (env("ENABLE_TACHI") === "1" && tachiDep) {
  const tachi = networkByName("tachi-signet");
  const t = transportFor(tachi, key);
  rails.push(new EvmExactRail({ id: tachi.rail, chainId: tachi.chainId, token: tachiDep.token, tokenName: "CoPay Test USD", tokenSymbol: tachiDep.tokenSymbol, transport: t }));
  settlements.set(tachi.rail, new SettlementClient({ id: tachi.rail, chainId: tachiDep.chainId, settlement: tachiDep.settlement, token: tachiDep.token, tokenSymbol: tachiDep.tokenSymbol, decimals: 6 }, t));
  if (tachiDep.tokenIsTestUSD) onboarding.set(tachi.rail, { tokenName: "CoPay Test USD", faucet: true, maxPerHour: Number(env("ONBOARD_MAX_PER_HOUR", "30")) });
}

// Catalog: resell paid x402 services from the Blocky402 bazaar on the same network, plus curated
// x402 services on Base when Base upstreams are on.
// Longest CoPay reuses one response (agents choose freshness within it via CoPay-Max-Age).
const maxReuseMs = Number(env("MAX_REUSE_HOURS", "24")) * 3_600_000;
const catalog = new Catalog(env("INCLUDE_PUBLIC_FEEDS") === "1" ? PUBLIC_FEEDS : [], Date.now, maxReuseMs);
const maxCost = usd(env("MAX_COST_USD", "2")!);
const autoMaxCost = usd(env("BAZAAR_MAX_COST_USD", "0.25")!);
const baseNet = env("BASE_UPSTREAMS") as BaseNet | undefined;
if (baseNet && !BASE[baseNet]) throw new Error(`BASE_UPSTREAMS must be one of ${Object.keys(BASE).join(", ")}`);
// Upstreams are paid in Hedera USDC, HBAR at the network exchange rate (repriced on every refresh),
// or Base USDC, in that order of preference.
const pay = new UpstreamPayments([...hederaPayOptions(net, maxCost, hgas), ...(baseNet ? basePayOptions(baseNet, maxCost) : [])], maxCost, autoMaxCost);
const curatedFile = baseNet && join(root, "apps/gateway/catalogs", `base-${baseNet}.json`);
if (curatedFile && existsSync(curatedFile)) {
  const n = catalog.addListings(JSON.parse(readFileSync(curatedFile, "utf8")) as CuratedListing[], { pay, source: `curated:${BASE[baseNet!].name}` });
  log("catalog_curated", { file: curatedFile, added: n });
}
const refreshCatalog = async () => {
  try {
    await hgas.refresh().catch(() => undefined);
    catalog.reprice(pay);
    const n = await catalog.ingestBazaar(H.facilitator, { pay, exclude: (u) => u.startsWith(publicUrl) });
    log("catalog", { ingested: n, total: catalog.list().length });
  } catch (e) {
    log("catalog_failed", { error: (e as Error).message });
  }
};
await refreshCatalog();
setInterval(refreshCatalog, 15 * 60_000).unref();

// Upstream URLs come from listings and submissions: only ever connect to public addresses.
const schemes = [hederaUpstreamScheme({ net, accountId: hederaAccount, privateKeyHex: key })];
if (baseNet) schemes.push(await baseUpstreamScheme(baseNet, privateKeyToAccount((env("UPSTREAM_EVM_KEY") ?? key) as Hex)));
const upstream = new Upstream(paidUpstreamFetch({ schemes, pay, baseFetch: publicFetch }), publicFetch, pay);
const engine = new CoPayEngine({ settleGas: (rail) => (rail === H.rail ? hgas.settleGas() : undefined) });

const store = new Store(env("COPAY_DB", join(process.cwd(), "data", "copay.sqlite"))!);
const hcsFile = join(root, "deployments", `hcs-${net}.json`);
const hcsEnv = env("COPAY_HCS_TOPIC");
const hcsTopic =
  hcsEnv === "off" ? undefined : (hcsEnv ?? (existsSync(hcsFile) ? (JSON.parse(readFileSync(hcsFile, "utf8")) as { topicId: string }).topicId : undefined));
const audit = hcsTopic ? { hcsTopic, explorer: `${H.explorer}/topic/${hcsTopic}`, mirror: `${H.mirror}/api/v1/topics/${hcsTopic}/messages` } : undefined;

// Agent identity: ERC-8004 entry on Hedera (deployments/erc8004-hedera-<net>.json, from scripts/erc8004-register.ts) + HCS-14 UAID.
const erc8004File = join(root, "deployments", `erc8004-hedera-${net}.json`);
const identity = {
  hederaAccount,
  hederaNetwork: H.caip2,
  hcsTopic,
  operator: privateKeyToAccount(key).address,
  erc8004: existsSync(erc8004File) ? [JSON.parse(readFileSync(erc8004File, "utf8")) as Erc8004Deployment] : [],
};

// Restores persisted state into the engine before anything else listens to the ledger.
const gw = createGateway({ engine, rails: new Rails(rails), catalog, upstream, settlements, onboarding, gasCost: (rail, r) => (rail === H.rail ? hgas.receiptCost(r) : undefined), store, publicUrl, ensName: env("COPAY_ENS"), audit, identity, maxWaitSeconds: Number(env("MAX_WAIT_SECONDS", "600")), dailySpendCap: env("DAILY_SPEND_CAP_USD") ? usd(env("DAILY_SPEND_CAP_USD")!) : undefined, mcpRegistryAuth: env("MCP_REGISTRY_AUTH"),
  submissions: { pay, probe: publicFetch, maxPerHour: Number(env("SUBMISSIONS_PER_HOUR", "30")) },
  log,
});

// Public audit trail: every ledger entry is mirrored to CoPay's HCS topic, resuming where it left off.
let mirror: HcsMirror | undefined;
if (hcsTopic) {
  mirror = new HcsMirror({ client: hedera, topicId: hcsTopic, log, onFlushed: (seq) => store.setMeta(`hcs_seq:${hcsTopic}`, String(seq)) });
  mirror.attach(engine.ledger, Number(store.getMeta(`hcs_seq:${hcsTopic}`) ?? 0));
}

const shutdown = (sig: string) => {
  log("shutdown", { sig });
  void (mirror?.flush() ?? Promise.resolve()).finally(() => {
    store.close();
    process.exit(0);
  });
};
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

let running = false;
setInterval(async () => {
  if (running) return;
  running = true;
  try {
    await gw.runPools();
  } catch (e) {
    log("pools_failed", { error: (e as Error).message });
  } finally {
    running = false;
  }
}, 1_000);
// Expired purchases leave memory and their response bodies leave the database.
setInterval(() => gw.prune(), 60_000).unref();

serve({ fetch: gw.app.fetch, port }, () =>
  log("listening", { url: publicUrl, port, rails: rails.map((r) => r.id), pools: [...settlements.keys()], resources: catalog.list().length }),
);
