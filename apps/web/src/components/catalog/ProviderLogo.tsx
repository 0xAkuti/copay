import { useState } from "react";
import { providerHost } from "@/lib/gateway";

// Only provider-owned brand assets belong here; API-only services use an initial mark.
const logos: Record<string, string> = {
  "api.binance.com": "/images/providers/binance.ico",
  "api.coingecko.com": "/images/providers/coingecko.ico",
  "api.alternative.me": "/images/providers/alternative-me.png",
  "api.paidcheck.dev": "/images/providers/paidcheck.svg",
  "api.rhizo.reza.dev": "/images/providers/rhizo.svg",
  "cite-pay.vercel.app": "/images/providers/citepay.svg",
};

export function ProviderLogo({ url, title, className = "" }: { url: string; title: string; className?: string }) {
  const host = providerHost(url);
  const src = logos[host];
  const [failed, setFailed] = useState<string | null>(null);
  const initials = title.trim().split(/[\s/()-]+/).filter(Boolean).slice(0, 2).map(word => word[0]).join("").toUpperCase() || "API";
  return <span className={`catalog-provider-logo ${className}`} aria-hidden="true">
    {src && failed !== src
      ? <img src={src} alt="" width={40} height={40} loading="lazy" decoding="async" onError={() => setFailed(src)} />
      : <span>{initials}</span>}
  </span>;
}
