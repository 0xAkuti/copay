// Prefer verified provider assets, then a related network mark, then a service icon.
const logos: Record<string, string> = {
  "messari.io": "/images/providers/messari.png",
  "glassnode.com": "/images/providers/glassnode.png",
  "nansen.ai": "/images/providers/nansen.png",
  "elfa.ai": "/images/providers/elfa.png",
  "massive.com": "/images/providers/massive.png",
  "exa.ai": "/images/providers/exa.ico",
  "you.com": "/images/providers/you.png",
  "twitterapi.io": "/images/providers/twitterapi.svg",
  "binance.com": "/images/providers/binance.ico",
  "coingecko.com": "/images/providers/coingecko.ico",
  "alternative.me": "/images/providers/alternative-me.png",
  "paidcheck.dev": "/images/providers/paidcheck.svg",
  "rhizo.reza.dev": "/images/providers/rhizo.svg",
  "cite-pay.vercel.app": "/images/providers/citepay.svg",
  "spread-agent.vercel.app": "/images/providers/spread.svg",
  "crashtest.38-49-219-205.sslip.io": "/images/providers/holdfast.svg",
  "tare-djha.onrender.com": "/images/providers/tare.svg",
  "alih-sooty.vercel.app": "/images/providers/alih.svg",
};

// Verified catalog IDs retain the original provider identity when routed through CoPay.
const routedProviders: Record<string, string> = {
  "messari-funding-rounds": "messari.io",
  "coingecko-onchain-pools": "coingecko.com",
  "coingecko-onchain-token-price": "coingecko.com",
  "coingecko-onchain-token": "coingecko.com",
  "glassnode-mvrv-z-score": "glassnode.com",
  "glassnode-sopr": "glassnode.com",
  "glassnode-nupl": "glassnode.com",
  "glassnode-puell-multiple": "glassnode.com",
  "glassnode-realized-price": "glassnode.com",
  "glassnode-exchange-balance": "glassnode.com",
  "glassnode-funding-rate": "glassnode.com",
  "glassnode-open-interest": "glassnode.com",
  "glassnode-etf-flows": "glassnode.com",
  "nansen-smart-money-netflow": "nansen.ai",
  "nansen-smart-money-holdings": "nansen.ai",
  "nansen-smart-money-dex-trades": "nansen.ai",
  "nansen-token-screener": "nansen.ai",
  "nansen-token-information": "nansen.ai",
  "nansen-chain-rank": "nansen.ai",
  "nansen-address-balance": "nansen.ai",
  "elfa-trending-tokens": "elfa.ai",
  "elfa-top-mentions": "elfa.ai",
  "elfa-token-news": "elfa.ai",
  "elfa-trending-narratives": "elfa.ai",
  "elfa-crypto-mindshare": "elfa.ai",
  "massive-stock-snapshot": "massive.com",
  "massive-stock-movers": "massive.com",
  "massive-stock-bars": "massive.com",
  "massive-stock-news": "massive.com",
  "massive-stock-rsi": "massive.com",
  "exa-search": "exa.ai",
  "you-search": "you.com",
  "x-search": "twitterapi.io",
  "x-user-tweets": "twitterapi.io",
  "x-user-info": "twitterapi.io",
  "x-trends": "twitterapi.io",
  "spot-price": "binance.com",
  "coin-markets": "coingecko.com",
  "fear-greed": "alternative.me",
  "rhizo-chat-completions": "rhizo.reza.dev",
  "paidcheck-check": "paidcheck.dev",
  "paidcheck-probe": "paidcheck.dev",
  "spread-agent-signal-divergence": "spread-agent.vercel.app",
};
const gatewayHosts = new Set([
  "copay-testnet.akuti.xyz", "copay-mainnet.akuti.xyz",
  "copay.akuti.xyz", // Legacy gateway URLs still returned by the catalog.
]);

// Only listed provider domains and their subdomains match; hosting domains are never inferred.
export function providerLogo(url: string): string | undefined {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return undefined;
    const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
    const domain = Object.keys(logos).find(domain => host === domain || host.endsWith(`.${domain}`));
    if (domain) return logos[domain];
    if (!gatewayHosts.has(host)) return undefined;
    const id = /^\/v1\/r\/([^/]+)\/?$/.exec(parsed.pathname)?.[1];
    return id && Object.hasOwn(routedProviders, id) ? logos[routedProviders[id]] : undefined;
  } catch { return undefined; }
}
