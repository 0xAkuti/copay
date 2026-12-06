/**
 * "Add your endpoint": an API provider (or any agent) submits an x402 URL, CoPay probes its 402,
 * and if CoPay can pay it and its data can be shared, it is listed immediately. Submitted
 * resources are stored, so they survive restarts.
 */
import type { Hono } from "hono";
import { formatUsd, quoteJoin, type PricingPolicy } from "@copay/core";
import { decodePaymentRequiredHeader } from "@x402/core/http";
import type { Store } from "./store.ts";
import { resourceFromListing, type BazaarItem, type Catalog, type Fetcher, type Resource, type UpstreamPayments } from "./upstream.ts";

/** What submissions need from the ENS agent (see ens.ts). */
export interface SubmissionEns {
  readonly name: string;
  verifyProvider(ens: string, url: string, network: string, payTo: string): Promise<{ ok: boolean; reason?: string }>;
  nameProvider(r: Resource, payTo: string): Promise<string | undefined>;
}

export interface SubmissionOptions {
  /** Upstream payment terms CoPay can meet (networks + assets, USD cost cap). */
  pay: UpstreamPayments;
  /** How the endpoint is probed (must refuse non-public addresses in production). */
  probe: Fetcher;
  maxPerHour?: number;
  maxListed?: number;
}

interface Body {
  url?: string;
  method?: string;
  description?: string;
  example?: { query?: Record<string, string>; body?: unknown };
  ttlSeconds?: number;
  dryRun?: boolean;
  /** The provider's own ENS name: it must publish this endpoint and the 402's payee (raises the cost cap). */
  ens?: string;
}

const META_KEY = "submitted_upstreams";

