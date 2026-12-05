/** Free public market APIs, resold at notional prices (local demo and test networks). */
import { usd } from "@copay/core";
import { DEFAULT_MAX_REUSE_MS, type Resource } from "./upstream.ts";

export const PUBLIC_FEEDS: Resource[] = [
  {
    id: "spot-price",
    title: "Spot price (Binance)",
    description: "Latest spot price for a trading pair, e.g. symbol=BTCUSDT",
    method: "GET",
    url: "https://api.binance.com/api/v3/ticker/price",
    kind: "http",
    cost: usd("0.01"),
    ttlMs: DEFAULT_MAX_REUSE_MS,
    defaultMaxAgeMs: 15_000,
    example: { query: { symbol: "BTCUSDT" } },
    source: "public-feed",
    tags: ["market-data"],
  },
  {
    id: "coin-markets",
    title: "Coin market data (CoinGecko)",
    description: "USD price, 24h change and market cap for coins, e.g. ids=bitcoin,ethereum,hedera-hashgraph",
    method: "GET",
    url: "https://api.coingecko.com/api/v3/simple/price",
    kind: "http",
    cost: usd("0.02"),
    ttlMs: DEFAULT_MAX_REUSE_MS,
    defaultMaxAgeMs: 60_000,
    example: { query: { ids: "bitcoin,ethereum,hedera-hashgraph", vs_currencies: "usd", include_24hr_change: "true", include_market_cap: "true" } },
    source: "public-feed",
    tags: ["market-data"],
  },
  {
    id: "fear-greed",
    title: "Crypto Fear & Greed index",
    description: "Daily market sentiment index (0 = extreme fear, 100 = extreme greed)",
    method: "GET",
    url: "https://api.alternative.me/fng/",
    kind: "http",
    cost: usd("0.03"),
    ttlMs: DEFAULT_MAX_REUSE_MS,
    defaultMaxAgeMs: 1_800_000,
    example: { query: { limit: "1" } },
    source: "public-feed",
    tags: ["news"],
  },
];
