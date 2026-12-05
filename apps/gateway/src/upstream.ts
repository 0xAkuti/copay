import { decodePaymentResponseHeader } from "@x402/core/http";
import type { KeyRules, Micros, RequestSpec } from "@copay/core";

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
  /** Longest CoPay will reuse one response (the provider's reuse window). */
  ttlMs: number;
  /** Freshness used when the agent doesn't say (CoPay-Max-Age). */
  defaultMaxAgeMs: number;
  rules?: KeyRules;
  /** Example query / body for docs and demo agents. */
  example?: { query?: Record<string, string>; body?: unknown };
  /** Where it came from (static catalog, bazaar listing, ...). */
  source: string;
  /** Upstream x402 network, for x402 resources. */
  upstreamNetwork?: string;
  tags?: string[];
  /** x402 bazaar discovery info (`extensions.bazaar`) from the upstream listing, re-used for CoPay's own listing. */
  discovery?: { info: unknown; schema?: unknown };
}

export interface UpstreamResult {
  status: number;
  contentType: string;
  body: Uint8Array;
  /** What CoPay actually paid upstream. */
  cost: Micros;
  /** Upstream payment transaction, if any. */
  tx?: string;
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

/**
 * Fetches upstream once per purchase. `paidFetch` pays x402 upstreams with CoPay's own wallet;
 * `plainFetch` is for free / API-key upstreams.
 */
export class Upstream {
  constructor(
    private readonly paidFetch: Fetcher,
    private readonly plainFetch: Fetcher = fetch,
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
    const res = await (r.kind === "x402" ? this.paidFetch : this.plainFetch)(u.toString(), init);
    const body = new Uint8Array(await res.arrayBuffer());
    if (!res.ok) throw new UpstreamError(`upstream ${res.status}: ${new TextDecoder().decode(body.slice(0, 300))}`, res.status);
    let cost = r.cost;
    let tx: string | undefined;
    const pr = res.headers.get("payment-response") ?? res.headers.get("x-payment-response");
    if (pr) {
      try {
        const s = decodePaymentResponseHeader(pr) as { transaction?: string; amount?: string };
        tx = s.transaction;
        if (s.amount) cost = BigInt(s.amount);
      } catch {
        /* keep catalog cost */
      }
    }
    return { status: res.status, contentType: res.headers.get("content-type") ?? "application/octet-stream", body, cost, tx };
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
  ) {
    for (const r of resources) this.add(r);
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

  /** Unix ms until which the resource is suspended, or 0. */
  suspendedUntil(id: string): number {
    const until = this.health.get(id)?.until ?? 0;
    return until > this.now() ? until : 0;
  }

  add(r: Resource): void {
    this.items.set(r.id, r);
  }

  get(id: string): Resource | undefined {
    return this.items.get(id);
  }

  /** Resources agents can buy now (suspended upstreams excluded). */
  list(): Resource[] {
    return [...this.items.values()].filter((r) => !this.suspendedUntil(r.id));
  }

  /**
   * Import paid x402 resources from a facilitator's bazaar (discovery) listing: USDC-priced,
   * on `network`, publicly reachable. Returns how many were added.
   */
  async ingestBazaar(
    discoveryUrl: string,
    o: { network: string; usdcAsset: string; maxCost: Micros; fetcher?: Fetcher; exclude?: (url: string) => boolean },
  ): Promise<number> {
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
      const x = resourceFromListing(it, { ...o, source: `bazaar:${new URL(discoveryUrl).host}` });
      if ("reason" in x || seen.has(x.resource.id)) continue;
      seen.add(x.resource.id);
      this.add(x.resource);
      n++;
    }
    return n;
  }
}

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
  if (title && /^[0-9a-f]{16,}/i.test(host)) {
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

/** Heuristic freshness per kind of data (providers can override via opt-in metadata). */
export function freshnessFor(description: string, url: string): { ttlMs: number; maxAgeMs: number; tags: string[] } {
  const s = `${description} ${url}`.toLowerCase();
  if (/price|quote|oracle|ticker|feed/.test(s)) return { ttlMs: 120_000, maxAgeMs: 30_000, tags: ["market-data"] };
  if (/signal|sentiment|news/.test(s)) return { ttlMs: 900_000, maxAgeMs: 300_000, tags: ["news"] };
  if (/snapshot|defi|tvl/.test(s)) return { ttlMs: 600_000, maxAgeMs: 120_000, tags: ["defi"] };
  if (/chat|completion|inference|llm/.test(s)) return { ttlMs: 3_600_000, maxAgeMs: 3_600_000, tags: ["inference"] };
  return { ttlMs: 300_000, maxAgeMs: 60_000, tags: [] };
}

function exampleFrom(it: BazaarItem): Resource["example"] {
  const input = it.extensions?.bazaar?.info?.input;
  if (!input) return undefined;
  return { query: input.queryParams, body: input.body };
}

export interface ListingOptions {
  network: string;
  usdcAsset: string;
  maxCost: Micros;
  source: string;
  exclude?: (url: string) => boolean;
  /** Overrides from a provider submission. */
  method?: "GET" | "POST";
  example?: Resource["example"];
  ttlMs?: number;
}

/**
 * Turn an x402 listing into a resource CoPay can resell, or say why not: CoPay must be able to pay
 * it (exact, USDC on its network, within the cost cap), it must be public https, and it must sell
 * data many agents can share.
 */
export function resourceFromListing(it: BazaarItem, o: ListingOptions): { resource: Resource } | { reason: string } {
  const acc = it.accepts?.find((a) => a.network === o.network && a.asset === o.usdcAsset && a.scheme === "exact");
  if (!acc) return { reason: `no "exact" USDC (${o.usdcAsset}) payment option on ${o.network}` };
  const url = it.resource;
  if (!/^https:\/\//.test(url) || /localhost|127\.0\.0\.1/.test(url)) return { reason: "the resource must be a public https URL" };
  if (o.exclude?.(url)) return { reason: "excluded" };
  const cost = BigInt(acc.amount ?? acc.maxAmountRequired ?? "0");
  if (cost <= 0n) return { reason: "price must be above zero" };
  if (cost > o.maxCost) return { reason: `price ${cost} is above CoPay's cap of ${o.maxCost} (micro-USDC)` };
  const method = o.method ?? ((it.extensions?.bazaar?.info?.input?.method ?? "GET").toUpperCase() === "POST" ? "POST" : "GET");
  const desc = it.description?.trim() ?? "";
  if (!isShareable(desc)) return { reason: "needs a description of data many agents can share (not credit packs, per-buyer runs or demos)" };
  const fresh = freshnessFor(desc, url);
  const ttlMs = o.ttlMs ?? fresh.ttlMs;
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
      upstreamNetwork: o.network,
      tags: fresh.tags,
      discovery: it.extensions?.bazaar?.info ? { info: it.extensions.bazaar.info, schema: it.extensions.bazaar.schema } : undefined,
    },
  };
}
