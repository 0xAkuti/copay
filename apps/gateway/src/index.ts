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
 *   COPAY_ENS                this instance's ENS name (e.g. testnet.copayagent.eth): payee checks, self-check, /v1/ens, /v1/verify
 *   ENS_CHAIN                mainnet | sepolia, where the name lives (default mainnet)
 *   ENS_RPC_URL              Ethereum RPC for ENS reads and the agent's ENS writes (default: public node)
 *   ENS_OPERATOR_KEY         key with the instance's delegated ENS roles (default COPAY_PRIVATE_KEY; must match deployments/ens-<chain>.json)
 *   ENS_GAS_BUDGET_ETH       most ETH the agent spends on ENS writes in any 24 h (default 0.003)
 *   MAX_COST_USD             most CoPay pays per upstream call: curated and provider-submitted endpoints (default 2)
 *   BAZAAR_MAX_COST_USD      lower cap for listings imported automatically from bazaars (default 0.25)
 *   VERIFIED_MAX_COST_USD    higher cap for submissions whose provider's ENS name vouches for endpoint and payee (default 20)
 *   MAX_REUSE_HOURS          longest CoPay reuses one response, i.e. the oldest data agents can ask for (default 24)
 *   BASE_UPSTREAMS           mainnet | sepolia: also buy upstreams on Base in USDC (real money on mainnet); unset = off
 *   UPSTREAM_EVM_KEY         key paying Base upstreams (default COPAY_PRIVATE_KEY)
 *   DAILY_SPEND_CAP_USD      most CoPay spends (upstreams + gas) in any 24 h; new purchases pause past it (default: no cap)
 *   ENABLE_TACHI             1 to add the Tachi rail when deployments/tachi-signet.json exists
 *   TACHI_X402_SCHEMES       0 to offer only x402 `exact` on Tachi (default: also batch-settlement and auth-capture
 *                            when deployments/tachi-signet-x402.json exists)
 *   X402_CLAIM_INTERVAL_SECS how often batch-settlement vouchers are claimed and settled on chain (default 600)
 *   COPAY_DB                 SQLite file (default ./data/copay.sqlite): ledger, purchases, responses survive restarts
 *   INCLUDE_PUBLIC_FEEDS     1 to also resell free public market feeds (test networks / demo)
 *   ONBOARD_MAX_PER_HOUR     gasless onboardings relayed per hour, all agents together (default 30)
 *   ONBOARD_SPONSOR          who pays Hedera pool-approval fees: always | profit (while the rail's profit covers them) | never
 *                            (agents pay their own; default never on mainnet, always on testnet)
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
import { SettlementClient, networkByName, transportFor, type Deployment, type NetworkName, type X402Deployment } from "@copay/rails";
import { createPublicClient, createWalletClient, http, parseEther, type Hex, type PublicClient } from "viem";
import { mainnet, sepolia } from "viem/chains";
import { ensChain, type GatewayDescriptor } from "@copay/ens";
import { EnsAgent, type EnsInstance } from "./ens.ts";
import { privateKeyToAccount } from "viem/accounts";
import { createGateway } from "./app.ts";
import type { Erc8004Deployment } from "./identity.ts";
import { HcsMirror, hederaClient } from "./hcs.ts";
import { Store } from "./store.ts";
import { HEDERA, facilitatorFeePayer, hederaGas, hederaOnboarding, hederaPayOptions, hederaUpstreamScheme, hederaUsdcPayout, mirrorResolver, type HederaNet } from "./hedera.ts";
import { EvmExactRail, HederaExactRail, Rails, type PaymentRail } from "./payments.ts";
import { X402SchemeRails } from "./x402Schemes.ts";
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
  const exact = new EvmExactRail({ id: tachi.rail, chainId: tachi.chainId, token: tachiDep.token, tokenName: "CoPay Test USD", tokenSymbol: tachiDep.tokenSymbol, transport: t });
  // x402 batch-settlement (deposit once, pay per request with vouchers) and auth-capture (escrow hold,
  // captured once the data is in hand), on CoPay's facet-split deployment of the stock contracts.
  const x402File = join(root, "deployments", "tachi-signet-x402.json");
  if (env("TACHI_X402_SCHEMES") !== "0" && existsSync(x402File)) {
    const schemes = await X402SchemeRails.create({
      id: tachi.rail,
      chainId: tachi.chainId,
      token: tachiDep.token,
      tokenName: "CoPay Test USD",
      tokenSymbol: tachiDep.tokenSymbol,
      transport: t,
      authorizer: privateKeyToAccount(key),
      deployment: JSON.parse(readFileSync(x402File, "utf8")) as X402Deployment,
      claimIntervalSecs: Number(env("X402_CLAIM_INTERVAL_SECS", "600")),
      explorerTx: (tx) => tachi.explorerTx(tx as Hex),
      log,
    });
    rails.push(schemes.wrap(exact));
  } else rails.push(exact);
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
const verifiedMaxCost = usd(env("VERIFIED_MAX_COST_USD", "20")!);
const payCeiling = verifiedMaxCost > maxCost ? verifiedMaxCost : maxCost;
const baseNet = env("BASE_UPSTREAMS") as BaseNet | undefined;
if (baseNet && !BASE[baseNet]) throw new Error(`BASE_UPSTREAMS must be one of ${Object.keys(BASE).join(", ")}`);
// Upstreams are paid in Hedera USDC, HBAR at the network exchange rate (repriced on every refresh),
// or Base USDC, in that order of preference.
// Per-asset limits sit at the highest cap; each payment is held to its listing's own cap (withCap).
const pay = new UpstreamPayments([...hederaPayOptions(net, payCeiling, hgas), ...(baseNet ? basePayOptions(baseNet, payCeiling) : [])], maxCost, autoMaxCost, verifiedMaxCost);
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
// ENS-named upstreams are only paid to the payee their name publishes (resolved before every payment).
let ens: EnsAgent | undefined;
const upstream = new Upstream(paidUpstreamFetch({ schemes, pay, baseFetch: publicFetch }), publicFetch, pay, (r) => (ens ? ens.payeeFor(r) : Promise.reject(new Error("ENS is off"))));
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

// ENS: this instance's name (COPAY_ENS) and the roles deployments/ens-<chain>.json says its operator holds.
const ensName = env("COPAY_ENS");
let gw: ReturnType<typeof createGateway>;
if (ensName) {
  const chainName = ensChain(env("ENS_CHAIN", "mainnet")!);
  const chain = chainName === "mainnet" ? mainnet : sepolia;
  const transport = http(env("ENS_RPC_URL", chainName === "mainnet" ? "https://ethereum-rpc.publicnode.com" : "https://ethereum-sepolia-rpc.publicnode.com"));
  const depFile = join(root, "deployments", `ens-${chainName}.json`);
  const instance = existsSync(depFile) ? (JSON.parse(readFileSync(depFile, "utf8")) as { instances?: Record<string, EnsInstance> }).instances?.[ensName] : undefined;
  const opAccount = privateKeyToAccount((env("ENS_OPERATOR_KEY") ?? key) as Hex);
  const operator = instance && opAccount.address.toLowerCase() === instance.operator.toLowerCase() ? createWalletClient({ chain, transport, account: opAccount }) : undefined;
  if (instance && !operator) log("ens_operator_mismatch", { expected: instance.operator, got: opAccount.address });
  ens = new EnsAgent({
    chain: chainName,
    pub: createPublicClient({ chain, transport }) as PublicClient,
    name: ensName,
    instance,
    operator,
    catalog,
    publicUrl,
    descriptor: async () => (await gw.app.request("/")).json() as Promise<GatewayDescriptor>,
    probeFetch: publicFetch,
    store,
    bookGas: (amount, tx, note) => engine.ledger.record({ type: "cost", rail: H.rail, category: "gas", amount, ref: "ens", tx, note }),
    gasBudgetWei: parseEther(env("ENS_GAS_BUDGET_ETH", "0.003")!),
    log,
  });
}

// Restores persisted state into the engine before anything else listens to the ledger.
gw = createGateway({ engine, rails: new Rails(rails), catalog, upstream, settlements, onboarding, gasCost: (rail, r) => (rail === H.rail ? hgas.receiptCost(r) : undefined), store, publicUrl, ensName: env("COPAY_ENS"), audit, identity, maxWaitSeconds: Number(env("MAX_WAIT_SECONDS", "600")), dailySpendCap: env("DAILY_SPEND_CAP_USD") ? usd(env("DAILY_SPEND_CAP_USD")!) : undefined, onboardSponsor: env("ONBOARD_SPONSOR", net === "mainnet" ? "never" : "always") as "always" | "profit" | "never", mcpRegistryAuth: env("MCP_REGISTRY_AUTH"),
  submissions: { pay, probe: publicFetch, maxPerHour: Number(env("SUBMISSIONS_PER_HOUR", "30")) },
  ens,
  log,
});

if (ens) {
  const agent = ens;
  // Check the name against this gateway once it listens, then every 5 minutes.
  const check = async () => {
    const c = await agent.selfCheck(true).catch((e) => ({ ok: false, checks: [{ check: "resolves", ok: false, detail: (e as Error).message }] }));
    log("ens_self_check", { name: agent.name, ok: c.ok, failed: c.checks.filter((x) => !x.ok) });
  };
  setTimeout(check, 5_000).unref();
  setInterval(check, 5 * 60_000).unref();
}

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
