/**
 * Verify an agent's ENS name the way a careful counterparty would before paying it: what it says it
 * does (ENSIP-26), how it wants to be paid (ENSIP-31) and to whom (addr records), which registry
 * entries it claims (ENSIP-25, checked against the agent's ERC-8004 registration file), which
 * accounts it operates (ENSIP-28 signed consent), and whether its live x402 endpoint asks to be
 * paid to the address the name publishes.
 */
import type { Address, Hex } from "viem";
import { normalize } from "viem/ens";
import { coinTypeFor, payeeFromBytes, samePayee } from "./coins.ts";
import { agentRegistrationKey, parsePaymentPreference } from "./encoding.ts";
import { CHAINS_KEY, decodeChains, decodeListing, listingKey, proofKey, verifyConsent, type ConsentCheck } from "./ensip28.ts";
import { parseAgentRegistry } from "./records.ts";
import type { EnsReader } from "./resolve.ts";

export const PROTOCOLS = ["x402", "mcp", "a2a", "web"] as const;

/** x402 network for an ENSIP-31 chain id. */
export const networkOfChain = (chainId: bigint): string => (chainId === 295n ? "hedera:mainnet" : chainId === 296n ? "hedera:testnet" : `eip155:${chainId}`);

export interface Check {
  check: string;
  ok: boolean;
  detail?: string;
}

export interface NameReport {
  name: string;
  ok: boolean;
  resolver?: Address;
  endpoints: Record<string, string>;
  context?: string;
  preferences: Array<{ network: string; token?: Address; payee?: string }>;
  registrations: Array<{ agentRegistry: string; agentId: string; linked: boolean; claimsName: boolean }>;
  accounts: ConsentCheck[];
  probe?: { url: string; status: number; accepts: Array<{ network: string; payTo: string; amount?: string; matchesName: boolean }> };
  checks: Check[];
}

export interface VerifyOptions {
  recordsChainId: number;
  /** HTTP client for the endpoint probe and the registration file (the gateway passes its public-only fetch). */
  fetcher?: (url: string, init?: RequestInit) => Promise<Response>;
  /** Probe `agent-endpoint[x402]` for a 402 and compare its payTo (default true). */
  probe?: boolean;
}

