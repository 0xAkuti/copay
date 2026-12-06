import { useState } from "react";
import { providerHost } from "@/lib/gateway";
import { ProviderServiceIcon } from "./ProviderServiceIcon";

// Prefer verified provider assets, then a related network mark, then a service icon.
const logos: Record<string, string> = {
  "api.binance.com": "/images/providers/binance.ico",
  "api.coingecko.com": "/images/providers/coingecko.ico",
  "api.alternative.me": "/images/providers/alternative-me.png",
  "api.paidcheck.dev": "/images/providers/paidcheck.svg",
  "api.rhizo.reza.dev": "/images/providers/rhizo.svg",
  "cite-pay.vercel.app": "/images/providers/citepay.svg",
  "spread-agent.vercel.app": "/images/providers/spread.svg",
  "crashtest.38-49-219-205.sslip.io": "/images/providers/holdfast.svg",
  "tare-djha.onrender.com": "/images/providers/tare.svg",
  "alih-sooty.vercel.app": "/images/providers/alih.svg",
};

// Verified catalog IDs retain the original provider identity when routed through CoPay.
const routedProviders: Record<string, string> = {
  "spot-price": "api.binance.com",
  "coin-markets": "api.coingecko.com",
  "fear-greed": "api.alternative.me",
  "rhizo-chat-completions": "api.rhizo.reza.dev",
  "paidcheck-check": "api.paidcheck.dev",
  "paidcheck-probe": "api.paidcheck.dev",
  "spread-agent-signal-divergence": "spread-agent.vercel.app",
};
const gatewayHosts = new Set([
  "copay-testnet.akuti.xyz", "copay-mainnet.akuti.xyz",
  "copay.akuti.xyz", // Legacy gateway URLs still returned by the catalog.
]);

function providerLogo(url: string) {
  const host = providerHost(url);
  if (logos[host]) return logos[host];
  if (!gatewayHosts.has(host)) return undefined;
  try {
    const id = /^\/v1\/r\/([^/]+)\/?$/.exec(new URL(url).pathname)?.[1];
    return id ? logos[routedProviders[id]] : undefined;
  } catch { return undefined; }
}

export function ProviderLogo({ url, title, description, tags, className = "" }: {
  url: string;
  title: string;
  description?: string;
  tags?: readonly string[];
  className?: string;
}) {
  const networkLogo = /\b(?:hedera|hbar|hcs|saucerswap)\b/i.test(`${title} ${description ?? ""} ${(tags ?? []).join(" ")}`)
    ? "/images/brands/hedera.svg" : undefined;
  const [failed, setFailed] = useState<string[]>([]);
  const src = [providerLogo(url), networkLogo].find(candidate => candidate && !failed.includes(candidate));
  return <span className={`catalog-provider-logo ${className}`} aria-hidden="true">
    {src
      ? <img src={src} alt="" width={40} height={40} loading="lazy" decoding="async" onError={() => setFailed(previous => [...previous, src])} />
      : <ProviderServiceIcon url={url} title={title} description={description} tags={tags} />}
  </span>;
}
