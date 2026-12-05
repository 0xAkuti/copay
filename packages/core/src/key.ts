import { keccak256, toBytes, type Hex } from "viem";

/** An upstream request as an agent asks for it. */
export interface RequestSpec {
  method?: string;
  url: string;
  /** Extra query params, merged with any in `url`. */
  query?: Record<string, string | number | boolean | undefined | Array<string | number>>;
  /** JSON body (POST APIs). Canonicalized with sorted keys. */
  body?: unknown;
}

/** How a provider (or CoPay's catalog) says equivalent requests are recognized. */
export interface KeyRules {
  /** Params that don't change the response (cache busters, client ids). */
  ignoreParams?: string[];
  /** Numeric params rounded down to a multiple, e.g. `{ ts: 60 }` puts timestamps in minute buckets. */
  bucketParams?: Record<string, number>;
  /** Params whose values are case-insensitive (lowercased). */
  caseInsensitiveParams?: string[];
}

export interface RequestKey {
  /** Human-readable canonical form; what the key hashes. */
  canonical: string;
  /** keccak256(canonical): the bytes32 agents sign authorizations for. */
  key: Hex;
}

/** Canonical form: `METHOD scheme://host[:port]/path?sorted&params [body]`. */
export function canonicalize(req: RequestSpec, rules: KeyRules = {}): string {
  const method = (req.method ?? "GET").toUpperCase();
  const u = new URL(req.url);
  const params: Array<[string, string]> = [];
  u.searchParams.forEach((v, k) => params.push([k, v]));
  for (const [k, v] of Object.entries(req.query ?? {})) {
    if (v === undefined) continue;
    for (const item of Array.isArray(v) ? v : [v]) params.push([k, String(item)]);
  }

  const ignore = new Set(rules.ignoreParams ?? []);
  const lower = new Set(rules.caseInsensitiveParams ?? []);
  const norm = params
    .filter(([k]) => !ignore.has(k))
    .map(([k, v]): [string, string] => {
      const bucket = rules.bucketParams?.[k];
      if (bucket && /^-?\d+(\.\d+)?$/.test(v)) v = String(Math.floor(Number(v) / bucket) * bucket);
      if (lower.has(k)) v = v.toLowerCase();
      return [k, v];
    })
    .sort(([ak, av], [bk, bv]) => (ak === bk ? cmp(av, bv) : cmp(ak, bk)));

  const qs = norm.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
  // URL() already lowercases scheme/host and drops default ports.
  const path = u.pathname.length > 1 ? u.pathname.replace(/\/+$/, "") : "/";
  const body = req.body === undefined ? "" : " " + stableJson(req.body);
  return `${method} ${u.protocol}//${u.host}${path}${qs ? "?" + qs : ""}${body}`;
}

export function requestKey(req: RequestSpec, rules?: KeyRules): RequestKey {
  const canonical = canonicalize(req, rules);
  return { canonical, key: keccak256(toBytes(canonical)) };
}

/** JSON with object keys sorted recursively, so equal bodies hash equally. */
export function stableJson(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(stableJson).join(",")}]`;
  const entries = Object.entries(v as Record<string, unknown>)
    .filter(([, x]) => x !== undefined)
    .sort(([a], [b]) => cmp(a, b));
  return `{${entries.map(([k, x]) => `${JSON.stringify(k)}:${stableJson(x)}`).join(",")}}`;
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
