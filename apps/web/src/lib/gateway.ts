import { GATEWAYS, GATEWAY_ENS, gatewayProxy, type GatewayEnvironment } from "./gateway-config";

export type CatalogResource = {
  id: string;
  title: string;
  description: string;
  method: "GET" | "POST";
  endpoint: string;
  upstream: string;
  upstreamPriceUsd: string;
  buyNowPriceUsd: string;
  defaultMaxAgeSeconds: number;
  ttlSeconds: number;
  example: { query?: Record<string, string>; body?: unknown };
  tags: string[];
  source: string;
  kind?: string;
  upstreamNetwork?: string;
  upstreamAsset?: string;
};

export function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export async function gatewayJson(path: string, init: RequestInit = {}, environment: GatewayEnvironment = "mainnet"): Promise<unknown> {
  const signal = init.signal
    ? AbortSignal.any([init.signal, AbortSignal.timeout(20_000)])
    : AbortSignal.timeout(20_000);
  const response = await fetch(`${gatewayProxy(environment)}${path}`, {
    ...init, signal, credentials: "omit", cache: "no-store",
    headers: { Accept: "application/json", ...init.headers },
  });
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = isRecord(data) && (data.reason || data.error);
    const retry = isRecord(data) && typeof data.retryAfterSeconds === "number"
      ? ` Try again in ${data.retryAfterSeconds} seconds.` : "";
    throw new Error(`${typeof message === "string" ? message : `Gateway returned ${response.status}.`}${retry}`);
  }
  if (!isRecord(data)) throw new Error("The gateway returned an unexpected response. Please try again.");
  return data;
}

export function readCatalog(value: unknown): CatalogResource[] {
  if (!isRecord(value) || !Array.isArray(value.resources)) throw new Error("The catalog response could not be read.");
  return value.resources.map((r: unknown) => {
    if (!isRecord(r) || !["id", "title", "description", "endpoint", "upstream", "upstreamPriceUsd", "buyNowPriceUsd"].every(k => typeof r[k] === "string") ||
      !["GET", "POST"].includes(String(r.method)) || !Array.isArray(r.tags) || !r.tags.every(t => typeof t === "string") ||
      typeof r.defaultMaxAgeSeconds !== "number" || typeof r.ttlSeconds !== "number") {
      throw new Error("A catalog entry could not be read. Please refresh the catalog.");
    }
    return { ...r, source: typeof r.source === "string" ? r.source : "", example: isRecord(r.example) ? r.example : {},
      kind: typeof r.kind === "string" ? r.kind : undefined,
      upstreamNetwork: typeof r.upstreamNetwork === "string" ? r.upstreamNetwork : undefined,
      upstreamAsset: typeof r.upstreamAsset === "string" ? r.upstreamAsset : undefined,
    } as CatalogResource;
  });
}

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 6 });
export function dollars(value: string | number) { return Number.isFinite(Number(value)) ? usd.format(Number(value)) : "Unavailable"; }
export function duration(seconds: number) {
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  return `${Math.round(seconds / 3600)} hr`;
}
export function railName(id: string) {
  if (id.startsWith("hedera")) return "Hedera";
  if (id === "tachi") return "Tachi";
  return id;
}
export function providerHost(url: string) { try { return new URL(url).hostname; } catch { return "API provider"; } }
export function resourceUrl(resource: CatalogResource, query = resource.example.query, environment: GatewayEnvironment = "mainnet") {
  const url = new URL(`${GATEWAYS[environment]}/v1/r/${encodeURIComponent(resource.id)}`);
  for (const [key, value] of Object.entries(query ?? {})) url.searchParams.set(key, String(value));
  return url.toString();
}
export function integrationPrompt(resource?: CatalogResource, environment: GatewayEnvironment = "mainnet") {
  return `Use CoPay on ${environment} through ENS ${GATEWAY_ENS[environment]} (ENS records on Ethereum mainnet). Resolve the name and confirm its gateway is ${GATEWAYS[environment]}. Before signing a payment, verify the payee against the name’s address record for that network; verify pool approvals against pool.${GATEWAY_ENS[environment]}. Stop if the records do not match.\nRead ${GATEWAYS[environment]}/SKILL.md and help me use CoPay on ${environment}${resource ? ` to request ${resource.title} (resource ID: ${resource.id})` : " to find API data"}.\n${resource ? `Request: ${resource.method} ${resourceUrl(resource, resource.example.query, environment)}\n${resource.example.body !== undefined ? `JSON body: ${JSON.stringify(resource.example.body)}\n` : ""}` : ""}Help me choose freshness, wait time and a spending cap. Show me the route and price before making a purchase. Ask me to authorize my budget before spending.`;
}
