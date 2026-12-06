import { AsyncLocalStorage } from "node:async_hooks";
import { decodePaymentResponseHeader } from "@x402/core/http";
import { formatUsd, type KeyRules, type Micros, type RequestSpec } from "@copay/core";

/** A poolable upstream resource CoPay resells. */
export interface Resource {
  id: string;
  title: string;
  description: string;
  method: "GET" | "POST";
  /** Upstream URL; `:name` segments are filled from query params of the same name. */
  url: string;
  kind: "x402" | "http";
  /** What one upstream call costs CoPay (x402: the upstream's 402 amount). */
  cost: Micros;
  /**
   * Longest CoPay reuses one response: the oldest data an agent can ask for with CoPay-Max-Age.
   * The catalog's cap (24 h by default) unless a submission or curated listing sets less.
   */
  ttlMs: number;
  /** Freshness used when the agent doesn't say (CoPay-Max-Age); per kind of data, within `ttlMs`. */
  defaultMaxAgeMs: number;
  rules?: KeyRules;
  /** Example query / body for docs and demo agents. */
  example?: { query?: Record<string, string>; body?: unknown };
  /** Where it came from (static catalog, bazaar listing, ...). */
  source: string;
  /** Upstream x402 network, for x402 resources. */
  upstreamNetwork?: string;
  /** Upstream x402 asset and atomic price; `cost` is their USD value (re-priced for volatile assets). */
  upstreamAsset?: string;
  upstreamAmount?: string;
  tags?: string[];
  /** x402 bazaar discovery info (`extensions.bazaar`) from the upstream listing, re-used for CoPay's own listing. */
  discovery?: { info: unknown; schema?: unknown };
  /**
   * ENS name that pins who CoPay pays for this resource: its addr record for the upstream network must
   * equal the 402's `payTo`, or CoPay refuses to pay (and nobody is charged).
   */
  ens?: string;
  /**
   * How the payee was established: `ens` = the provider's own name says so (it holds the key);
   * `pinned` = CoPay published the payee it saw at first probe under its providers subtree.
   */
  payeeBy?: "ens" | "pinned";
}

export interface UpstreamResult {
  status: number;
  contentType: string;
  body: Uint8Array;
  /** What CoPay actually paid upstream. */
  cost: Micros;
  /** Upstream payment transaction, if any. */
  tx?: string;
  /** Network reported by the upstream settlement receipt, never inferred from the buyer's rail. */
  txNetwork?: string;
}

export type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;

/** Fill `:param` path segments and append the rest as query string. */
export function buildRequest(r: Resource, query: Record<string, string>, body?: unknown): RequestSpec {
  const rest = { ...query };
  const url = r.url.replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, (_, name: string) => {
    const v = rest[name];
    if (v === undefined) throw new UpstreamInputError(`missing path parameter "${name}"`);
    delete rest[name];
    return encodeURIComponent(v);
  });
  return { method: r.method, url, query: rest, body: r.method === "POST" ? body : undefined };
}

export class UpstreamInputError extends Error {}

export class UpstreamError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** The upstream asked to be paid somewhere its ENS name doesn't say (or the name can't be resolved). CoPay didn't pay. */
export class PayeeMismatch extends UpstreamError {
  constructor(
    message: string,
    readonly expected?: string,
    readonly got?: string,
  ) {
    super(message, 502);
  }
}

/**
 * Fetches upstream once per purchase. `paidFetch` pays x402 upstreams with CoPay's own wallet;
 * `plainFetch` is for free / API-key upstreams.
 */
export class Upstream {
  constructor(
    private readonly paidFetch: Fetcher,
    private readonly plainFetch: Fetcher = fetch,
    /** Values what an upstream payment cost in USD (for assets other than USD stablecoins). */
    private readonly pay?: UpstreamPayments,
    /** The payee a resource's ENS name publishes for its upstream network (throws when it can't be resolved). */
    private readonly payeeFor?: (r: Resource) => Promise<string | undefined>,
  ) {}

