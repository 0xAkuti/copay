import { Hono, type Context } from "hono";
import { decodePaymentSignatureHeader, encodePaymentRequiredHeader, encodePaymentResponseHeader } from "@x402/core/http";
import type { PaymentPayload, PaymentRequired, PaymentRequirements, SettleResponse } from "@x402/core/types";
import { getAddress, keccak256, toBytes, verifyMessage, type Address, type Hex } from "viem";
import {
  CoPayEngine,
  PRUNE_GRACE_MS,
  formatUsd,
  quoteJoin,
  requestKey,
  usd,
  Purchase,
  type Decision,
  type Micros,
  type Pledge,
  type Quote,
} from "@copay/core";
import {
  AUTHORIZATION_TYPES,
  SettlementClient,
  SettlementRejected,
  settlementDomain,
  toCharge,
  verifyAuthorization,
  type SignedAuthorization,
  type TxReceipt,
} from "@copay/rails";
import type { PaymentRail, Rails, SettleResult } from "./payments.ts";
import { dashboardHtml } from "./dashboard.ts";
import type { Store } from "./store.ts";
import { mountOnboarding, type OnboardingRail } from "./onboard.ts";
import { mountSubmissions, type SubmissionEns, type SubmissionOptions } from "./submit.ts";
import { openapi, skillMd } from "./docs.ts";
import { mountHostedMcp } from "./mcp.ts";
import { ICON_SVG, agentRegistration, type RegistrationInput } from "./identity.ts";
import { buildRequest, PayeeMismatch, UpstreamError, UpstreamInputError, type Catalog, type Resource, type Upstream } from "./upstream.ts";
import { PurchaseReceiptIndex, ledgerExplorer } from "./activity-receipts.ts";

export interface GatewayDeps {
  engine: CoPayEngine;
  rails: Rails;
  catalog: Catalog;
  upstream: Upstream;
  /** Settlement contract client per engine rail id (pools + withdrawals). */
  settlements: Map<string, SettlementClient>;
  publicUrl: string;
  name?: string;
  ensName?: string;
  /** Rails whose token supports gasless permit onboarding (and test faucets). */
  onboarding?: Map<string, OnboardingRail>;
  /** What a settlement transaction cost CoPay in micro-USD, per rail (booked as `gas`); undefined = not booked. */
  gasCost?: (rail: string, receipt: TxReceipt) => bigint | undefined;
  /** SQLite persistence: ledger, purchases, responses and counters survive restarts. */
  store?: Store;
  /** Public audit trail of the ledger (HCS topic). */
  audit?: { hcsTopic: string; explorer: string; mirror: string };
  /** Longest an agent may wait for a pool (default 600). Keep it under any proxy's response timeout. */
  maxWaitSeconds?: number;
  /** Most CoPay spends of its own money (upstreams + gas) in any 24 h, in micro-USD; past it, new purchases pause. */
  dailySpendCap?: bigint;
  /** Who pays agents' native (Hedera) onboarding fees: always (default), profit (only out of the rail's profit) or never. */
  onboardSponsor?: "always" | "profit" | "never";
  /** ENS agent (ens.ts): payee checks, self-check, fleet, name verification. */
  ens?: SubmissionEns & { status(): Promise<unknown>; verify(name: string): Promise<{ ok: boolean }>; ccip?(sender: string, data: Hex): Promise<Hex> };
  /** "Add your endpoint": providers submit x402 URLs at POST /v1/upstreams. */
  submissions?: SubmissionOptions;
  /** Agent identity (ERC-8004 registration file, HCS-14 UAID), served at /.well-known/agent-registration.json. */
  identity?: Omit<RegistrationInput, "publicUrl" | "mcp" | "ensName">;
  /** Serve the hosted MCP endpoint at /mcp (default true). */
  hostedMcp?: boolean;
  /** Public MCP registry proof (`v=MCPv1; k=ed25519; p=…`), served at /.well-known/mcp-registry-auth. */
  mcpRegistryAuth?: string;
  now?: () => number;
  log?: (msg: string, extra?: Record<string, unknown>) => void;
}

interface StoredResponse {
  resource: string;
  status: number;
  contentType: string;
  body: Uint8Array;
}

/**
 * Purchased response bodies until they expire. With a store they live in SQLite only (read per
 * request), so long reuse windows don't grow memory; without one (tests, local demo), in a map.
 */
function responseCache(store?: Store) {
  if (store)
    return {
      put: (id: Hex, r: StoredResponse, expiresAt: number) => store.putResponse(id, r, expiresAt),
      get: (id: Hex): StoredResponse | undefined => store.getResponse(id),
      resource: (id: Hex) => store.responseResource(id),
      prune: (now: number) => store.pruneResponses(now),
    };
  const m = new Map<Hex, StoredResponse & { expiresAt: number }>();
  return {
    put: (id: Hex, r: StoredResponse, expiresAt: number) => void m.set(id, { ...r, expiresAt }),
    get: (id: Hex): StoredResponse | undefined => m.get(id),
    resource: (id: Hex) => m.get(id)?.resource,
    prune: (now: number) => {
      let n = 0;
      for (const [id, r] of m) if (r.expiresAt < now && m.delete(id)) n++;
      return n;
    },
  };
}

interface PledgeMeta {
  pledge: Pledge;
  resource: Resource;
  spec: ReturnType<typeof buildRequest>;
  canonical: string;
  maxAgeMs: number;
  waiters: Array<(o: PledgeOutcome) => void>;
  outcome?: PledgeOutcome;
}

type PledgeOutcome =
  | { status: "filled"; via: "pool" | "hit"; purchaseId: Hex; quote: Quote; tx?: string }
  | { status: "hit_available"; purchaseId: Hex }
  | { status: "expired" }
  | { status: "failed"; reason: string };

const H = {
  maxAge: "copay-max-age",
  maxWait: "copay-max-wait",
  maxPrice: "copay-max-price",
  rail: "copay-rail",
  agent: "copay-agent",
  ts: "copay-timestamp",
  sig: "copay-signature",
  pledge: "copay-pledge",
} as const;

const RESERVED_QUERY = new Set(["copay_max_age", "copay_max_wait", "copay_max_price", "copay_rail"]);

