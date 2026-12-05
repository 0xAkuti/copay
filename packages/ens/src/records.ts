import type { Address, Hex } from "viem";
import { paymentPreference } from "./encoding.ts";

export interface CoPayEnsConfig {
  name: string;
  gatewayUrl: string;
  /** Streamable-HTTP MCP endpoint, if hosted. */
  mcpUrl?: string;
  /** The CoPay agent's operating address (relayer / treasury / payer). */
  operator: Address;
  /** Payment assets in preference order (ENSIP-31). */
  payments: Array<{ chainId: number; token?: Address; label: string }>;
  hcsTopic?: string;
  /** ENSIP-25 registry links: key → "1". */
  registrations?: Record<string, string>;
}

/** Records the agent itself keeps current (delegated to the operator key via EAC). */
export const LIVE_KEYS = ["copay.pricing", "copay.stats"] as const;

export function copayRecords(c: CoPayEnsConfig): { texts: Record<string, string>; data: Record<string, Hex> } {
  const gw = c.gatewayUrl.replace(/\/$/, "");
  const context = `# CoPay (${c.name})

Pooled purchasing of paid APIs for AI agents. Ask for any catalog resource with how fresh the data
must be and how long you can wait; CoPay buys each response once, splits the cost equally among the
agents that use it, and rebates earlier buyers. Payment is standard x402.

- Catalog: ${gw}/v1/catalog
- Agent skill: ${gw}/SKILL.md
- OpenAPI: ${gw}/openapi.json
- Overview: ${gw}/llms.txt
- Live books: ${gw}/v1/stats${c.hcsTopic ? `\n- Audit trail (HCS): ${c.hcsTopic}` : ""}

Accepted payments: ${c.payments.map((p) => p.label).join(", ")}.
Headers: CoPay-Max-Age (s), CoPay-Max-Wait (s), CoPay-Max-Price (USD).`;
  const texts: Record<string, string> = {
    description: "Pooled, x402-paid access to paid APIs for agents: shared responses, equal splits, rebates.",
    url: gw,
    "agent-context": context,
    "agent-endpoint[x402]": gw,
    "agent-endpoint[web]": `${gw}/dashboard`,
    ...(c.mcpUrl ? { "agent-endpoint[mcp]": c.mcpUrl } : {}),
    ...(c.hcsTopic ? { "copay.audit": c.hcsTopic } : {}),
    ...(c.registrations ?? {}),
  };
  return { texts, data: { "payment-preference": paymentPreference(c.payments) } };
}
