import { encodeFunctionData, type Address, type Hex } from "viem";
import { coinTypeFor, HBAR_COIN_TYPE, hederaEvmChainId, payeeBytes } from "./coins.ts";
import { evmCoinType, permissionedResolverAbi } from "./contracts.ts";
import { agentRegistrationKey, dnsEncode, paymentPreference } from "./encoding.ts";

/** Records the agent keeps current itself (delegated to its operator key via EAC). */

/** Text key naming the subname that holds the pool spender (settlement contract) per chain. */
export const POOL_KEY = "copay.pool";
/** Text key on fleet names pointing at the instance name whose addr records are the payees. */
export const GATEWAY_KEY = "copay.gateway";

/** The part of a CoPay gateway's public descriptor (`GET /`) its ENS records are built from. */
export interface GatewayDescriptor {
  name?: string;
  description?: string;
  endpoints: Record<string, string>;
  rails: Array<{ id: string; network: string; token: string; asset: string; payTo: string; settlement?: string }>;
  audit?: { hcsTopic: string; explorer?: string };
  identity?: { erc8004?: Array<{ agentId: string | number; agentRegistry: string }> };
}

export interface RecordSet {
  texts: Record<string, string>;
  datas: Record<string, Hex>;
  /** coin type (decimal string) → address bytes */
  addrs: Record<string, Hex>;
}

export const emptyRecords = (): RecordSet => ({ texts: {}, datas: {}, addrs: {} });

/** Chain id of an x402 network as ERC-7930 / ENSIP-31 see it. */
export function chainIdOf(network: string): number {
  const h = hederaEvmChainId(network);
  if (h) return h;
  const m = /^eip155:(\d+)$/.exec(network);
  if (!m) throw new Error(`unknown network ${network}`);
  return Number(m[1]);
}

/** Token address for ERC-7930: EVM tokens as is, Hedera tokens (`0.0.N`) via their long-zero EVM facade. */
export function tokenAddressOf(asset: string): Address {
  if (asset.startsWith("0x")) return asset as Address;
  const num = BigInt(asset.split(".")[2] ?? "0");
  return `0x${num.toString(16).padStart(40, "0")}` as Address;
}

/** `eip155:296:0x8004…` → { chainId, address } */
export function parseAgentRegistry(s: string): { chainId: number; address: Address } {
  const m = /^eip155:(\d+):(0x[0-9a-fA-F]{40})$/.exec(s);
  if (!m) throw new Error(`bad agentRegistry ${s}`);
  return { chainId: Number(m[1]), address: m[2] as Address };
}

/**
 * The records of a CoPay instance name, derived from its live descriptor (nothing hand-typed):
 * ENSIP-26 context and endpoints, ENSIP-31 payment preferences (the rails it accepts), the payee
 * per network as addr records (what clients verify x402 `payTo` against), ENSIP-25 links to its
 * ERC-8004 entries, and the pool subname that holds the approval spenders.
 */
