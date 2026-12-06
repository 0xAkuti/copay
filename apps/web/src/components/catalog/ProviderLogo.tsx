import { useState } from "react";
import { providerHost } from "@/lib/gateway";
import { ProviderServiceIcon } from "./ProviderServiceIcon";

// Verified provider-owned assets; services without a logo get a relevant service icon.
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

export function ProviderLogo({ url, title, description, tags, className = "" }: {
  url: string;
  title: string;
  description?: string;
  tags?: readonly string[];
  className?: string;
}) {
  const host = providerHost(url);
  const src = logos[host];
  const [failed, setFailed] = useState<string | null>(null);
  return <span className={`catalog-provider-logo ${className}`} aria-hidden="true">
    {src && failed !== src
      ? <img src={src} alt="" width={40} height={40} loading="lazy" decoding="async" onError={() => setFailed(src)} />
      : <ProviderServiceIcon url={url} title={title} description={description} tags={tags} />}
  </span>;
}