export function createGateway(d: GatewayDeps) {
  const app = new Hono();
  const now = d.now ?? Date.now;
  const log = d.log ?? (() => {});
  const responses = responseCache(d.store);
  const inflight = new Map<string, Promise<void>>();
  const pledges = new Map<string, PledgeMeta>();
  const savings = { total: 0n, byRail: new Map<string, bigint>() };

  // ── Persistence: restore, then record every change ────────────────────────
  if (d.store) {
    const st = d.store;
    const state = st.load(now());
    const restored = d.engine.restore(state);
    const sv = st.getMeta("savings");
    if (sv) {
      const j = JSON.parse(sv) as { total: string; byRail: Record<string, string> };
      savings.total = BigInt(j.total);
      for (const [k, v] of Object.entries(j.byRail)) savings.byRail.set(k, BigInt(v));
    }
    d.engine.ledger.onRecord((r) => st.appendLedger(r));
    d.engine.onPurchase((p) => st.upsertPurchase(p.snapshot()));
    log("store_restored", { path: st.path, ...restored });
  }
  const purchaseReceipts = new PurchaseReceiptIndex(d.engine.ledger.entries(), d.rails);
  d.engine.ledger.onRecord(record => purchaseReceipts.add(record));

  /** Keep a purchased response until its TTL, plus the grace period requests decided before expiry need. */
  function remember(p: { id: Hex; fetchedAt: number; ttlMs: number }, r: StoredResponse) {
    responses.put(p.id, r, p.fetchedAt + p.ttlMs + PRUNE_GRACE_MS);
  }

  /** Forget expired purchases and response bodies (run periodically). */
  function prune(): { purchases: number; responses: number } {
    return { purchases: d.engine.prune(), responses: responses.prune(now()) };
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  const json = (c: Context, status: number, body: unknown, headers: Record<string, string> = {}) =>
    c.body(JSON.stringify(body, bigintJson, 2), status as never, { "content-type": "application/json", ...headers });

  async function agentFromHeaders(c: Context): Promise<string | undefined> {
    const agent = c.req.header(H.agent);
    const ts = c.req.header(H.ts);
    const sig = c.req.header(H.sig) as Hex | undefined;
    if (!agent || !ts || !sig) return undefined;
    if (Math.abs(now() / 1000 - Number(ts)) > 300) return undefined;
    const url = new URL(c.req.url);
    const message = agentAuthMessage(c.req.method, url.pathname + url.search, ts);
    try {
      return (await verifyMessage({ address: agent as Address, message, signature: sig })) ? agent.toLowerCase() : undefined;
    } catch {
      return undefined;
    }
  }

  const maxWaitCapMs = (d.maxWaitSeconds ?? 600) * 1000;

  function opts(c: Context, r: Resource) {
    const q = c.req.query();
    const num = (h: string, qk: string) => {
      const v = c.req.header(h) ?? q[qk];
      return v === undefined || v === "" ? undefined : Number(v);
    };
    const maxAgeS = num(H.maxAge, "copay_max_age");
    const maxWaitS = num(H.maxWait, "copay_max_wait");
    const maxPriceRaw = c.req.header(H.maxPrice) ?? q.copay_max_price;
    return {
      maxAgeMs: maxAgeS === undefined ? r.defaultMaxAgeMs : Math.max(0, maxAgeS * 1000),
      maxWaitMs: maxWaitS === undefined ? 0 : Math.min(Math.max(0, maxWaitS * 1000), maxWaitCapMs),
      maxPrice: maxPriceRaw ? usd(maxPriceRaw) : undefined,
      rail: c.req.header(H.rail) ?? q.copay_rail,
    };
  }

  function serve(c: Context, p: Purchase, receipt: Record<string, unknown>, extraHeaders: Record<string, string> = {}) {
    const stored = responses.get(p.id);
    if (!stored) return json(c, 410, { error: "response_evicted", purchaseId: p.id });
    const ageS = Math.max(0, Math.floor(p.ageMs(now()) / 1000));
    return c.body(stored.body as never, stored.status as never, {
      "content-type": stored.contentType,
      age: String(ageS),
      "copay-receipt": JSON.stringify({ purchaseId: p.id, ageSeconds: ageS, consumers: p.consumers.length, ...receipt }, bigintJson),
      ...extraHeaders,
    });
  }

  function addSavings(rail: string, buyNow: Micros, paid: Micros) {
    if (buyNow <= paid) return;
    savings.total += buyNow - paid;
    savings.byRail.set(rail, (savings.byRail.get(rail) ?? 0n) + buyNow - paid);
    d.store?.setMeta("savings", JSON.stringify({ total: savings.total.toString(), byRail: Object.fromEntries([...savings.byRail].map(([k, v]) => [k, v.toString()])) }));
  }

  /** Refuse a new upstream purchase that would take CoPay's own 24 h spending past its cap. */
  function overBudget(r: Resource): string | undefined {
    if (d.dailySpendCap === undefined) return undefined;
    const spent = d.engine.ledger.costsSince(now() - 86_400_000);
    return spent + r.cost > d.dailySpendCap
      ? `CoPay's daily spending cap ($${formatUsd(d.dailySpendCap)}) is reached; new purchases resume as older ones age out of the 24 h window. Shared responses are still served.`
      : undefined;
  }

  async function buyUpstream(r: Resource, spec: ReturnType<typeof buildRequest>) {
    const budget = overBudget(r);
    if (budget) throw new BudgetExceeded(budget);
    try {
      const res = await d.upstream.fetch(r, spec);
      d.catalog.reportSuccess(r.id);
      return { res, fetchedAt: now() };
    } catch (e) {
      // A payee that no longer matches the provider's ENS name: stop buying from it at once.
      if (e instanceof PayeeMismatch) {
        d.catalog.suspend(r.id, 6 * 3_600_000);
        log("payee_mismatch", { resource: r.id, ens: r.ens, expected: e.expected, got: e.got, error: e.message });
        throw e;
      }
      // Our side or the caller's input (4xx) says nothing about the upstream's health.
      const upstreamFault = !(e instanceof UpstreamInputError) && (!(e instanceof UpstreamError) || e.status >= 500 || e.status === 402);
      if (upstreamFault) d.catalog.reportFailure(r.id);
      throw e;
    }
  }

  const unavailable = (c: Context, r: Resource) => {
    const until = d.catalog.suspendedUntil(r.id);
    return until
      ? json(c, 503, { error: "upstream_unavailable", resource: r.id, charged: false, retryAfterSeconds: Math.ceil((until - now()) / 1000) })
      : undefined;
  };

  /** Every x402 requirement a rail accepts for `amount` (exact, plus batch-settlement / auth-capture where enabled). */
  const offersOf = (rail: PaymentRail, amount: Micros) => rail.offers?.(amount) ?? [rail.requirements(amount)];

  function railsFor(pref?: string): PaymentRail[] {
    if (!pref) return [...d.rails.all()];
    const r = d.rails.byId(pref) ?? d.rails.byNetwork(pref);
    return r ? [r] : [];
  }

  function describe(dec: Decision) {
    switch (dec.kind) {
      case "OWNED":
        return { decision: "OWNED", explain: "You already paid for this response; served free." };
      case "HIT":
        return {
          decision: "HIT",
          quote: dec.quote,
          credit: dec.credit,
          due: dec.due,
          purchase: { id: dec.purchase.id, ageSeconds: Math.floor(dec.purchase.ageMs(now()) / 1000), consumers: dec.purchase.consumers.length },
          explain: `A response fetched ${Math.floor(dec.purchase.ageMs(now()) / 1000)}s ago meets your freshness. You become consumer #${dec.quote.position} and pay an equal share; earlier buyers get rebates.`,
        };
      case "BUY_NOW":
        return { decision: "BUY_NOW", quote: dec.quote, credit: dec.credit, due: dec.due, explain: "No fresh response exists. You pay the full upstream price now and receive credits as later agents reuse it." };
      case "JOIN":
        return {
          decision: "JOIN",
          quote: dec.quote,
          deadline: new Date(dec.deadline).toISOString(),
          poolSize: dec.pool.size,
          explain: `Sign a pledge (scheme "copay-pledge") to join a pool; it fires before your deadline if enough agents join, else nobody is charged. Or pay the "exact" option to buy now.`,
        };
      case "REJECT":
        return { decision: "REJECT", reason: dec.reason, quote: dec.quote, explain: "Buying now exceeds your CoPay-Max-Price; allow CoPay-Max-Wait to pool instead." };
    }
  }

  function pledgeRequirement(rail: PaymentRail, s: SettlementClient, key: Hex, quote: Quote, deadline: number): PaymentRequirements {
    return {
      scheme: "copay-pledge",
      network: rail.network,
      asset: s.rail.token,
      amount: quote.total.toString(),
      payTo: s.rail.settlement,
      maxTimeoutSeconds: Math.ceil((deadline - now()) / 1000),
      extra: {
        description: "Sign this EIP-712 Authorization (payer = you, maxAmount = your max price) and send it base64-JSON encoded in the CoPay-Pledge header.",
        domain: settlementDomain(s.rail),
        types: AUTHORIZATION_TYPES,
        primaryType: "Authorization",
        message: { key, maxAmount: quote.total.toString(), deadline: Math.floor(deadline / 1000) + 60, nonce: "<random uint256>" },
        approval: `Approve ${s.rail.settlement} to spend ${s.rail.tokenSymbol} (${s.rail.token}) once.`,
      },
    };
  }

  // ── Routes ────────────────────────────────────────────────────────────────

  app.get("/", (c) =>
    json(c, 200, {
      name: d.name ?? "CoPay",
      ens: d.ensName,
      description:
        "Pooled API purchasing for agents. Ask for any catalog resource with CoPay-Max-Age (freshness) and CoPay-Max-Wait (patience); pay via x402. Responses are shared among agents that need the same data, everyone pays an equal share, and early payers get rebates.",
      endpoints: {
        catalog: `${d.publicUrl}/v1/catalog`,
        resource: `${d.publicUrl}/v1/r/{id}?{params}`,
        quote: `${d.publicUrl}/v1/quote/{id}?{params}`,
        account: `${d.publicUrl}/v1/account/{address}`,
        stats: `${d.publicUrl}/v1/stats`,
        llms: `${d.publicUrl}/llms.txt`,
        skill: `${d.publicUrl}/SKILL.md`,
        dashboard: `${d.publicUrl}/dashboard`,
        openapi: `${d.publicUrl}/openapi.json`,
        ...(d.hostedMcp !== false ? { mcp: `${d.publicUrl}/mcp` } : {}),
        agentRegistration: `${d.publicUrl}/.well-known/agent-registration.json`,
        ...(d.ens ? { ens: `${d.publicUrl}/v1/ens`, verify: `${d.publicUrl}/v1/verify/{ens-name}` } : {}),
      },
      identity: d.identity?.erc8004?.length
        ? { erc8004: d.identity.erc8004.map((r) => ({ agentId: r.agentId, agentRegistry: r.agentRegistry, agentWallet: r.agentWallet })), uaid: d.identity.erc8004[0]!.uaid }
        : undefined,
      headers: {
        "CoPay-Max-Age": "seconds; oldest response you accept, up to the resource's ttlSeconds (default: its defaultMaxAgeSeconds). Larger = more reuse, lower price",
        "CoPay-Max-Wait": `seconds; how long you'd wait to share a purchase (0 = buy now, max ${maxWaitCapMs / 1000})`,
        "CoPay-Max-Price": "USD; most you pay",
        "CoPay-Rail": "payment rail id or CAIP-2 network",
        "CoPay-Agent / CoPay-Timestamp / CoPay-Signature": "optional EIP-191 auth to spend credits: sign `copay:v1:{ts}:{METHOD}:{path?query}`",
      },
      audit: d.audit,
      rails: d.rails.all().map((r) => ({ id: r.id, network: r.network, token: r.tokenSymbol, asset: r.requirements(0n).asset, payTo: r.requirements(0n).payTo, settlement: d.settlements.get(r.id)?.rail.settlement })),
      pricing: {
        ...d.engine.policy,
        rule: "k-th consumer of a purchase pays max(ceil(C/k), max(floorBps×C, priceFloor)) + max(feeBps×share, feeMin); earlier consumers are rebated to the same share. Pool members also split the settlement gas where it costs money.",
        poolSettlementGas: Object.fromEntries(d.rails.all().map((r) => [r.id, d.settlements.get(r.id) ? (d.engine.settleGas(r.id) ?? null) : undefined])),
      },
    }),
  );

  app.get("/v1/catalog", (c) =>
    json(c, 200, {
      resources: d.catalog.list().map((r) => ({
        id: r.id,
        title: r.title,
        description: r.description,
        method: r.method,
        endpoint: `${d.publicUrl}/v1/r/${r.id}`,
        upstream: r.url,
        kind: r.kind,
        upstreamNetwork: r.upstreamNetwork,
        upstreamAsset: r.upstreamAsset,
        upstreamPriceUsd: formatUsd(r.cost),
        buyNowPriceUsd: formatUsd(quoteJoin(d.engine.policy, r.cost, 1).total),
        defaultMaxAgeSeconds: r.defaultMaxAgeMs / 1000,
        ttlSeconds: r.ttlMs / 1000,
        example: r.example,
        tags: r.tags,
        source: r.source,
      })),
    }),
  );

  app.get("/v1/quote/:id", async (c) => {
    const r = d.catalog.get(c.req.param("id"));
    if (!r) return json(c, 404, { error: "unknown_resource" });
    const prep = prepare(c, r, undefined);
    if ("error" in prep) return json(c, 400, prep);
    const o = opts(c, r);
    const agent = (await agentFromHeaders(c)) ?? "_anonymous";
    const out = railsFor(o.rail).map((rail) => ({
      rail: rail.id,
      network: rail.network,
      ...describe(d.engine.decide({ agent, rail: rail.id, key: prep.key, cost: r.cost, maxAgeMs: o.maxAgeMs, maxWaitMs: o.maxWaitMs, maxPrice: o.maxPrice })),
    }));
    return json(c, 200, { resource: r.id, canonical: prep.canonical, key: prep.key, rails: out });
  });

  /**
   * x402 bazaar listing: facilitators (Blocky402 on Hedera) catalog a resource from the `resource` and
   * `extensions.bazaar` of the payments they settle. One stable URL per resource, without query.
   */
  const resourceInfo = (r: Resource) => ({
    url: `${d.publicUrl}/v1/r/${r.id}`,
    description: `${r.description} (via CoPay: shared purchase, cheaper when other agents need it too)`,
    mimeType: "application/json",
  });

  function bazaarFor(r: Resource): { info: unknown; schema: unknown } {
    if (r.discovery?.info) return { info: r.discovery.info, schema: r.discovery.schema ?? {} };
    const keys = Object.keys(r.example?.query ?? {});
    const input =
      r.method === "GET"
        ? { type: "http", method: "GET", ...(keys.length ? { queryParams: r.example!.query } : {}) }
        : { type: "http", method: "POST", bodyType: "json", body: r.example?.body ?? {} };
    const fields =
      r.method === "GET"
        ? { queryParams: { type: "object", properties: Object.fromEntries(keys.map((k) => [k, { type: "string" }])) } }
        : { bodyType: { type: "string", enum: ["json"] }, body: { type: "object" } };
    return {
      info: { input },
      schema: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: {
          input: {
            type: "object",
            properties: { type: { type: "string", const: "http" }, method: { type: "string", enum: [r.method] }, ...fields },
            required: ["type", "method"],
            additionalProperties: false,
          },
        },
        required: ["input"],
      },
    };
  }

  const handle = async (c: Context) => {
    const r = d.catalog.get(c.req.param("id")!);
    if (!r) return json(c, 404, { error: "unknown_resource", catalog: `${d.publicUrl}/v1/catalog` });
    if (c.req.method !== r.method) return json(c, 405, { error: `use ${r.method}` });
    const down = unavailable(c, r);
    if (down) return down;
    let body: unknown;
    if (r.method === "POST") {
      try {
        body = await c.req.json();
      } catch {
        return json(c, 400, { error: "invalid_json_body" });
      }
    }
    const prep = prepare(c, r, body);
    if ("error" in prep) return json(c, 400, prep);
    const o = opts(c, r);

    const payHeader = c.req.header("payment-signature") ?? c.req.header("x-payment");
    if (payHeader) return handlePaid(c, r, prep, o, payHeader);
    const pledgeHeader = c.req.header(H.pledge);
    if (pledgeHeader) return handlePledge(c, r, prep, o, pledgeHeader);

    // Unpaid: serve owned/credit-covered requests, otherwise quote with 402.
    const authAgent = await agentFromHeaders(c);
    const agent = authAgent ?? "_anonymous";
    const accepts: PaymentRequirements[] = [];
    const decisions: Record<string, unknown> = {};
    for (const rail of railsFor(o.rail)) {
      const dec = d.engine.decide({ agent, rail: rail.id, key: prep.key, cost: r.cost, maxAgeMs: o.maxAgeMs, maxWaitMs: o.maxWaitMs, maxPrice: o.maxPrice });
      decisions[rail.id] = describe(dec);
      if (dec.kind === "OWNED") return serve(c, dec.purchase, { decision: "OWNED", rail: rail.id });
      if ((dec.kind === "HIT" || dec.kind === "BUY_NOW") && dec.due === 0n && authAgent) {
        return fulfil(c, r, prep, rail, dec, authAgent, { cash: 0n, credit: dec.credit });
      }
      if (dec.kind === "HIT" || dec.kind === "BUY_NOW") accepts.push(...offersOf(rail, dec.due));
      if (dec.kind === "JOIN" || dec.kind === "REJECT") {
        const buyNow = d.engine.decide({ agent, rail: rail.id, key: prep.key, cost: r.cost, maxAgeMs: o.maxAgeMs, maxWaitMs: 0 });
        if (buyNow.kind === "BUY_NOW" || buyNow.kind === "HIT") accepts.push(...offersOf(rail, buyNow.due));
        const s = d.settlements.get(rail.id);
        if (dec.kind === "JOIN" && s) accepts.push(pledgeRequirement(rail, s, prep.key, dec.quote, dec.deadline));
      }
    }
    if (!accepts.length) return json(c, 400, { error: "no_rail", rails: d.rails.all().map((x) => x.id) });
    return paymentRequired(c, r, prep, accepts, decisions);
  };

  function paymentRequired(c: Context, r: Resource, prep: Prepared, accepts: PaymentRequirements[], decisions: Record<string, unknown>) {
    const pr: PaymentRequired = {
      x402Version: 2,
      error: "payment_required",
      resource: resourceInfo(r),
      accepts,
      extensions: JSON.parse(JSON.stringify({ copay: { resource: r.id, key: prep.key, canonical: prep.canonical, decisions }, bazaar: bazaarFor(r) }, bigintJson)),
    };
    return json(c, 402, pr, { "payment-required": encodePaymentRequiredHeader(pr) });
  }

  /**
   * A pledge whose data was bought meanwhile, on a rail where settling one charge costs more gas
   * than the HIT earns: offer the HIT as a plain x402 payment instead (no settlement gas).
   * Nobody was charged for the pledge.
   */
  function hitOffer(c: Context, r: Resource, prep: Prepared, rail: PaymentRail, agent: string, maxAgeMs: number) {
    const dec = d.engine.decide({ agent, rail: rail.id, key: prep.key, cost: r.cost, maxAgeMs, maxWaitMs: 0 });
    if (dec.kind === "OWNED") return serve(c, dec.purchase, { decision: "OWNED", rail: rail.id });
    if (dec.kind !== "HIT" && dec.kind !== "BUY_NOW") return json(c, 408, { error: "pool_not_formed", charged: false });
    const decisions = { [rail.id]: { ...describe(dec), explain: `This data was bought while you waited. Pay the HIT price via x402 ("exact"); your pledge was not charged.` } };
    return paymentRequired(c, r, prep, offersOf(rail, dec.due), decisions);
  }

  async function handlePaid(c: Context, r: Resource, prep: Prepared, o: ReturnType<typeof opts>, header: string) {
    let payload: PaymentPayload;
    try {
      payload = decodePaymentSignatureHeader(header);
    } catch {
      return json(c, 400, { error: "invalid_payment_header" });
    }
    // The facilitator lists what it settles: describe the resource ourselves rather than trusting the client's copy.
    payload = { ...payload, resource: resourceInfo(r), extensions: { ...(payload.extensions ?? {}), bazaar: bazaarFor(r) } };
    const rail = d.rails.byNetwork(payload.accepted?.network);
    if (!rail) return json(c, 400, { error: "unsupported_network", network: payload.accepted?.network });
    const paid = BigInt(payload.accepted.amount);
    const req = rail.requirementsFor?.(payload.accepted.scheme, paid) ?? rail.requirements(paid);
    if (payload.accepted.payTo.toLowerCase() !== req.payTo.toLowerCase() || payload.accepted.asset.toLowerCase() !== req.asset.toLowerCase()) {
      return json(c, 400, { error: "payment_terms_mismatch", expected: req });
    }
    const v = await rail.verify(payload, req);
    // batch-settlement: a client whose channel state is behind gets the server's state to resync and retry.
    if (v.corrective) return json(c, 402, v.corrective, { "payment-required": encodePaymentRequiredHeader(v.corrective) });
    if (!v.ok || !v.payer) return json(c, 402, { error: "payment_invalid", reason: v.reason });

    const agent = v.payer;
    const dec = d.engine.decide({ agent, rail: rail.id, key: prep.key, cost: r.cost, maxAgeMs: o.maxAgeMs, maxWaitMs: 0, maxPrice: undefined });
    if (dec.kind === "OWNED") return serve(c, dec.purchase, { decision: "OWNED", rail: rail.id, note: "already paid; payment not settled" });
    if (dec.kind !== "HIT" && dec.kind !== "BUY_NOW") return json(c, 409, { error: "unexpected_decision", decision: dec.kind });
    if (paid + dec.credit < dec.quote.total) {
      return json(c, 402, { error: "price_changed", ...describe(dec) }, {});
    }
    return fulfil(c, r, prep, rail, dec, agent, { cash: paid, credit: paid >= dec.quote.total ? 0n : dec.quote.total - paid, payload, req });
  }

  /** Fetch upstream if needed, settle the payment only once data is in hand, commit, serve. */
  async function fulfil(
    c: Context,
    r: Resource,
    prep: Prepared,
    rail: PaymentRail,
    dec: Extract<Decision, { kind: "HIT" | "BUY_NOW" }>,
    agent: string,
    pay: { cash: Micros; credit: Micros; payload?: PaymentPayload; req?: PaymentRequirements },
  ) {
    let decision: Decision = dec;
    if (dec.kind === "BUY_NOW") {
      const flightKey = `${rail.id}|${prep.key}`;
      const pending = inflight.get(flightKey);
      if (pending) {
        await pending.catch(() => {});
        decision = d.engine.decide({ agent, rail: rail.id, key: prep.key, cost: r.cost, maxAgeMs: Number.MAX_SAFE_INTEGER, maxWaitMs: 0 });
      }
    }

    if (decision.kind === "OWNED") return serve(c, decision.purchase, { decision: "OWNED", rail: rail.id });
    if (decision.kind === "HIT") {
      const settled = await settleIfPaid(rail, pay);
      if (!settled.ok) return json(c, 402, { error: "settlement_failed", reason: settled.reason });
      const res = d.engine.commitHit(agent, decision.purchase.id, { cash: pay.cash, credit: pay.credit, tx: settled.tx });
      addSavings(rail.id, decision.purchase.cost + feeOf(d.engine, decision.purchase.cost), res.quote.total);
      log("hit", { rail: rail.id, resource: r.id, agent, paid: formatUsd(res.quote.total), rebates: res.rebates.length });
      return serve(c, decision.purchase, { decision: "HIT", rail: rail.id, position: res.quote.position, paidUsd: formatUsd(res.quote.total), creditUsedUsd: formatUsd(pay.credit), tx: settled.tx, rebatesTo: res.rebates.length }, paymentResponse(rail, settled.tx, agent, settled.response));
    }
    if (decision.kind !== "BUY_NOW") return json(c, 409, { error: "unexpected_decision", decision: decision.kind });

    const flightKey = `${rail.id}|${prep.key}`;
    let release!: () => void;
    inflight.set(flightKey, new Promise<void>((res) => (release = res)));
    try {
      let up;
      try {
        up = await buyUpstream(r, prep.spec);
      } catch (e) {
        if (e instanceof BudgetExceeded) return json(c, 503, { error: "daily_budget_reached", reason: e.message, charged: false, retryAfterSeconds: 3600 });
        log("upstream_failed", { resource: r.id, error: (e as Error).message });
        // 503, not 502: Cloudflare replaces an origin's 502/504 body with its own HTML page, and agents need this JSON.
        if (e instanceof PayeeMismatch) return json(c, 503, { error: "payee_mismatch", reason: e.message, ens: r.ens, charged: false });
        return json(c, 503, { error: "upstream_failed", reason: (e as Error).message, upstreamStatus: e instanceof UpstreamError ? e.status : undefined, charged: false });
      }
      const settled = await settleIfPaid(rail, pay);
      if (!settled.ok) return json(c, 402, { error: "settlement_failed", reason: settled.reason });
      const p = d.engine.commitBuyNow(
        { agent, rail: rail.id, key: prep.key, cost: up.res.cost, ttlMs: r.ttlMs, fetchedAt: up.fetchedAt, upstreamTx: up.res.tx, upstreamTxNetwork: up.res.txNetwork },
        { cash: pay.cash, credit: pay.credit, tx: settled.tx },
      );
      remember(p, { resource: r.id, status: up.res.status, contentType: up.res.contentType, body: up.res.body });
      log("buy_now", { rail: rail.id, resource: r.id, agent, paid: formatUsd(decision.quote.total), upstreamCost: formatUsd(up.res.cost) });
      return serve(c, p, { decision: "BUY_NOW", rail: rail.id, position: 1, paidUsd: formatUsd(decision.quote.total), creditUsedUsd: formatUsd(pay.credit), tx: settled.tx, upstreamTx: up.res.tx }, paymentResponse(rail, settled.tx, agent, settled.response));
    } finally {
      inflight.delete(flightKey);
      release();
    }
  }

  async function settleIfPaid(rail: PaymentRail, pay: { cash: Micros; payload?: PaymentPayload; req?: PaymentRequirements }): Promise<SettleResult> {
    if (pay.cash === 0n || !pay.payload || !pay.req) return { ok: true, tx: undefined };
    const s = await rail.settle(pay.payload, pay.req);
    return s;
  }

  function paymentResponse(rail: PaymentRail, tx: string | undefined, payer: string, response?: SettleResponse): Record<string, string> {
    // batch-settlement vouchers settle without a transaction, but the client needs the response's channel state.
    if (response) return { "payment-response": encodePaymentResponseHeader({ ...response, payer: response.payer ?? payer }) };
    if (!tx) return {};
    return { "payment-response": encodePaymentResponseHeader({ success: true, transaction: tx, network: rail.network as never, payer }) };
  }

  // ── Pools (JOIN) ──────────────────────────────────────────────────────────

  async function handlePledge(c: Context, r: Resource, prep: Prepared, o: ReturnType<typeof opts>, header: string) {
    let parsed: { rail?: string; authorization: Record<string, string> };
    try {
      parsed = JSON.parse(Buffer.from(header, "base64").toString("utf8"));
    } catch {
      return json(c, 400, { error: "invalid_pledge_header", hint: "base64(JSON {rail, authorization:{payer,key,maxAmount,deadline,nonce,signature}})" });
    }
    const rail = (parsed.rail && (d.rails.byId(parsed.rail) ?? d.rails.byNetwork(parsed.rail))) || railsFor(o.rail)[0];
    const s = rail && d.settlements.get(rail.id);
    if (!rail || !s) return json(c, 400, { error: "pools_not_supported_on_rail" });
    const a = parsed.authorization;
    const auth: SignedAuthorization = {
      payer: getAddress(a.payer!),
      key: a.key as Hex,
      maxAmount: BigInt(a.maxAmount!),
      deadline: BigInt(a.deadline!),
      nonce: BigInt(a.nonce!),
      signature: a.signature as Hex,
    };
    if (auth.key !== prep.key) return json(c, 400, { error: "pledge_key_mismatch", expected: prep.key });
    if (!(await verifyAuthorization(s.rail, auth))) return json(c, 400, { error: "invalid_pledge_signature" });
    const waitMs = o.maxWaitMs || Math.min(60_000, maxWaitCapMs);
    const deadline = Math.min(now() + waitMs, Number(auth.deadline) * 1000 - 5_000);
    if (deadline <= now()) return json(c, 400, { error: "pledge_deadline_too_soon" });

    const agent = auth.payer.toLowerCase();
    // A fresh purchase may already exist: take it immediately if the pledge covers the HIT price.
    const dec = d.engine.decide({ agent, rail: rail.id, key: prep.key, cost: r.cost, maxAgeMs: o.maxAgeMs, maxWaitMs: waitMs, maxPrice: auth.maxAmount });
    if (dec.kind === "OWNED") return serve(c, dec.purchase, { decision: "OWNED", rail: rail.id });
    if (dec.kind === "HIT" && d.engine.settleGas(rail.id)) return hitOffer(c, r, prep, rail, agent, o.maxAgeMs);
    if (dec.kind === "HIT") {
      try {
        const rcpt = await settle(s, keccakId(`hit|${dec.purchase.id}|${agent}`), prep.key, dec.quote.total, [toCharge(auth, dec.quote.total)]);
        const res = d.engine.commitHit(agent, dec.purchase.id, { cash: dec.quote.total, credit: 0n, tx: rcpt.hash });
        addSavings(rail.id, dec.purchase.cost + feeOf(d.engine, dec.purchase.cost), res.quote.total);
        return serve(c, dec.purchase, { decision: "HIT", via: "pledge", rail: rail.id, position: res.quote.position, paidUsd: formatUsd(res.quote.total), tx: rcpt.hash });
      } catch (e) {
        return json(c, 402, { error: "pledge_settlement_failed", reason: (e as Error).message });
      }
    }

    const pledge = d.engine.pledge({ agent, rail: rail.id, key: prep.key, maxPrice: auth.maxAmount, deadline, auth }, r.cost);
    const meta: PledgeMeta = { pledge, resource: r, spec: prep.spec, canonical: prep.canonical, maxAgeMs: o.maxAgeMs, waiters: [] };
    pledges.set(pledge.id, meta);
    log("pledge", { rail: rail.id, resource: r.id, agent, maxPrice: formatUsd(auth.maxAmount), poolSize: d.engine.poolFor(rail.id, prep.key, r.cost).size });

    const outcome = await new Promise<PledgeOutcome>((resolve) => {
      if (meta.outcome) return resolve(meta.outcome);
      meta.waiters.push(resolve);
      setTimeout(() => resolve(meta.outcome ?? { status: "expired" }), deadline - now() + 15_000).unref?.();
    });
    if (outcome.status === "filled") {
      const p = d.engine.purchases.get(outcome.purchaseId)!;
      if (outcome.via === "hit") {
        return serve(c, p, { decision: "HIT", via: "pledge", rail: rail.id, position: outcome.quote.position, paidUsd: formatUsd(outcome.quote.total), tx: outcome.tx });
      }
      return serve(c, p, { decision: "JOIN", rail: rail.id, groupSize: p.consumers.length, paidUsd: formatUsd(outcome.quote.total), tx: outcome.tx });
    }
    if (outcome.status === "hit_available") return hitOffer(c, r, prep, rail, agent, o.maxAgeMs);
    if (outcome.status === "expired") return json(c, 408, { error: "pool_not_formed", charged: false, pledgeId: pledge.id });
    return json(c, 503, { error: "pool_failed", reason: outcome.reason, charged: false });
  }

  function resolvePledge(id: string, outcome: PledgeOutcome) {
    const m = pledges.get(id);
    if (!m) return;
    m.outcome = outcome;
    for (const w of m.waiters.splice(0)) w(outcome);
    setTimeout(() => pledges.delete(id), 60_000).unref?.();
  }

  /** Fire ready pools: one upstream purchase, one atomic settlement for all members. */
  /**
   * A waiting pledge whose data got bought meanwhile (by a buy-now agent or another pool) takes
   * that purchase at the HIT price instead of buying the same response again.
   */
  async function absorbPledgesIntoPurchases(): Promise<void> {
    for (const m of [...pledges.values()]) {
      if (m.outcome) continue;
      const pl = m.pledge;
      const s = d.settlements.get(pl.rail);
      const fresh = d.engine.freshestFor(pl.rail, pl.key, m.maxAgeMs);
      if (!s || !fresh || fresh.hasConsumer(pl.agent)) continue;
      const q = fresh.quoteNext();
      if (q.total > pl.maxPrice) continue;
      d.engine.poolFor(pl.rail, pl.key, m.resource.cost).remove(pl.id);
      // Where gas costs money, the waiting agent pays the HIT via x402 instead (see hitOffer).
      if (d.engine.settleGas(pl.rail)) {
        resolvePledge(pl.id, { status: "hit_available", purchaseId: fresh.id });
        continue;
      }
      try {
        const rcpt = await settle(s, keccakId(`hit|${fresh.id}|${pl.agent}`), pl.key, q.total, [toCharge(pl.auth as SignedAuthorization, q.total)]);
        const res = d.engine.commitHit(pl.agent, fresh.id, { cash: q.total, credit: 0n, tx: rcpt.hash });
        addSavings(pl.rail, fresh.cost + feeOf(d.engine, fresh.cost), res.quote.total);
        resolvePledge(pl.id, { status: "filled", via: "hit", purchaseId: fresh.id, quote: res.quote, tx: rcpt.hash });
        log("pledge_hit", { rail: pl.rail, agent: pl.agent, paid: formatUsd(res.quote.total), position: res.quote.position });
      } catch (e) {
        resolvePledge(pl.id, { status: "failed", reason: (e as Error).message });
      }
    }
  }

  async function unfundedMembers(s: SettlementClient, members: Pledge[], amount: bigint): Promise<Pledge[]> {
    const checks = await Promise.all(
      members.map(async (m) => {
        const a = getAddress(m.agent);
        const [bal, allow] = await Promise.all([s.tokenBalance(a), s.allowance(a)]);
        return bal < amount || allow < amount ? m : undefined;
      }),
    );
    return checks.filter((m): m is Pledge => !!m);
  }

  /** Settle on-chain and book the gas it cost CoPay. */
  async function settle(s: SettlementClient, ...args: Parameters<SettlementClient["settle"]>): Promise<TxReceipt> {
    const rcpt = await s.settle(...args);
    const cost = d.gasCost?.(s.rail.id, rcpt);
    if (cost) d.engine.recordCost(s.rail.id, "gas", cost, `settle:${args[0]}`, rcpt.hash);
    return rcpt;
  }

  async function runPools(): Promise<void> {
    await absorbPledgesIntoPurchases();
    const { ready, expired } = d.engine.tick();
    for (const p of expired) resolvePledge(p.id, { status: "expired" });
    for (const { pool, solution } of ready) {
      const s = d.settlements.get(pool.rail);
      const first = pledges.get(solution.members[0]!.id);
      if (!s || !first) continue;
      let members = solution.members;
      let quote = solution.quote;
      try {
        // Pre-flight: drop members who can no longer pay (balance / allowance), then re-solve.
        for (let i = 0; i < 3; i++) {
          const broke = await unfundedMembers(s, members, quote.total);
          if (!broke.length) break;
          for (const m of broke) {
            pool.remove(m.id);
            resolvePledge(m.id, { status: "failed", reason: "insufficient balance or allowance at settlement" });
            log("pledge_dropped", { rail: pool.rail, agent: m.agent, reason: "unfunded" });
          }
          const again = pool.solve();
          if (!again) {
            members = [];
            break;
          }
          members = again.members;
          quote = again.quote;
        }
        if (!members.length) continue;
        const up = (await buyUpstream(first.resource, first.spec)).res;
        for (let attempt = 0; attempt < 3 && members.length; attempt++) {
          const purchaseIdSeed = `${pool.rail}|${pool.key}|${now()}|${attempt}`;
          const charges = members.map((m) => toCharge(m.auth as SignedAuthorization, quote.total));
          try {
            const rcpt = await settle(s, keccakId(purchaseIdSeed), pool.key, quote.total * BigInt(members.length), charges);
            // Book exactly the gas share that was charged ({base: 0, perMember: share} reproduces it).
            const gas = { base: 0n, perMember: quote.gas };
            const p = d.engine.commitGroup({ pool, members, cost: up.cost, ttlMs: first.resource.ttlMs, fetchedAt: now(), upstreamTx: up.tx, upstreamTxNetwork: up.txNetwork, settleTx: rcpt.hash, gas });
            remember(p, { resource: first.resource.id, status: up.status, contentType: up.contentType, body: up.body });
            const buyNow = p.cost + feeOf(d.engine, p.cost);
            for (const m of members) {
              addSavings(pool.rail, buyNow, quote.total);
              resolvePledge(m.id, { status: "filled", via: "pool", purchaseId: p.id, quote, tx: rcpt.hash });
            }
            log("pool_fired", { rail: pool.rail, members: members.length, each: formatUsd(quote.total), tx: rcpt.hash });
            break;
          } catch (e) {
            // Drop the offending pledge (revoked allowance, spent nonce, ...) and re-solve.
            const bad = e instanceof SettlementRejected ? e.revert.charge?.payer?.toLowerCase() : undefined;
            if (!bad) throw e;
            const drop = members.find((m) => m.agent === bad)!;
            pool.remove(drop.id);
            resolvePledge(drop.id, { status: "failed", reason: (e as Error).message });
            const again = pool.solve();
            if (!again) break;
            members = again.members;
            quote = again.quote;
          }
        }
      } catch (e) {
        log("pool_failed", { rail: pool.rail, error: (e as Error).message });
        for (const m of members) {
          pool.remove(m.id);
          resolvePledge(m.id, { status: "failed", reason: (e as Error).message });
        }
      }
    }
  }

  app.get("/v1/r/:id", handle);
  app.post("/v1/r/:id", handle);

  app.get("/v1/pledges/:id", (c) => {
    const m = pledges.get(c.req.param("id"));
    if (!m) return json(c, 404, { error: "unknown_pledge" });
    return json(c, 200, { id: m.pledge.id, resource: m.resource.id, status: m.outcome?.status ?? "pending", deadline: new Date(m.pledge.deadline).toISOString() });
  });

  // ── Accounts & credits ────────────────────────────────────────────────────

  app.get("/v1/account/:address", (c) => {
    const who = c.req.param("address").toLowerCase();
    const credits = Object.fromEntries(d.rails.all().map((r) => [r.id, formatUsd(d.engine.ledger.creditOf(who, r.id))]));
    const history = d.engine.ledger
      .entries()
      .filter((e) => "agent" in e && e.agent.toLowerCase() === who)
      .slice(-50)
      .map((e) => ({ ...e, amountUsd: formatUsd(e.amount) }));
    return json(c, 200, { agent: who, creditsUsd: credits, history });
  });

  const withdrawing = new Set<string>();
  app.post("/v1/withdraw", async (c) => {
    const agent = await agentFromHeaders(c);
    if (!agent) return json(c, 401, { error: "agent_auth_required" });
    const { rail: railId } = (await c.req.json().catch(() => ({}))) as { rail?: string };
    const rail = railsFor(railId)[0];
    if (!rail) return json(c, 400, { error: "unknown_rail", rails: d.rails.all().map((x) => x.id) });
    const s = d.settlements.get(rail.id);
    if (!s && !rail.payout) return json(c, 400, { error: "withdraw_not_supported_on_rail" });
    // One withdrawal per agent and rail at a time: the credit is only debited once the transfer lands.
    const lock = `${rail.id}:${agent}`;
    if (withdrawing.has(lock)) return json(c, 409, { error: "withdrawal_in_progress" });
    withdrawing.add(lock);
    try {
      const amount = d.engine.ledger.creditOf(agent, rail.id);
      if (amount === 0n) return json(c, 400, { error: "no_credit" });
      // Prefer the rail's native transfer (on Hedera: HTS, cheaper than the ERC-20 facade).
      const tx = rail.payout ? await rail.payout(agent, amount) : (await s!.payout(getAddress(agent), amount)).hash;
      d.engine.ledger.record({ type: "payout", rail: rail.id, agent, amount, ref: "withdraw", tx });
      log("withdraw", { rail: rail.id, agent, amount: formatUsd(amount), tx });
      return json(c, 200, { paidUsd: formatUsd(amount), tx, explorer: rail.explorerTx(tx) });
    } catch (e) {
      log("withdraw_failed", { rail: rail.id, agent, error: (e as Error).message });
      return json(c, 503, { error: "withdraw_failed", reason: (e as Error).message, credited: true });
    } finally {
      withdrawing.delete(lock);
    }
  });

  // ── Stats (dashboard) ─────────────────────────────────────────────────────

  app.get("/v1/stats", (c) => {
    // The engine holds live purchases only; the store has the lifetime totals.
    const purchases = [...d.engine.purchases.values()];
    const totals = d.store?.purchaseTotals() ?? { purchases: purchases.length, consumers: purchases.reduce((s, p) => s + p.consumers.length, 0) };
    const history = d.store
      ? d.store.recentPurchases().map(({ snapshot, resource }) => ({ purchase: Purchase.restore(snapshot), resource }))
      : purchases.sort((a, b) => b.fetchedAt - a.fetchedAt).slice(0, 15).map(purchase => ({ purchase, resource: responses.resource(purchase.id) }));
    return json(c, 200, {
      audit: d.audit,
      rails: d.rails.all().map((r) => {
        const b = d.engine.ledger.books(r.id);
        return {
          id: r.id,
          network: r.network,
          token: r.tokenSymbol,
          books: Object.fromEntries(Object.entries(b).map(([k, v]) => [k, typeof v === "bigint" ? formatUsd(v) : Object.fromEntries(Object.entries(v).map(([kk, vv]) => [kk, formatUsd(vv as bigint)]))])),
          savingsUsd: formatUsd(savings.byRail.get(r.id) ?? 0n),
        };
      }),
      purchases: totals.purchases,
      consumers: totals.consumers,
      openPools: [...d.engine.pools.values()].map((p) => ({ rail: p.rail, key: p.key, pledges: p.size })),
      savingsUsd: formatUsd(savings.total),
      recentPurchases: history
        .map(({ purchase: p, resource }) => ({
          id: p.id,
          resource,
          rail: p.rail,
          ageSeconds: Math.max(0, Math.round((now() - p.fetchedAt) / 1000)),
          consumers: p.consumers.length,
          costUsd: formatUsd(p.cost),
          collectedUsd: formatUsd(p.totalNet() + p.totalFees()),
          marginUsd: formatUsd(p.margin()),
          ...purchaseReceipts.forPurchase(p.id, p.rail),
        })),
      recent: d.engine.ledger
        .entries()
        .slice(-100)
        .reverse()
        .map((e) => ({ ...e, amountUsd: formatUsd(e.amount), explorer: ledgerExplorer(e, d.rails) })),
    });
  });

  app.get("/llms.txt", (c) => c.text(llmsTxt(d)));
  if (d.mcpRegistryAuth) app.get("/.well-known/mcp-registry-auth", (c) => c.text(d.mcpRegistryAuth!));
  app.get("/SKILL.md", (c) => c.body(skillMd(d), 200, { "content-type": "text/markdown; charset=utf-8" }));
  app.get("/openapi.json", (c) => c.json(openapi(d)));
  app.get("/dashboard", (c) => c.html(dashboardHtml(d.name ?? "CoPay")));
  if (d.onboarding?.size)
    mountOnboarding(app, {
      settlements: d.settlements,
      rails: d.onboarding,
      now,
      log,
      bookCost: (rail, amount, ref, tx) => d.engine.recordCost(rail, "gas", amount, ref, tx),
      sponsor: d.onboardSponsor,
      sponsorFrom: (rail) => d.engine.ledger.books(rail).profit,
    });
  const registration = () => agentRegistration({ ...d.identity, publicUrl: d.publicUrl, ensName: d.ensName, mcp: d.hostedMcp !== false });
  app.get("/.well-known/agent-registration.json", (c) => c.json(registration(), 200, { "access-control-allow-origin": "*", "cache-control": "max-age=300" }));
  app.get("/icon.svg", (c) => c.body(ICON_SVG, 200, { "content-type": "image/svg+xml", "cache-control": "max-age=86400" }));
  if (d.hostedMcp !== false) mountHostedMcp(app, { catalog: d.catalog, publicUrl: d.publicUrl, name: "copay", log });
  if (d.submissions) mountSubmissions(app, { catalog: d.catalog, store: d.store, publicUrl: d.publicUrl, policy: () => d.engine.policy, now, log, ens: d.ens }, d.submissions);

  // ENS: what this instance's name says (and whether it matches), and a verifier for any agent name.
  if (d.ens) {
    const ens = d.ens;
    app.get("/v1/ens", async (c) => json(c, 200, await ens.status()));
    // CCIP-Read (ERC-3668) for <listing>.services.<name>: CoPayOffchainResolver sends clients here and
    // accepts the answer only with the operator key's signature. Open to browsers (the ENS app).
    const ccipCors = { "access-control-allow-origin": "*", "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type" };
    app.options("/v1/ens/ccip", () => new Response(null, { status: 204, headers: ccipCors }));
    app.post("/v1/ens/ccip", async (c) => {
      const body = (await c.req.json().catch(() => undefined)) as { sender?: string; data?: string } | undefined;
      if (!ens.ccip || !body?.sender || !/^0x[0-9a-fA-F]*$/.test(body.data ?? "")) return c.json({ message: "expected {sender, data}" }, 400, ccipCors);
      try {
        return c.json({ data: await ens.ccip(body.sender, body.data as Hex) }, 200, ccipCors);
      } catch (e) {
        const status = (e as { status?: number }).status === 503 ? 503 : 400;
        return c.json({ message: (e as Error).message }, status, ccipCors);
      }
    });
    const verifies: number[] = [];
    app.get("/v1/verify/:name", async (c) => {
      const t = now();
      while (verifies.length && verifies[0]! < t - 60_000) verifies.shift();
      if (verifies.length >= 30) return json(c, 429, { error: "too_many_verifications", retryAfterSeconds: 60 });
      verifies.push(t);
      try {
        return json(c, 200, await ens.verify(c.req.param("name")));
      } catch (e) {
        return json(c, 400, { error: "verify_failed", reason: (e as Error).message });
      }
    });
  }

  return {
    app,
    runPools,
    prune,
    pledges,
  };

  // ── request prep ──────────────────────────────────────────────────────────

  function prepare(c: Context, r: Resource, body: unknown): Prepared | { error: string } {
    const q = Object.fromEntries(Object.entries(c.req.query()).filter(([k]) => !RESERVED_QUERY.has(k)));
    try {
      const spec = buildRequest(r, q, body);
      const { key, canonical } = requestKey(spec, r.rules);
      return { spec, key, canonical };
    } catch (e) {
      if (e instanceof UpstreamInputError) return { error: e.message };
      throw e;
    }
  }
}