export function instanceRecords(name: string, d: GatewayDescriptor): RecordSet {
  const x402 = d.endpoints.catalog ? d.endpoints.catalog.replace(/\/v1\/catalog$/, "") : "";
  if (!x402) throw new Error("descriptor has no catalog endpoint");
  const accepts = d.rails.map((r) => `${r.token} on ${r.network}`).join(", ");
  const context = `# ${d.name ?? "CoPay"} (${name})

Pooled purchasing of paid APIs for AI agents, paid with standard x402. Ask for a catalog resource
with how fresh it must be (CoPay-Max-Age) and how long you can wait (CoPay-Max-Wait): CoPay buys
each response once, splits the cost equally among the agents that use it and rebates earlier buyers.

Verify before you pay: the x402 \`payTo\` must equal this name's address for the network
(ENSIP-9/11; Hedera account ids under coin type 3030). Pool approvals go to the addresses of
\`pool.${name}\`. Accepted: ${accepts} (ENSIP-31 \`payment-preference\`).

- Catalog: ${x402}/v1/catalog
- Skill: ${x402}/SKILL.md · OpenAPI: ${x402}/openapi.json · Overview: ${x402}/llms.txt
- Live books: ${x402}/v1/stats${d.audit ? ` · HCS audit topic ${d.audit.hcsTopic}` : ""}`;
  const texts: Record<string, string> = {
    description: "Pooled, x402-paid access to paid APIs for agents: shared responses, equal splits, rebates.",
    url: x402,
    "agent-context": context,
    "agent-endpoint[x402]": x402,
    ...(d.endpoints.dashboard ? { "agent-endpoint[web]": d.endpoints.dashboard } : {}),
    ...(d.endpoints.mcp ? { "agent-endpoint[mcp]": d.endpoints.mcp } : {}),
    ...(d.audit ? { "copay.audit": d.audit.hcsTopic } : {}),
    [POOL_KEY]: `pool.${name}`,
  };
  for (const r of d.identity?.erc8004 ?? []) {
    const reg = parseAgentRegistry(r.agentRegistry);
    texts[agentRegistrationKey(reg.chainId, reg.address, Number(r.agentId))] = "1";
  }
  const addrs: Record<string, Hex> = {};
  for (const r of d.rails) addrs[coinTypeFor(r.network).toString()] = payeeBytes(coinTypeFor(r.network), r.payTo);
  const datas = { "payment-preference": paymentPreference(d.rails.map((r) => ({ chainId: chainIdOf(r.network), token: tokenAddressOf(r.asset) }))) };
  return { texts, datas, addrs };
}

/**
 * `pool.<name>`: the contracts agents approve for pools (CoPaySettlement), per chain. Hedera rails
 * also get the contract's account id under HBAR's coin type (native allowances name it that way).
 */
export function poolRecords(d: GatewayDescriptor, hederaContractIds: Record<string, string> = {}): RecordSet {
  const addrs: Record<string, Hex> = {};
  for (const r of d.rails) {
    if (!r.settlement) continue;
    addrs[evmCoinType(chainIdOf(r.network)).toString()] = r.settlement.toLowerCase() as Hex;
    const id = hederaContractIds[r.network];
    if (r.network.startsWith("hedera:") && id) addrs[HBAR_COIN_TYPE.toString()] = payeeBytes(HBAR_COIN_TYPE, id);
  }
  return { texts: { description: "CoPay pool settlement contracts: the only spenders agents should approve for CoPay pools." }, datas: {}, addrs };
}

/** Resolver setter calls for a record set on `name`. */
export function recordCalls(name: string, r: RecordSet): Hex[] {
  const dns = dnsEncode(name);
  return [
    ...Object.entries(r.texts).map(([k, v]) => encodeFunctionData({ abi: permissionedResolverAbi, functionName: "setText", args: [dns, k, v] })),
    ...Object.entries(r.datas).map(([k, v]) => encodeFunctionData({ abi: permissionedResolverAbi, functionName: "setData", args: [dns, k, v] })),
    ...Object.entries(r.addrs).map(([c, v]) => encodeFunctionData({ abi: permissionedResolverAbi, functionName: "setAddress", args: [dns, BigInt(c), v] })),
  ];
}

/** Only the records whose current value differs (so reruns cost nothing when nothing changed). */
export function diffRecords(want: RecordSet, have: { texts: Record<string, string | undefined>; datas: Record<string, Hex | undefined>; addrs: Record<string, Hex | undefined> }): RecordSet {
  const out = emptyRecords();
  for (const [k, v] of Object.entries(want.texts)) if ((have.texts[k] ?? "") !== v) out.texts[k] = v;
  for (const [k, v] of Object.entries(want.datas)) if ((have.datas[k] ?? "0x").toLowerCase() !== v.toLowerCase()) out.datas[k] = v;
  for (const [k, v] of Object.entries(want.addrs)) if ((have.addrs[k] ?? "0x").toLowerCase() !== v.toLowerCase()) out.addrs[k] = v;
  return out;
}

export const isEmpty = (r: RecordSet) => !Object.keys(r.texts).length && !Object.keys(r.datas).length && !Object.keys(r.addrs).length;
