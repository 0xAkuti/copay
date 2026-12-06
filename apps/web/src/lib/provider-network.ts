import type { CatalogResource } from "./gateway";

export type ProviderNetwork = {
  /** Groups mainnet and test networks under their network family for filtering. */
  key: string;
  label: string;
  /** The provider's reported network; empty when only a legacy source identifies it. */
  network: string;
};

type NetworkResource = Pick<CatalogResource, "source" | "kind" | "upstreamNetwork">;

// Chain IDs match the workspace's viem chain definitions; Tachi uses its own EVM ID.
const families = [
  { key: "hedera", label: "Hedera", ids: ["hedera:mainnet", "hedera:testnet", "hedera:previewnet", "eip155:295", "eip155:296", "eip155:297"] },
  { key: "base", label: "Base", ids: ["eip155:8453", "eip155:84532"] },
  { key: "ethereum", label: "Ethereum", ids: ["eip155:1", "eip155:11155111"] },
  { key: "arbitrum", label: "Arbitrum", ids: ["eip155:42161", "eip155:421614"] },
  { key: "optimism", label: "Optimism", ids: ["eip155:10", "eip155:11155420"] },
  { key: "polygon", label: "Polygon", ids: ["eip155:137", "eip155:80002"] },
  { key: "bnb", label: "BNB Smart Chain", ids: ["eip155:56", "eip155:97"] },
  { key: "avalanche", label: "Avalanche", ids: ["eip155:43114", "eip155:43113"] },
  { key: "tachi", label: "Tachi", ids: ["eip155:1413695561"] },
] as const;

const byNetwork = new Map<string, { key: string; label: string }>(
  families.flatMap(({ key, label, ids }) => ids.map(id => [id, { key, label }] as const)),
);

export function providerNetwork(resource: NetworkResource): ProviderNetwork | null {
  // A public feed has no upstream payment network, even if an old record carries one.
  if (resource.source === "public-feed" || resource.kind === "public_json") return null;

  const network = resource.upstreamNetwork?.trim() ?? "";
  const family = byNetwork.get(network);
  if (family) return { ...family, network };

  // Legacy curated entries predate explicit network fields. Never override a reported network.
  if (resource.upstreamNetwork === undefined && resource.source === "curated:Base") {
    return { key: "base", label: "Base", network: "" };
  }

  return { key: "unknown", label: "Unknown network", network };
}

export function providerNetworkKey(resource: NetworkResource): string | null {
  return providerNetwork(resource)?.key ?? null;
}

export function providerNetworkName(resource: NetworkResource): string | null {
  return providerNetwork(resource)?.label ?? null;
}