export async function verifyAgentName(reader: EnsReader, rawName: string, o: VerifyOptions): Promise<NameReport> {
  const name = normalize(rawName);
  const f = o.fetcher ?? ((u: string, i?: RequestInit) => fetch(u, i));
  const checks: Check[] = [];
  const add = (check: string, ok: boolean, detail?: string) => checks.push({ check, ok, ...(detail ? { detail } : {}) });

  const resolver = await reader.resolver(name);
  add("resolves", !!resolver, resolver ? `resolver ${resolver}` : "no resolver for this name");
  const r = await reader.records(name, { texts: ["agent-context", ...PROTOCOLS.map((p) => `agent-endpoint[${p}]`)], datas: ["payment-preference", CHAINS_KEY] });
  const endpoints = Object.fromEntries(PROTOCOLS.flatMap((p) => (r.texts[`agent-endpoint[${p}]`] ? [[p, r.texts[`agent-endpoint[${p}]`]!]] : [])));
  add("ENSIP-26 agent-context", !!r.texts["agent-context"]);
  add("ENSIP-26 endpoint", Object.keys(endpoints).length > 0, Object.keys(endpoints).join(", ") || "no agent-endpoint[…] records");

  // ENSIP-31 + payees
  const preferences: NameReport["preferences"] = [];
  if (r.datas["payment-preference"]) {
    try {
      for (const e of parsePaymentPreference(r.datas["payment-preference"])) {
        const network = networkOfChain(e.chainId);
        const c = coinTypeFor(network);
        preferences.push({ network, token: e.token, payee: payeeFromBytes(c, await reader.addr(name, c)) });
      }
      add("ENSIP-31 payment-preference", true, preferences.map((p) => p.network).join(", "));
      const missing = preferences.filter((p) => !p.payee);
      add("payee per preferred network", missing.length === 0, missing.length ? `no addr for ${missing.map((p) => p.network).join(", ")}` : undefined);
    } catch (e) {
      add("ENSIP-31 payment-preference", false, `malformed: ${(e as Error).message}`);
    }
  } else add("ENSIP-31 payment-preference", false, "not set");

  // ENSIP-25, starting from the agent's own registration file (registry entries claim the name).
  const registrations: NameReport["registrations"] = [];
  const base = endpoints.x402 ?? endpoints.web;
  if (base) {
    try {
      const res = await f(`${new URL(base).origin}/.well-known/agent-registration.json`, { signal: AbortSignal.timeout(8_000) });
      if (res.ok) {
        const file = (await res.json()) as { registrations?: Array<{ agentId: number | string; agentRegistry: string }>; services?: Array<{ name?: string; endpoint?: string }> };
        const claimsName = (file.services ?? []).some((s) => s.name?.toUpperCase() === "ENS" && s.endpoint && normalize(s.endpoint) === name);
        for (const reg of file.registrations ?? []) {
          const { chainId, address } = parseAgentRegistry(reg.agentRegistry);
          const linked = !!(await reader.text(name, agentRegistrationKey(chainId, address, Number(reg.agentId))));
          registrations.push({ agentRegistry: reg.agentRegistry, agentId: String(reg.agentId), linked, claimsName });
        }
      }
    } catch {
      /* no registration file */
    }
  }
  if (registrations.length) add("ENSIP-25 registry link", registrations.every((x) => x.linked && x.claimsName), registrations.map((x) => `${x.agentRegistry}#${x.agentId}${x.linked ? "" : " (no ENS record)"}${x.claimsName ? "" : " (file doesn't name it)"}`).join("; "));

  // ENSIP-28
  const accounts: ConsentCheck[] = [];
  let chains: bigint[] = [];
  try {
    chains = decodeChains(r.datas[CHAINS_KEY]);
  } catch {
    add("ENSIP-28 accounts", false, "malformed accounts-chains");
  }
  for (const chainId of chains) {
    let listed: Address[] = [];
    try {
      listed = decodeListing(await reader.data(name, listingKey(chainId)));
    } catch {
      add(`ENSIP-28 accounts[${chainId}]`, false, "malformed listing");
      continue;
    }
    for (const account of listed) accounts.push(await verifyConsent({ name, recordsChainId: o.recordsChainId, chainId, account, proof: (await reader.data(name, proofKey(chainId, account))) as Hex | undefined }));
  }
  if (chains.length) add("ENSIP-28 signed consent", accounts.length > 0 && accounts.every((a) => a.ok), accounts.map((a) => `${a.account}@${a.chainId}${a.ok ? "" : ` (${a.reason})`}`).join("; "));

  // Live probe: does the endpoint ask to be paid to the name's address?
  let probe: NameReport["probe"];
  if (o.probe !== false && endpoints.x402) {
    try {
      const res = await f(endpoints.x402, { signal: AbortSignal.timeout(10_000) });
      const accepts = await paymentAccepts(res);
      if (accepts.length) {
        const rows = await Promise.all(
          accepts.map(async (a) => {
            let expected: string | undefined;
            try {
              const c = coinTypeFor(a.network);
              expected = payeeFromBytes(c, await reader.addr(name, c));
            } catch {
              expected = undefined;
            }
            return { network: a.network, payTo: a.payTo, amount: a.amount, matchesName: samePayee(expected, a.payTo) };
          }),
        );
        probe = { url: endpoints.x402, status: res.status, accepts: rows };
        add("x402 payTo matches the name", rows.some((x) => x.matchesName), rows.map((x) => `${x.network} → ${x.payTo}${x.matchesName ? " ✓" : " ✗"}`).join("; "));
      } else probe = { url: endpoints.x402, status: res.status, accepts: [] };
    } catch (e) {
      add("x402 endpoint reachable", false, (e as Error).message);
    }
  }

  return {
    name,
    ok: checks.every((c) => c.ok),
    resolver,
    endpoints,
    context: r.texts["agent-context"],
    preferences,
    registrations,
    accounts,
    probe,
    checks,
  };
}

/** The `accepts` of an x402 402 response (v2 header or JSON body), or []. */
export async function paymentAccepts(res: Response): Promise<Array<{ network: string; payTo: string; amount?: string; scheme?: string; asset?: string }>> {
  if (res.status !== 402) return [];
  const h = res.headers.get("payment-required");
  let pr: { accepts?: Array<{ network: string; payTo: string; amount?: string; maxAmountRequired?: string; scheme?: string; asset?: string }> } | undefined;
  if (h) {
    try {
      pr = JSON.parse(Buffer.from(h, "base64").toString("utf8"));
    } catch {
      pr = undefined;
    }
  }
  if (!pr) pr = (await res.json().catch(() => undefined)) as typeof pr;
  return (pr?.accepts ?? []).map((a) => ({ network: a.network, payTo: a.payTo, amount: a.amount ?? a.maxAmountRequired, scheme: a.scheme, asset: a.asset }));
}
