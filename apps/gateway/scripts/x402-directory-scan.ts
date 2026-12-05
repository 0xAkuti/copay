/**
 * Scan Coinbase's x402 directory (the CDP bazaar, ~90k listings) for data CoPay could resell on
 * Base: USDC `exact` on eip155:8453, sharable (not actions, credit packs or chat), with a declared
 * input. Writes the raw pages to a cache and a ranked candidate list for curation.
 *
 *   node --import tsx apps/gateway/scripts/x402-directory-scan.ts [--cache ../.cache/cdp-bazaar.jsonl] [--out ../.cache/base-candidates.json] [--refresh]
 *
 * The directory has no server-side filters, so this pages through all of it once (politely) and
 * reuses the cache afterwards unless --refresh.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { freshnessFor, isShareable, type BazaarItem } from "../src/upstream.ts";

const DIRECTORY = "https://api.cdp.coinbase.com/platform/v2/x402/discovery/resources";
const BASE = "eip155:8453";
const BASE_USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";

const { values: a } = parseArgs({
  options: {
    cache: { type: "string", default: "../.cache/cdp-bazaar.jsonl" },
    out: { type: "string", default: "../.cache/base-candidates.json" },
    refresh: { type: "boolean", default: false },
    max: { type: "string", default: "2000000" },
  },
});
const cache = resolve(a.cache!);
mkdirSync(dirname(cache), { recursive: true });

if (a.refresh || !existsSync(cache)) {
  writeFileSync(cache, "");
  let offset = 0;
  let total = Infinity;
  while (offset < total) {
    const r = await fetch(`${DIRECTORY}?limit=100&offset=${offset}`, { signal: AbortSignal.timeout(30_000) });
    if (r.status === 429) {
      await new Promise((ok) => setTimeout(ok, 10_000));
      continue;
    }
    if (!r.ok) throw new Error(`directory ${r.status} at offset ${offset}`);
    const page = (await r.json()) as { items: unknown[]; pagination: { total: number } };
    total = page.pagination.total;
    for (const it of page.items) appendFileSync(cache, JSON.stringify(it) + "\n");
    offset += 100;
    if (offset % 5000 === 0) console.error(`  ${offset}/${total}`);
    await new Promise((ok) => setTimeout(ok, 250));
  }
}

type Item = BazaarItem & { lastUpdated?: string; accepts?: Array<BazaarItem["accepts"] extends (infer T)[] | undefined ? T & { description?: string; outputSchema?: { input?: unknown } } : never> };
/** Actions and per-buyer products: their responses can't be reused by another agent. */
const NOT_DATA =
  /\b(chat|completions?|inference|llm|prompt|generat\w*|image|video|audio|speech|tts|transcri\w*|upload|send|transfer|checkout|buy|purchase|order|session|proxy|mint|execute|swap|deploy|register|auth|login|token for|receipt|ping|uuid|random|health|status|test|echo|hello|faucet|webhook|subscribe|email|sms|captcha|scrape a|screenshot|pdf|convert|translate|summari[sz]e|rewrite|agent run|task)\b/i;
const CATEGORIES: Array<[string, RegExp]> = [
  ["market-data", /\b(price|prices|ohlc|candle|market|ticker|funding|liquidat|order ?book|volume|tvl|yield|apy|dex|pool|token data|coin)\b/i],
  ["onchain", /\b(wallet|address|holder|balance|onchain|on-chain|transaction|contract|nft|ens|block)\b/i],
  ["news", /\b(news|headline|sentiment|signal|brief|digest|report)\b/i],
  ["social", /\b(twitter|tweet|x\.com|reddit|farcaster|social|telegram|discord)\b/i],
  ["search", /\b(search|lookup|find|query|discover)\b/i],
  ["weather", /\b(weather|forecast|climate|air quality|temperature)\b/i],
  ["sports", /\b(sports?|odds|match|nba|nfl|soccer|football|score)\b/i],
  ["finance", /\b(stock|equity|forex|fx|rates?|economic|macro|earnings|sec filing)\b/i],
];

const seen = new Set<string>();
const hosts = new Map<string, number>();
const out: Array<Record<string, unknown>> = [];
let n = 0;
for (const line of readFileSync(cache, "utf8").split("\n")) {
  if (!line) continue;
  n++;
  const it = JSON.parse(line) as Item;
  const acc = it.accepts?.find((x) => x.network === BASE && x.scheme === "exact" && x.asset?.toLowerCase() === BASE_USDC);
  if (!acc) continue;
  const amount = BigInt(acc.amount ?? acc.maxAmountRequired ?? "0");
  if (amount <= 0n || amount > BigInt(a.max!)) continue;
  let u: URL;
  try {
    u = new URL(it.resource);
  } catch {
    continue;
  }
  if (u.protocol !== "https:" || /^(localhost|127\.|10\.|192\.168\.)/.test(u.hostname)) continue;
  const desc = (it.description || acc.description || "").trim();
  if (!isShareable(desc) || NOT_DATA.test(`${desc} ${u.pathname}`)) continue;
  const input = it.extensions?.bazaar?.info?.input ?? acc.outputSchema?.input;
  if (!input) continue;
  const key = `${u.host}${u.pathname}`;
  if (seen.has(key)) continue;
  seen.add(key);
  hosts.set(u.host, (hosts.get(u.host) ?? 0) + 1);
  const category = CATEGORIES.find(([, re]) => re.test(`${desc} ${u.pathname}`))?.[0] ?? "other";
  out.push({ resource: it.resource, host: u.host, priceUsd: Number(amount) / 1e6, category, description: desc.slice(0, 200), ttlSeconds: freshnessFor(desc, it.resource).ttlMs / 1000, lastUpdated: it.lastUpdated, input });
}
// Hosts that list hundreds of near-identical endpoints are usually generated spam; flag them.
for (const c of out) c.hostListings = hosts.get(c.host as string);
out.sort((x, y) => String(x.category).localeCompare(String(y.category)) || (x.hostListings as number) - (y.hostListings as number));
writeFileSync(resolve(a.out!), JSON.stringify(out, null, 1));
const byCat = Object.entries(out.reduce<Record<string, number>>((m, c) => ((m[c.category as string] = (m[c.category as string] ?? 0) + 1), m), {}));
console.log(`scanned ${n} listings → ${out.length} candidates on Base from ${hosts.size} hosts: ${byCat.map(([k, v]) => `${k} ${v}`).join(", ")}`);
console.log(`wrote ${resolve(a.out!)}`);