  async fetch(r: Resource, spec: RequestSpec): Promise<UpstreamResult> {
    const u = new URL(spec.url);
    for (const [k, v] of Object.entries(spec.query ?? {})) if (v !== undefined) u.searchParams.append(k, String(v));
    const init: RequestInit = {
      method: spec.method ?? "GET",
      headers: spec.body === undefined ? { accept: "application/json" } : { accept: "application/json", "content-type": "application/json" },
      body: spec.body === undefined ? undefined : JSON.stringify(spec.body),
      signal: AbortSignal.timeout(60_000),
    };
    // Never pay an upstream more than its listing says (+25% for rate drift on volatile assets):
    // a provider that raises its price after listing gets refused, and the agent isn't charged.
    // An ENS-pinned resource is only paid to the payee its name publishes.
    let payee: string | undefined;
    if (r.kind === "x402" && r.ens) {
      if (!this.payeeFor || !this.pay) throw new PayeeMismatch(`${r.ens} pins this upstream's payee, but ENS checks are off`);
      try {
        payee = await this.payeeFor(r);
      } catch (e) {
        throw new PayeeMismatch(`could not resolve ${r.ens}: ${(e as Error).message}`);
      }
      if (!payee) throw new PayeeMismatch(`${r.ens} publishes no payee for ${r.upstreamNetwork}`);
    }
    let res: Response;
    if (r.kind === "x402" && this.pay) {
      const guard: PayGuard = { payee };
      try {
        res = await this.pay.withCap(r.cost + r.cost / 4n, () => this.paidFetch(u.toString(), init), guard);
      } catch (e) {
        if (guard.mismatch) throw new PayeeMismatch(`upstream asked to be paid to ${guard.mismatch}, but ${r.ens} says ${payee}; not paid`, payee, guard.mismatch);
        throw e;
      }
      if (guard.mismatch && res.status === 402) throw new PayeeMismatch(`upstream asked to be paid to ${guard.mismatch}, but ${r.ens} says ${payee}; not paid`, payee, guard.mismatch);
    } else res = r.kind === "x402" ? await this.paidFetch(u.toString(), init) : await this.plainFetch(u.toString(), init);
    const body = new Uint8Array(await res.arrayBuffer());
    if (!res.ok) throw new UpstreamError(`upstream ${res.status}: ${new TextDecoder().decode(body.slice(0, 300))}`, res.status);
    let cost = r.cost;
    let tx: string | undefined;
    let txNetwork: string | undefined;
    const pr = res.headers.get("payment-response") ?? res.headers.get("x-payment-response");
    if (pr) {
      try {
        const s = decodePaymentResponseHeader(pr) as { transaction?: string; network?: string; amount?: string };
        tx = typeof s.transaction === "string" && s.transaction.trim() ? s.transaction : undefined;
        if (tx && typeof s.network === "string" && /^[a-z0-9-]+:[a-zA-Z0-9_-]+$/.test(s.network)) txNetwork = s.network;
        if (s.amount) cost = (r.upstreamNetwork && r.upstreamAsset ? this.pay?.usd(r.upstreamNetwork, r.upstreamAsset, BigInt(s.amount)) : BigInt(s.amount)) ?? cost;
      } catch {
        /* keep catalog cost */
      }
    }
    return { status: res.status, contentType: res.headers.get("content-type") ?? "application/octet-stream", body, cost, tx, txNetwork };
  }
}

/** Consecutive upstream failures before a resource is suspended, and for how long. */
export const SUSPEND_AFTER_FAILURES = 3;
export const SUSPEND_MS = 30 * 60_000;

export class Catalog {
  private readonly items = new Map<string, Resource>();
  private readonly health = new Map<string, { fails: number; until: number }>();

  constructor(
    resources: Resource[] = [],
    private readonly now: () => number = Date.now,
    /** Longest CoPay reuses any response (caps every resource's `ttlMs`). */
    readonly maxReuseMs: number = DEFAULT_MAX_REUSE_MS,
  ) {
    for (const r of resources) this.add(r);
  }