type Prepared = { spec: ReturnType<typeof buildRequest>; key: Hex; canonical: string };

export function agentAuthMessage(method: string, pathWithQuery: string, ts: string | number): string {
  return `copay:v1:${ts}:${method.toUpperCase()}:${pathWithQuery}`;
}

function feeOf(engine: CoPayEngine, cost: Micros): Micros {
  const f = (cost * BigInt(engine.policy.feeBps)) / 10_000n;
  return f > engine.policy.feeMin ? f : engine.policy.feeMin;
}

function keccakId(seed: string): Hex {
  return keccak256(toBytes(seed));
}

function bigintJson(_k: string, v: unknown) {
  return typeof v === "bigint" ? v.toString() : v;
}

function llmsTxt(d: GatewayDeps): string {
  const items = d.catalog
    .list()
    .map((r) => `- ${r.id} (${r.method}) — ${r.title}. Upstream $${formatUsd(r.cost)}; default max age ${r.defaultMaxAgeMs / 1000}s, up to ${r.ttlMs / 1000}s. ${d.publicUrl}/v1/r/${r.id}`)
    .join("\n");
  return `# ${d.name ?? "CoPay"}${d.ensName ? ` (${d.ensName})` : ""}

> Pooled API purchasing for AI agents. Many agents need the same paid API responses; CoPay buys each response once and splits the cost. Pay per request via x402.

## How to use
1. GET ${d.publicUrl}/v1/catalog to see resources.
2. Request ${d.publicUrl}/v1/r/{id}?{params} with headers:
   - CoPay-Max-Age: seconds (oldest response you accept; up to the resource's ttlSeconds, usually ${d.catalog.maxReuseMs / 1000}; older is cheaper)
   - CoPay-Max-Wait: seconds (0 = buy now; >0 = willing to pool)
   - CoPay-Max-Price: USD cap
3. You get HTTP 402 (x402 v2). The \`extensions.copay.decisions\` field explains the price:
   - HIT: a fresh enough response exists; pay an equal share.
   - BUY_NOW: pay full price now; later reusers rebate you (credits).
   - JOIN: sign the "copay-pledge" EIP-712 Authorization and resend it in the CoPay-Pledge header; the request waits until the pool fires (charged once, atomically) or lapses (never charged).
4. Pay the "exact" requirement with any x402 client and retry with PAYMENT-SIGNATURE.
5. Credits: GET ${d.publicUrl}/v1/account/{address}; they're spent automatically when you sign requests with CoPay-Agent/CoPay-Timestamp/CoPay-Signature (EIP-191 over \`copay:v1:{ts}:{METHOD}:{path?query}\`), or withdrawn via POST ${d.publicUrl}/v1/withdraw.
${d.submissions ? `6. API providers: POST ${d.publicUrl}/v1/upstreams {"url": "https://your.api/…"} lists your x402 endpoint (exact, ${d.submissions.pay.summary()}); see SKILL.md.\n` : ""}

No install needed: plain HTTP + any x402 client. Agent skill: ${d.publicUrl}/SKILL.md · OpenAPI: ${d.publicUrl}/openapi.json${d.hostedMcp !== false ? `
Hosted MCP (streamable HTTP, no install): ${d.publicUrl}/mcp. Tools copay_catalog, copay_quote, copay_fetch (paid with x402 over MCP: \`_meta["x402/payment"]\`), copay_account, copay_stats.` : ""}
Optional local MCP server / SDK for pools and credits (see SKILL.md)

## Rails
${d.rails
  .all()
  .map((r) => `- ${r.id}: x402 exact on ${r.network} in ${r.tokenSymbol}${d.settlements.get(r.id) ? `; pools via CoPaySettlement ${d.settlements.get(r.id)!.rail.settlement}` : ""}`)
  .join("\n")}

## Resources
${items}
`;
}

/** A new purchase would exceed CoPay's daily spending cap (nobody is charged). */
class BudgetExceeded extends Error {}
