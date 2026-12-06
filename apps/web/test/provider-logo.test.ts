import { describe, expect, it } from "vitest";
import { providerLogo } from "../src/lib/provider-logo.ts";

describe("provider logos", () => {
  it.each([
    ["https://api.messari.io/funding/v1/rounds", "messari.png"],
    ["https://pro-api.coingecko.com/api/v3/x402/onchain/search/pools", "coingecko.ico"],
    ["https://api.coingecko.com/api/v3/coins/markets", "coingecko.ico"],
    ["https://COINGECKO.COM./", "coingecko.ico"],
    ["https://x402.glassnode.com/v1/metrics/indicators/sopr", "glassnode.png"],
    ["https://api.nansen.ai/api/v1/token-screener", "nansen.png"],
    ["https://api.elfa.ai/v3/market/crypto/mindshare", "elfa.png"],
    ["https://agent.massive.com/v2/reference/news", "massive.png"],
    ["https://api.exa.ai/search", "exa.ico"],
    ["https://api.you.com/v1/search", "you.png"],
    ["https://api.twitterapi.io/x402/twitter/trends", "twitterapi.svg"],
  ])("recognizes the provider of %s", (url, asset) => {
    expect(providerLogo(url)).toBe(`/images/providers/${asset}`);
  });

  it.each(["copay-mainnet.akuti.xyz", "copay-testnet.akuti.xyz", "copay.akuti.xyz"])("preserves known routed providers on %s", host => {
    expect(providerLogo(`https://${host}/v1/r/coingecko-onchain-pools`)).toBe("/images/providers/coingecko.ico");
    expect(providerLogo(`https://${host}/v1/r/glassnode-sopr`)).toBe("/images/providers/glassnode.png");
    expect(providerLogo(`https://${host}/v1/r/coin-markets`)).toBe("/images/providers/coingecko.ico");
  });

  it.each([
    "https://notcoingecko.com/", "https://coingecko.com.example.org/",
    "https://example.org/coingecko.com", "https://coingecko.com@example.org/",
    "https://unrelated.vercel.app/", "not a URL", "javascript:coingecko.com",
    "https://example.org/v1/r/glassnode-sopr", "https://copay-mainnet.akuti.xyz/v1/r/unknown",
    "https://copay-mainnet.akuti.xyz/v1/r/__proto__",
  ])("keeps an unknown provider generic: %s", url => {
    expect(providerLogo(url)).toBeUndefined();
  });
});
