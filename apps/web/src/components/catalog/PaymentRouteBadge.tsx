import type { CatalogResource } from "@/lib/gateway";
import { providerNetwork } from "@/lib/provider-network";
import "@/styles/payment-route.css";

const networkAssets: Record<string, string> = {
  hedera: "/images/brands/hedera.svg",
  tachi: "/images/brands/tachi.svg",
};

export function NetworkMark({ network, className = "" }: { network: string; className?: string }) {
  const asset = Object.hasOwn(networkAssets, network) ? networkAssets[network] : undefined;
  return <span className={`catalog-network-mark ${className}`} aria-hidden="true">
    {asset ? <img src={asset} alt="" width={16} height={16} decoding="async" />
      : network === "base" ? <svg viewBox="0 0 1280 1280" width="16" height="16" focusable="false">
        {/* Official Base Square: https://github.com/base/brand-kit/blob/main/logo/TheSquare/Digital/Base_square_blue.svg */}
        <path fill="blue" d="M0,101.12c0-34.64,0-51.95,6.53-65.28,6.25-12.76,16.56-23.07,29.32-29.32C49.17,0,66.48,0,101.12,0h1077.76c34.63,0,51.96,0,65.28,6.53,12.75,6.25,23.06,16.56,29.32,29.32,6.52,13.32,6.52,30.64,6.52,65.28v1077.76c0,34.63,0,51.96-6.52,65.28-6.26,12.75-16.57,23.06-29.32,29.32-13.32,6.52-30.65,6.52-65.28,6.52H101.12c-34.64,0-51.95,0-65.28-6.52-12.76-6.26-23.07-16.57-29.32-29.32-6.53-13.32-6.53-30.65-6.53-65.28V101.12Z" />
      </svg>
        : <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" focusable="false">
          <circle cx="12" cy="12" r="9" /><ellipse cx="12" cy="12" rx="4" ry="9" /><path d="M3 12H21" />
        </svg>}
  </span>;
}

export function PaymentRouteBadge({ resource }: { resource: CatalogResource }) {
  const network = providerNetwork(resource);
  if (!network || network.key === "unknown") return null;

  return <span className="catalog-payment-route" title="CoPay pays the provider only when acquiring a new response.">
    <NetworkMark network={network.key} />
    <span>CoPay pays provider on {network.label}</span>
  </span>;
}
