import { useState } from "react";
import { providerLogo } from "@/lib/provider-logo";
import { ProviderServiceIcon } from "./ProviderServiceIcon";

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