export function mountSubmissions(
  app: Hono,
  d: { catalog: Catalog; store?: Store; publicUrl: string; policy: () => PricingPolicy; now: () => number; log: (m: string, e?: Record<string, unknown>) => void; ens?: SubmissionEns },
  o: SubmissionOptions,
) {
  const saved = new Map<string, Resource>();
  for (const r of JSON.parse(d.store?.getMeta(META_KEY) ?? "[]") as Array<Resource & { cost: string }>) {
    const res = { ...r, cost: BigInt(r.cost) };
    saved.set(res.id, res);
    d.catalog.add(res);
  }
  const persist = () => d.store?.setMeta(META_KEY, JSON.stringify([...saved.values()], (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
  const recent: number[] = [];

  const describe = (r: Resource) => ({
    id: r.id,
    endpoint: `${d.publicUrl}/v1/r/${r.id}`,
    method: r.method,
    upstream: r.url,
    upstreamPriceUsd: formatUsd(r.cost),
    upstreamPaidIn: o.pay.label(r.upstreamNetwork, r.upstreamAsset),
    payee: r.ens ? { ens: r.ens, by: r.payeeBy } : undefined,
    buyNowPriceUsd: formatUsd(quoteJoin(d.policy(), r.cost, 1).total),
    ttlSeconds: r.ttlMs / 1000,
    defaultMaxAgeSeconds: r.defaultMaxAgeMs / 1000,
    example: r.example,
  });

  app.post("/v1/upstreams", async (c) => {
    const b = (await c.req.json().catch(() => ({}))) as Body;
    let url: URL;
    try {
      url = new URL(b.url ?? "");
    } catch {
      return c.json({ error: "url required (the x402 endpoint, https)" }, 400);
    }
    if (url.protocol !== "https:") return c.json({ error: "url must be https" }, 400);
    const method = (b.method ?? "GET").toUpperCase();
    if (method !== "GET" && method !== "POST") return c.json({ error: "method must be GET or POST" }, 400);
    const maxTtl = d.catalog.maxReuseMs / 1000;
    if (b.ttlSeconds !== undefined && !(b.ttlSeconds >= 5 && b.ttlSeconds <= maxTtl)) return c.json({ error: `ttlSeconds must be 5..${maxTtl}` }, 400);

    // Query parameters on the submitted URL are the example call; the listing is the bare URL.
    const example = { query: b.example?.query ?? (url.search ? Object.fromEntries(url.searchParams) : undefined), body: b.example?.body };
    const bare = `${url.origin}${url.pathname}`;
    const existing = [...saved.values(), ...d.catalog.list()].find((r) => r.url === bare);
    if (existing && !b.dryRun && (!b.ens || existing.ens === b.ens)) return c.json({ listed: true, already: true, resource: describe(existing) });
    if (b.ens && !d.ens) return c.json({ error: "ENS verification is not enabled on this gateway" }, 400);

    const hourAgo = d.now() - 3_600_000;
    while (recent.length && recent[0]! < hourAgo) recent.shift();
    if (recent.length >= (o.maxPerHour ?? 30)) return c.json({ error: "too_many_submissions", retryAfterSeconds: Math.ceil((recent[0]! + 3_600_000 - d.now()) / 1000) }, 429);
    if (saved.size >= (o.maxListed ?? 200) && !b.dryRun) return c.json({ error: "submission_list_full" }, 409);
    recent.push(d.now());

    // Probe unpaid: an x402 endpoint answers 402 with its payment terms.
    const probeUrl = new URL(bare);
    for (const [k, v] of Object.entries(example.query ?? {})) probeUrl.searchParams.set(k, String(v));
    let res: Response;
    try {
      res = await o.probe(probeUrl.toString(), {
        method,
        headers: method === "POST" ? { accept: "application/json", "content-type": "application/json" } : { accept: "application/json" },
        body: method === "POST" ? JSON.stringify(example.body ?? {}) : undefined,
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
      });
    } catch (e) {
      const err = e as Error & { cause?: Error };
      return c.json({ listed: false, reason: `could not reach the endpoint: ${err.cause?.message ?? err.message}` }, 422);
    }
    if (res.status !== 402) return c.json({ listed: false, reason: `expected HTTP 402 with x402 payment terms, got ${res.status}` }, 422);
    let pr: { resource?: { description?: string }; accepts?: BazaarItem["accepts"]; extensions?: BazaarItem["extensions"] } | undefined;
    const header = res.headers.get("payment-required");
    try {
      pr = header ? (decodePaymentRequiredHeader(header) as typeof pr) : ((await res.json()) as typeof pr);
    } catch {
      pr = undefined;
    }
    if (!pr?.accepts?.length) return c.json({ listed: false, reason: "the 402 has no x402 payment requirements (PAYMENT-REQUIRED header or JSON body)" }, 422);

    // With ENS on, the cost cap depends on who vouches for the payee: the provider's own ENS name gets
    // the full cap, anything else the lower cap of automatic imports. Without ENS, the full cap as before.
    const fullCap = !!b.ens || !d.ens;
    const x = resourceFromListing(
      { resource: bare, description: pr.resource?.description?.trim() || b.description, accepts: pr.accepts, extensions: pr.extensions },
      {
        pay: o.pay,
        maxCost: fullCap ? o.pay.maxCost : o.pay.autoMaxCost,
        source: "submitted",
        exclude: (u) => u.startsWith(d.publicUrl),
        method: method as "GET" | "POST",
        example: example.query || example.body !== undefined ? example : undefined,
        ttlMs: b.ttlSeconds ? b.ttlSeconds * 1000 : undefined,
      },
    );
    if ("reason" in x) return c.json({ listed: false, reason: x.reason, accepts: pr.accepts }, 422);
    const payTo = pr.accepts.find((a) => a.scheme === "exact" && a.network === x.resource.upstreamNetwork && a.asset.toLowerCase() === x.resource.upstreamAsset!.toLowerCase())?.payTo;
    if (!payTo) return c.json({ listed: false, reason: "no payee in the chosen payment option" }, 422);
    let ensName: string | undefined;
    if (b.ens) {
      let v: { ok: boolean; reason?: string };
      try {
        v = await d.ens!.verifyProvider(b.ens, bare, x.resource.upstreamNetwork!, payTo);
      } catch (e) {
        v = { ok: false, reason: `could not resolve ${b.ens}: ${(e as Error).message}` };
      }
      if (!v.ok) return c.json({ listed: false, reason: v.reason, ens: b.ens }, 422);
      ensName = b.ens.toLowerCase();
    }
    // Keep ids unique across sources.
    let r = d.catalog.fit(ensName ? { ...x.resource, ens: ensName, payeeBy: "ens" as const } : x.resource);
    if (b.dryRun) return c.json({ listed: false, dryRun: true, resource: describe(r) });
    if (d.catalog.get(r.id) && d.catalog.get(r.id)!.url !== r.url) r = { ...r, id: `${r.id}-${saved.size + 1}` };
    saved.set(r.id, r);
    d.catalog.add(r);
    persist();
    d.log("upstream_submitted", { id: r.id, url: r.url, cost: formatUsd(r.cost), ens: r.ens });
    // No name of its own: publish the payee CoPay just saw under providers.<name> and pay only that from now on.
    if (!r.ens && d.ens) {
      const listed = r;
      void d.ens
        .nameProvider(listed, payTo)
        .then((name) => {
          if (!name) return;
          const pinned = { ...listed, ens: name, payeeBy: "pinned" as const };
          saved.set(pinned.id, pinned);
          d.catalog.add(pinned);
          persist();
          d.log("provider_pinned", { id: pinned.id, ens: name, payTo });
        })
        .catch((e) => d.log("provider_pin_failed", { id: listed.id, error: (e as Error).message }));
    }
    return c.json(
      {
        listed: true,
        resource: describe(r),
        next: [
          `Agents can buy it now: ${d.publicUrl}/v1/r/${r.id} (listed in ${d.publicUrl}/v1/catalog and ${d.publicUrl}/SKILL.md).`,
          "It appears in the x402 bazaar of CoPay's facilitator after its first sale.",
          "CoPay pays your endpoint's x402 price for every upstream purchase.",
          r.ens
            ? `Payee verified by ${r.ens}: CoPay only ever pays the address that name publishes.`
            : d.ens
              ? `CoPay is pinning the payee it saw (${payTo}) under providers.${d.ens.name}; resubmit with {"ens": "<your name>"} (agent-endpoint[x402] + addr records) for the full cost cap.`
              : undefined,
        ].filter(Boolean),
      },
      201,
    );
  });
}