  /** The resource with its reuse window capped at `maxReuseMs` (and its default freshness within it). */
  fit(r: Resource): Resource {
    const ttlMs = Math.min(r.ttlMs, this.maxReuseMs);
    return ttlMs === r.ttlMs && r.defaultMaxAgeMs <= ttlMs ? r : { ...r, ttlMs, defaultMaxAgeMs: Math.min(r.defaultMaxAgeMs, ttlMs) };
  }

  /**
   * An upstream that keeps failing (down, DNS gone, 5xx) is hidden from the catalog and not bought
   * for SUSPEND_MS; afterwards one request may try it again (and a success clears it).
   */
  reportFailure(id: string): void {
    const h = this.health.get(id) ?? { fails: 0, until: 0 };
    h.fails++;
    if (h.fails >= SUSPEND_AFTER_FAILURES) h.until = this.now() + SUSPEND_MS;
    this.health.set(id, h);
  }

  reportSuccess(id: string): void {
    this.health.delete(id);
  }

  /** Take a resource out of the catalog for `ms` at once (e.g. its payee no longer matches its ENS name). */
  suspend(id: string, ms: number = SUSPEND_MS): void {
    this.health.set(id, { fails: SUSPEND_AFTER_FAILURES, until: this.now() + ms });
  }

  /** Every resource, including suspended ones. */
  all(): Resource[] {
    return [...this.items.values()];
  }

  /** Unix ms until which the resource is suspended, or 0. */
  suspendedUntil(id: string): number {
    const until = this.health.get(id)?.until ?? 0;
    return until > this.now() ? until : 0;
  }

  add(r: Resource): void {
    this.items.set(r.id, this.fit(r));
  }

  /** Re-value upstream prices in volatile assets (HBAR) at the current rate. */
  reprice(pay: UpstreamPayments): void {
    for (const r of this.items.values()) {
      if (!r.upstreamNetwork || !r.upstreamAsset || !r.upstreamAmount) continue;
      const usd = pay.usd(r.upstreamNetwork, r.upstreamAsset, BigInt(r.upstreamAmount));
      if (usd !== undefined && usd > 0n) r.cost = usd;
    }
  }

  get(id: string): Resource | undefined {
    return this.items.get(id);
  }

  /** Resources agents can buy now (suspended upstreams excluded). */
  list(): Resource[] {
    return [...this.items.values()].filter((r) => !this.suspendedUntil(r.id));
  }

  /**
   * Add hand-picked x402 listings (a curated catalog file). They get the full cost cap; entries
   * CoPay can't pay or share are skipped. Returns how many were added.
   */
  addListings(items: CuratedListing[], o: { pay: UpstreamPayments; source: string }): number {
    let n = 0;
    for (const it of items) {
      const x = resourceFromListing(it, { pay: o.pay, source: o.source, method: it.method, example: it.example, ttlMs: it.ttlSeconds ? it.ttlSeconds * 1000 : undefined });
      if ("reason" in x) continue;
      this.add({ ...x.resource, ...(it.id ? { id: it.id } : {}), ...(it.tags ? { tags: it.tags } : {}) });
      n++;
    }
    return n;
  }

  /**
   * Import paid x402 resources from a facilitator's bazaar (discovery) listing: payable by CoPay
   * (`pay`), publicly reachable, shareable. Returns how many were added.
   */
  async ingestBazaar(discoveryUrl: string, o: { pay: UpstreamPayments; fetcher?: Fetcher; exclude?: (url: string) => boolean }): Promise<number> {
    const items: BazaarItem[] = [];
    for (let offset = 0; offset < 1000; ) {
      const res = await (o.fetcher ?? fetch)(`${discoveryUrl.replace(/\/$/, "")}/discovery/resources?limit=100&offset=${offset}`);
      if (!res.ok) throw new Error(`bazaar ${res.status}`);
      const page = (await res.json()) as { items?: BazaarItem[]; pagination?: { total?: number } };
      items.push(...(page.items ?? []));
      offset += 100;
      if (!page.items?.length || offset >= (page.pagination?.total ?? 0)) break;
    }
    let n = 0;
    const seen = new Set<string>();
    for (const it of items) {
      const x = resourceFromListing(it, { ...o, maxCost: o.pay.autoMaxCost, source: `bazaar:${new URL(discoveryUrl).host}` });
      if ("reason" in x || seen.has(x.resource.id)) continue;
      seen.add(x.resource.id);
      this.add(x.resource);
      n++;
    }
    return n;
  }
}

