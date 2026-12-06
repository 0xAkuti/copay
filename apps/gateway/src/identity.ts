/**
 * CoPay's agent identity on Hedera:
 *
 * - ERC-8004 (Trustless Agents): CoPay is an agent NFT in the canonical IdentityRegistry on Hedera
 *   (testnet 0x8004A818…BD9e). Its agentURI is the registration file below, served by the gateway
 *   at /.well-known/agent-registration.json (which also proves the endpoint domain). The human
 *   DEPLOYER key owns the entry; CoPay's operating key is its verified `agentWallet`.
 * - HCS-14 (Universal Agent ID): a deterministic `uaid:aid:` id derived from the ERC-8004 entry,
 *   so Hedera agent directories (HOL registry broker) can address CoPay across registries.
 */
import { createHash } from "node:crypto";

/** HCS-14 canonical agent data (all fields required; skills are numeric ids, sorted). */
export interface Hcs14AgentData {
  registry: string;
  name: string;
  version: string;
  protocol: string;
  nativeId: string;
  skills: number[];
}

export interface Hcs14Params {
  uid?: string;
  registry?: string;
  proto?: string;
  nativeId?: string;
  domain?: string;
}

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export function base58(bytes: Uint8Array): string {
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  let n = 0n;
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  let out = "";
  while (n > 0n) {
    out = B58[Number(n % 58n)] + out;
    n /= 58n;
  }
  return "1".repeat(zeros) + out;
}

/** HCS-14 canonical JSON: trimmed fields, registry/protocol lowercased, skills sorted, fixed key order. */
export function hcs14Canonical(d: Hcs14AgentData): string {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(d.protocol.trim().toLowerCase())) throw new Error(`HCS-14: bad protocol "${d.protocol}"`);
  return JSON.stringify({
    skills: [...d.skills].sort((a, b) => a - b),
    name: d.name.trim(),
    nativeId: d.nativeId.trim(),
    protocol: d.protocol.trim().toLowerCase(),
    registry: d.registry.trim().toLowerCase(),
    version: d.version.trim(),
  });
}

/** HCS-14 AID-form UAID: `uaid:aid:<base58(sha384(canonical))>;uid=…;registry=…;proto=…;nativeId=…`. */
export function hcs14Uaid(d: Hcs14AgentData, params: Hcs14Params = {}): string {
  const id = base58(createHash("sha384").update(hcs14Canonical(d), "utf8").digest());
  const p: Hcs14Params = { uid: "0", registry: d.registry.trim().toLowerCase(), nativeId: d.nativeId.trim(), ...params };
  const parts = (["uid", "registry", "proto", "nativeId", "domain"] as const).filter((k) => p[k]).map((k) => `${k}=${p[k]}`);
  return `uaid:aid:${id}${parts.length ? `;${parts.join(";")}` : ""}`;
}

/** What deployments/erc8004-<network>.json records after registration. */
export interface Erc8004Deployment {
  chainId: number;
  /** CAIP-2 + registry address, as ERC-8004 `agentRegistry` (e.g. eip155:296:0x8004…). */
  agentRegistry: string;
  identityRegistry: string;
  reputationRegistry?: string;
  agentId: string;
  owner: string;
  agentWallet: string;
  agentURI: string;
  uaid: string;
  txs: Record<string, string>;
}

/** The HCS-14 agent data CoPay derives its UAID from (nativeId follows the HOL broker: `<chainId>:<agentId>`). */
export function copayHcs14Data(chainId: number, agentId: string | bigint): Hcs14AgentData {
  return { registry: "erc-8004", name: "CoPay", version: "1.0.0", protocol: "x402", nativeId: `${chainId}:${agentId}`, skills: [] };
}

export function copayUaid(chainId: number, agentId: string | bigint): string {
  return hcs14Uaid(copayHcs14Data(chainId, agentId), { proto: "x402" });
}

export interface RegistrationInput {
  publicUrl: string;
  name?: string;
  ensName?: string;
  mcp?: boolean;
  hederaAccount?: string;
  hederaNetwork?: string;
  hcsTopic?: string;
  /** EVM address CoPay operates with (agentWallet). */
  operator?: string;
  erc8004?: Erc8004Deployment[];
}

/** ERC-8004 agent registration file (registration-v1). */
export function agentRegistration(i: RegistrationInput) {
  const url = i.publicUrl.replace(/\/$/, "");
  const regs = i.erc8004 ?? [];
  const uaids = regs.map((r) => r.uaid);
  return {
    type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
    name: i.name ?? "CoPay",
    description:
      "Pooled purchasing of paid APIs for AI agents. CoPay buys each x402 API response once, serves it to every agent that " +
      "needs the same data within its freshness bound, splits the cost equally and rebates earlier buyers. It is a " +
      "self-funding agent: it earns a fee per request and pays its own upstream APIs, gas and audit log, with public books on HCS.",
    image: `${url}/icon.svg`,
    services: [
      { name: "web", endpoint: `${url}/dashboard` },
      { name: "x402", endpoint: `${url}/v1/catalog` },
      ...(i.mcp !== false ? [{ name: "MCP", endpoint: `${url}/mcp`, version: "2025-06-18" }] : []),
      { name: "OpenAPI", endpoint: `${url}/openapi.json` },
      { name: "agent-skill", endpoint: `${url}/SKILL.md` },
      ...(i.ensName ? [{ name: "ENS", endpoint: i.ensName, version: "v2" }] : []),
      ...uaids.map((u) => ({ name: "HCS-14", endpoint: u })),
    ],
    x402Support: true,
    active: true,
    registrations: regs.map((r) => ({ agentId: Number(r.agentId), agentRegistry: r.agentRegistry })),
    supportedTrust: ["reputation"],
    ...(i.hederaAccount
      ? {
          hedera: {
            network: i.hederaNetwork,
            account: i.hederaAccount,
            ...(i.operator ? { evmAddress: i.operator } : {}),
            ...(i.hcsTopic ? { auditTopic: i.hcsTopic } : {}),
            ...(uaids[0] ? { uaid: uaids[0] } : {}),
          },
        }
      : {}),
  };
}

/** A plain mark for registries and wallets that show the agent's image. */
export const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="180 182 890 890"><rect x="180" y="182" width="890" height="890" rx="195" fill="#111"/><path fill="#fff" d="M231 283H515L790 559H1033V706H809L544 971H217L317 818H497L706 642L501 447H350Z M224 557H591L662 638L599 705H332Z"/></svg>`;
