import { normalize } from "viem/ens";
import type { PublicClient } from "viem";

export interface DiscoveredCoPay {
  name: string;
  gatewayUrl: string;
  mcpUrl?: string;
  context?: string;
  pricing?: unknown;
  stats?: unknown;
}

/** Find a CoPay gateway purely from its ENS name (no hard-coded endpoints). */
export async function discoverCoPay(client: PublicClient, name: string): Promise<DiscoveredCoPay> {
  const n = normalize(name);
  const get = (key: string) => client.getEnsText({ name: n, key }).catch(() => null);
  const [x402, url, mcp, context, pricing, stats] = await Promise.all([
    get("agent-endpoint[x402]"),
    get("url"),
    get("agent-endpoint[mcp]"),
    get("agent-context"),
    get("copay.pricing"),
    get("copay.stats"),
  ]);
  const gatewayUrl = x402 ?? url;
  if (!gatewayUrl) throw new Error(`${name} has no agent-endpoint[x402] or url record`);
  const parse = (s: string | null) => {
    try {
      return s ? JSON.parse(s) : undefined;
    } catch {
      return s ?? undefined;
    }
  };
  return { name: n, gatewayUrl, mcpUrl: mcp ?? undefined, context: context ?? undefined, pricing: parse(pricing), stats: parse(stats) };
}
