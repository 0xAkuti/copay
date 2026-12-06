import type { Address, PublicClient } from "viem";
import { normalize } from "viem/ens";
import { coinTypeFor, HBAR_COIN_TYPE, hederaEvmChainId, payeeFromBytes, samePayee } from "./coins.ts";
import { evmCoinType } from "./contracts.ts";
import { parsePaymentPreference } from "./encoding.ts";
import { POOL_KEY } from "./records.ts";
import { EnsReader } from "./resolve.ts";

export interface DiscoveredCoPay {
  name: string;
  gatewayUrl: string;
  mcpUrl?: string;
  context?: string;
  /** ENSIP-31 entries in preference order (empty when unset or malformed: the whole record is ignored then). */
  preferences: Array<{ chainId: bigint; token?: Address }>;
  /** Subname holding the pool spenders. */
  poolName: string;
}

const readerOf = (c: PublicClient | EnsReader) => (c instanceof EnsReader ? c : new EnsReader(c));

/** Find a CoPay gateway purely from its ENS name (no hard-coded endpoints). */
export async function discoverCoPay(client: PublicClient | EnsReader, name: string): Promise<DiscoveredCoPay> {
  const reader = readerOf(client);
  const n = normalize(name);
  const r = await reader.records(n, { texts: ["agent-endpoint[x402]", "url", "agent-endpoint[mcp]", "agent-context", POOL_KEY], datas: ["payment-preference"] });
  const gatewayUrl = r.texts["agent-endpoint[x402]"] ?? r.texts.url;
  if (!gatewayUrl) throw new Error(`${name} has no agent-endpoint[x402] or url record`);
  let preferences: DiscoveredCoPay["preferences"] = [];
  try {
    preferences = r.datas["payment-preference"] ? parsePaymentPreference(r.datas["payment-preference"]) : [];
  } catch {
    preferences = []; // ENSIP-31: a malformed record is ignored as a whole
  }
  return {
    name: n,
    gatewayUrl: gatewayUrl.replace(/\/$/, ""),
    mcpUrl: r.texts["agent-endpoint[mcp]"],
    context: r.texts["agent-context"],
    preferences,
    poolName: r.texts[POOL_KEY] ?? `pool.${n}`,
  };
}

/**
 * Checks payees against a name before money moves: an x402 `payTo` must be the name's address for
 * that network, and a pool approval's spender must be an address of its pool subname.
 */
export class PayeeVerifier {
  readonly reader: EnsReader;
  constructor(
    client: PublicClient | EnsReader,
    readonly name: string,
    readonly poolName = `pool.${name}`,
  ) {
    this.reader = readerOf(client);
  }

  /** The payee the name publishes for an x402 network, or undefined. */
  async payee(network: string): Promise<string | undefined> {
    const c = coinTypeFor(network);
    return payeeFromBytes(c, await this.reader.addr(this.name, c));
  }

  /** Pool spenders for a network: the EVM contract, and on Hedera also its account id. */
  async spenders(network: string): Promise<string[]> {
    const chainId = hederaEvmChainId(network) ?? Number(/^eip155:(\d+)$/.exec(network)?.[1] ?? NaN);
    const out: string[] = [];
    if (Number.isFinite(chainId)) {
      const c = evmCoinType(chainId);
      const v = payeeFromBytes(c, await this.reader.addr(this.poolName, c));
      if (v) out.push(v);
    }
    if (network.startsWith("hedera:")) {
      const v = payeeFromBytes(HBAR_COIN_TYPE, await this.reader.addr(this.poolName, HBAR_COIN_TYPE));
      if (v) out.push(v);
    }
    return out;
  }

  async verifyPayee(network: string, payTo: string): Promise<{ ok: boolean; expected?: string }> {
    const expected = await this.payee(network);
    return { ok: samePayee(expected, payTo), expected };
  }

  async verifySpender(network: string, spender: string): Promise<{ ok: boolean; expected: string[] }> {
    const expected = await this.spenders(network);
    return { ok: expected.some((e) => samePayee(e, spender)), expected };
  }
}