/** A hand-picked listing in a curated catalog file: the x402 listing plus CoPay's overrides. */
export type CuratedListing = BazaarItem & {
  id?: string;
  method?: "GET" | "POST";
  example?: Resource["example"];
  /** How long one response may be reused. */
  ttlSeconds?: number;
  tags?: string[];
};

/** An x402 listing: a bazaar item, or a resource's own 402 response mapped to the same shape. */
export interface BazaarItem {
  resource: string;
  description?: string;
  accepts?: Array<{ scheme: string; network: string; asset: string; amount?: string; maxAmountRequired?: string; payTo: string }>;
  extensions?: { bazaar?: { info?: { input?: { method?: string; queryParams?: Record<string, string>; body?: unknown } }; schema?: unknown } };
}

/**
 * Whether a bazaar listing is data many agents can share. Skips listings without a real description
 * and ones that sell something per buyer (prepaid credit packs, sealed runs, demos), which can't be
 * bought once and reused.
 */
export function isShareable(description: string): boolean {
  if (description.length < 12 || /^https?:\/\//.test(description)) return false;
  return !/\b(credits?|prepaid|pack of \d+|sealed (run|gateway)|demo)\b|, sealed,/i.test(description);
}

/** Stable, readable id from a URL: host label + path. Machine-named hosts (long hex) use the title instead. */
export function slugFor(url: string, title?: string): string {
  const u = new URL(url);
  const host = u.hostname.split(".").filter((p) => !/^(www|api|app)$/.test(p))[0] ?? u.hostname;
  // Hosts without a name (dstack app ids, bare IPs such as 1.2.3.4.sslip.io): name it after its description.
  if (title && /^([0-9a-f]{16,}|\d+$)/i.test(host)) {
    const words = title.split(/[:.(]/)[0]!.toLowerCase().replace(/^(one|a|an|the)\s+/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    if (words) return words.slice(0, 48).replace(/-$/, "");
  }
  const path = u.pathname
    .replace(/\/:([^/]+)/g, "/by-$1")
    .split("/")
    .filter((s) => s && !/^v\d+$/.test(s))
    .join("-");
  return `${host.replace(/[^a-z0-9]+/gi, "-").slice(0, 24)}${path ? "-" + path : ""}`.toLowerCase().replace(/[^a-z0-9-]+/g, "-");
}

/** Default longest reuse of one response; agents that accept older data than this buy fresh. */
export const DEFAULT_MAX_REUSE_MS = 24 * 3_600_000;

/**
 * Default freshness per kind of data, for agents that don't send CoPay-Max-Age. Only a default:
 * an agent may accept anything up to the resource's reuse window (`ttlMs`).
 */
export function freshnessFor(description: string, url: string): { maxAgeMs: number; tags: string[] } {
  const s = `${description} ${url}`.toLowerCase();
  if (/price|quote|oracle|ticker|feed/.test(s)) return { maxAgeMs: 30_000, tags: ["market-data"] };
  if (/signal|sentiment|news/.test(s)) return { maxAgeMs: 300_000, tags: ["news"] };
  if (/snapshot|defi|tvl/.test(s)) return { maxAgeMs: 120_000, tags: ["defi"] };
  if (/chat|completion|inference|llm/.test(s)) return { maxAgeMs: 3_600_000, tags: ["inference"] };
  return { maxAgeMs: 60_000, tags: [] };
}

function exampleFrom(it: BazaarItem): Resource["example"] {
  const input = it.extensions?.bazaar?.info?.input;
  if (!input) return undefined;
  return { query: input.queryParams, body: input.body };
}

/** One way CoPay can pay upstreams: an x402 `exact` network + asset, and what amounts are worth in USD. */
export interface UpstreamPayOption {
  network: string;
  asset: string;
  /** Shown in reasons and docs, e.g. "USDC (0.0.429274)". */
  label: string;
  /** micro-USD value of `amount` atomic units; undefined while no rate is known. */
  toUsd(amount: bigint): Micros | undefined;
  /** Hard per-payment cap in atomic units for the x402 client, a backstop under the USD cap. */
  maxAtomic: bigint;
}

/**
 * The assets CoPay pays upstreams with, in order of preference, and its per-call cost cap in USD.
 * A listing is valued with the first option it accepts; the same order drives the x402 client
 * (`policy`), so what CoPay prices is what it pays. Other networks fit in as more options.
 */
/** Per-payment context: the expected payee (if pinned), and what the 402 asked for when it didn't match. */
export interface PayGuard {
  payee?: string;
  mismatch?: string;
}

export class UpstreamPayments {
  private readonly cap = new AsyncLocalStorage<{ cap: Micros; guard?: PayGuard }>();

  constructor(
    readonly options: UpstreamPayOption[],
    /** Highest price CoPay pays per call (hand-curated and provider-submitted endpoints). */
    readonly maxCost: Micros,
    /** Lower cap for listings imported automatically from directories (strangers' prices). Default `maxCost`. */
    readonly autoMaxCost: Micros = maxCost,
    /** Higher cap for providers whose ENS name vouches for endpoint and payee. Default `maxCost`. */
    readonly verifiedMaxCost: Micros = maxCost,
  ) {}

  /** The most any single upstream payment may be, whatever the listing. */
  get ceiling(): Micros {
    return this.verifiedMaxCost > this.maxCost ? this.verifiedMaxCost : this.maxCost;
  }

  /** Run `fn` (an upstream fetch) with a tighter USD cap for the payments it makes. */
  withCap<T>(cap: Micros, fn: () => Promise<T>, guard?: PayGuard): Promise<T> {
    return this.cap.run({ cap: cap < this.ceiling ? cap : this.ceiling, guard }, fn);
  }

  private find(network?: string, asset?: string): UpstreamPayOption | undefined {
    return this.options.find((o) => o.network === network && sameAsset(o.asset, asset));
  }

  /** e.g. "USDC (0.0.429274) or HBAR on hedera:testnet". */
  summary(): string {
    const byNet = new Map<string, string[]>();
    for (const o of this.options) byNet.set(o.network, [...(byNet.get(o.network) ?? []), o.label]);
    return [...byNet].map(([net, labels]) => `${labels.join(" or ")} on ${net}`).join("; ");
  }

  label(network?: string, asset?: string): string | undefined {
    return this.find(network, asset)?.label;
  }

  usd(network: string, asset: string, amount: bigint): Micros | undefined {
    return this.find(network, asset)?.toUsd(amount);
  }

  /** The payment option CoPay would use for these 402 `accepts`, with its USD cost, or why none fits. */
  choose(accepts: BazaarItem["accepts"] = [], maxCost: Micros = this.maxCost): { option: UpstreamPayOption; amount: bigint; cost: Micros } | { reason: string } {
    let over: string | undefined;
    for (const option of this.options) {
      const acc = accepts.find((a) => a.scheme === "exact" && a.network === option.network && sameAsset(a.asset, option.asset));
      if (!acc) continue;
      const amount = BigInt(acc.amount ?? acc.maxAmountRequired ?? "0");
      if (amount <= 0n) return { reason: "price must be above zero" };
      const cost = option.toUsd(amount);
      if (cost === undefined) continue;
      if (cost > maxCost) {
        over ??= `price $${formatUsd(cost)} (in ${option.label}) is above CoPay's cap of $${formatUsd(maxCost)}`;
        continue;
      }
      return { option, amount, cost };
    }
    return { reason: over ?? `no "exact" payment option CoPay can pay (${this.options.map((o) => `${o.label} on ${o.network}`).join(", ")})` };
  }

  /** x402 client policy: only requirements CoPay can pay within its cap (and the request's), preferred asset first. */
  readonly policy = <R extends { scheme: string; network: string; asset: string; amount: string; payTo?: string }>(_v: number, reqs: R[]): R[] => {
    const ctx = this.cap.getStore();
    const cap = ctx?.cap ?? this.maxCost;
    const guard = ctx?.guard;
    return this.options.flatMap((o) =>
      reqs.filter((r) => {
        if (r.scheme !== "exact" || r.network !== o.network || !sameAsset(r.asset, o.asset)) return false;
        if (guard?.payee !== undefined && !samePayTo(guard.payee, r.payTo)) {
          guard.mismatch ??= r.payTo ?? "(none)";
          return false;
        }
        const usd = o.toUsd(BigInt(r.amount));
        return usd !== undefined && usd <= cap;
      }),
    );
  };
}

function samePayTo(a: string, b?: string): boolean {
  if (!b) return false;
  return a.startsWith("0x") ? a.toLowerCase() === b.toLowerCase() : a === b;
}

/** EVM token addresses compare case-insensitively (checksums); Hedera ids exactly. */
function sameAsset(a?: string, b?: string): boolean {
  return a === b || (!!a && !!b && a.startsWith("0x") && a.toLowerCase() === b.toLowerCase());
}

export interface ListingOptions {
  pay: UpstreamPayments;
  source: string;
  /** Price cap for this listing (default: the payments' full cap). */
  maxCost?: Micros;
  exclude?: (url: string) => boolean;
  /** Overrides from a provider submission. */
  method?: "GET" | "POST";
  example?: Resource["example"];
  ttlMs?: number;
}

/**
 * Turn an x402 listing into a resource CoPay can resell, or say why not: CoPay must be able to pay
 * it (exact, in an asset it pays with, within the cost cap), it must be public https, and it must
 * sell data many agents can share.
 */
export function resourceFromListing(it: BazaarItem, o: ListingOptions): { resource: Resource } | { reason: string } {
  const chosen = o.pay.choose(it.accepts, o.maxCost);
  if ("reason" in chosen) return chosen;
  const { option, amount, cost } = chosen;
  const url = it.resource;
  if (!/^https:\/\//.test(url) || /localhost|127\.0\.0\.1/.test(url)) return { reason: "the resource must be a public https URL" };
  if (o.exclude?.(url)) return { reason: "excluded" };
  const method = o.method ?? ((it.extensions?.bazaar?.info?.input?.method ?? "GET").toUpperCase() === "POST" ? "POST" : "GET");
  const desc = it.description?.trim() ?? "";
  if (!isShareable(desc)) return { reason: "needs a description of data many agents can share (not credit packs, per-buyer runs or demos)" };
  const fresh = freshnessFor(desc, url);
  const ttlMs = o.ttlMs ?? DEFAULT_MAX_REUSE_MS; // the catalog caps it (Catalog.fit)
  return {
    resource: {
      id: slugFor(url, desc),
      title: desc.split(/[:.(]/)[0]!.trim().slice(0, 80),
      description: desc,
      method,
      url,
      kind: "x402",
      cost,
      ttlMs,
      defaultMaxAgeMs: Math.min(fresh.maxAgeMs, ttlMs),
      example: o.example ?? exampleFrom(it),
      source: o.source,
      upstreamNetwork: option.network,
      upstreamAsset: option.asset,
      upstreamAmount: amount.toString(),
      tags: fresh.tags,
      discovery: it.extensions?.bazaar?.info ? { info: it.extensions.bazaar.info, schema: it.extensions.bazaar.schema } : undefined,
    },
  };
}
