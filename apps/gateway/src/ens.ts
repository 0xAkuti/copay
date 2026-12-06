/**
 * CoPay's ENS agent. ENS decides who gets paid, and this is where the gateway acts on it:
 *
 * - **Payee pins.** A resource with an ENS name is only paid to that name's address for its network
 *   (`payeeFor`, used by `Upstream` before every upstream payment).
 * - **Self-check.** The instance's own name must publish this gateway's endpoint, payees and pool
 *   spenders; drift shows on `/v1/ens` and the dashboard.
 * - **Fleet.** Every listing gets `<id>.services.<name>` (spawned when it goes live, pruned when it
 *   has been gone or suspended for a while); every provider CoPay pins gets `<id>.providers.<name>`.
 * - **Verify.** `verify(name)` runs the ENSIP-25/26/28/31 checks plus a live 402 probe on any name.
 *
 * Writes are bounded by a daily gas budget and booked as costs.
 */
import {
  ENSV2,
  EnsReader,
  NAME_OWNER_ROLES,
  GATEWAY_KEY,
  chainIdOf,
  chainlinkAbi,
  coinTypeFor,
  diffRecords,
  dnsEncode,
  discoverCoPay,
  isEmpty,
  labelId,
  labelStatus,
  payeeBytes,
  payeeFromBytes,
  permissionedResolverAbi,
  PayeeVerifier,
  recordsMulticall,
  registryAbi,
  samePayee,
  send,
  toLabel,
  verifyAgentName,
  type EnsChain,
  type GatewayDescriptor,
  type NameReport,
  type RecordSet,
  type Wallet,
} from "@copay/ens";
import { encodeFunctionData, namehash, type Address, type Hex, type PublicClient } from "viem";
import { normalize } from "viem/ens";
import type { Store } from "./store.ts";
import type { Catalog, Fetcher, Resource } from "./upstream.ts";

/** The instance's ENS layout, as `packages/ens/scripts/setup.ts` wrote it to deployments/ens-<chain>.json. */
export interface EnsInstance {
  resolver: Address;
  registry: Address;
  operator: Address;
  pool: string;
  fleet: { resolver: Address; services: Address; providers: Address };
}

export interface EnsAgentOptions {
  chain: EnsChain;
  pub: PublicClient;
  /** This instance's name, e.g. testnet.copayagent.eth. */
  name: string;
  instance?: EnsInstance;
  /** Key holding the fleet's registrar and resolver roles (services. and providers.). Without it: read-only. */
  operator?: Wallet;
  catalog: Catalog;
  publicUrl: string;
  /** The gateway's own descriptor (GET /). */
  descriptor: () => Promise<GatewayDescriptor>;
  /** Public-only fetch for probing other agents' endpoints. */
  probeFetch?: Fetcher;
  store?: Store;
  /** Book ENS gas as a cost (micro-USD). */
  bookGas?: (usdMicros: bigint, tx: string, note: string) => void;
  /** Most ETH (wei) the agent spends on ENS writes in any 24 h. */
  gasBudgetWei?: bigint;
  /** Minimum time between live-record writes. */
  /** Spawn and prune the services fleet. */
  fleet?: boolean;
  /** Listings gone this long lose their name. */
  pruneAfterMs?: number;
  /** Most names spawned per fleet run. */
  spawnPerRun?: number;
  now?: () => number;
  log?: (msg: string, extra?: Record<string, unknown>) => void;
}

interface FleetEntry {
  id: string;
  spawnedAt: number;
  goneSince?: number;
  tx?: string;
}

const FLEET_META = "ens_fleet";
const PROVIDERS_META = "ens_providers";
const SPENT_META = "ens_gas_spent";

export class EnsAgent {
  readonly reader: EnsReader;
  readonly name: string;
  private readonly now: () => number;
  private readonly log: (msg: string, extra?: Record<string, unknown>) => void;
  private readonly fleet: Record<string, FleetEntry>;
  private readonly providers: Record<string, { name: string; payTo: string; network: string; tx?: string }>;
  private spent: Array<{ at: number; wei: string; tx: string; what: string }>;
  private last: { selfCheck?: SelfCheck; fleet?: { at: number; spawned: string[]; pruned: string[]; skipped?: string } } = {};
  private busy = false;

  constructor(private readonly o: EnsAgentOptions) {
    this.name = normalize(o.name);
    this.reader = new EnsReader(o.pub, { ttlMs: 10 * 60_000 });
    this.now = o.now ?? Date.now;
    this.log = o.log ?? (() => undefined);
    this.fleet = JSON.parse(o.store?.getMeta(FLEET_META) ?? "{}");
    this.providers = JSON.parse(o.store?.getMeta(PROVIDERS_META) ?? "{}");
    this.spent = JSON.parse(o.store?.getMeta(SPENT_META) ?? "[]");
  }

  get explorer() {
    return ENSV2[this.o.chain].explorer;
  }

  // ── payees ──────────────────────────────────────────────────────────────────

  /** The payee `r.ens` publishes for the resource's upstream network (fresh within 10 min). */
  readonly payeeFor = async (r: Resource): Promise<string | undefined> => {
    if (!r.ens || !r.upstreamNetwork) return undefined;
    const c = coinTypeFor(r.upstreamNetwork);
    return payeeFromBytes(c, await this.reader.addr(r.ens, c));
  };

  /**
   * A provider's own ENS name vouches for an endpoint when it publishes that endpoint as
   * `agent-endpoint[x402]` (same origin and path prefix) and the probed 402's payee as its address.
   */
  async verifyProvider(ens: string, url: string, network: string, payTo: string): Promise<{ ok: boolean; reason?: string }> {
    const n = normalize(ens);
    this.reader.forget(n);
    const [endpoint, bytes] = await Promise.all([this.reader.text(n, "agent-endpoint[x402]"), this.reader.addr(n, coinTypeFor(network))]);
    if (!endpoint) return { ok: false, reason: `${n} has no agent-endpoint[x402] record` };
    const e = new URL(endpoint);
    const u = new URL(url);
    if (e.origin !== u.origin || !u.pathname.startsWith(e.pathname.replace(/\/$/, ""))) return { ok: false, reason: `${n}'s agent-endpoint[x402] (${endpoint}) doesn't cover ${url}` };
    const expected = payeeFromBytes(coinTypeFor(network), bytes);
    if (!samePayee(expected, payTo)) return { ok: false, reason: `the endpoint asks to be paid to ${payTo}, but ${n} says ${expected ?? "nothing"} for ${network}` };
    return { ok: true };
  }

  // ── self-check ──────────────────────────────────────────────────────────────

  /** Does this instance's name publish what this gateway actually does? */
  async selfCheck(force = false): Promise<SelfCheck> {
    const c = this.last.selfCheck;
    if (c && !force && this.now() - c.at < 5 * 60_000) return c;
    const checks: SelfCheck["checks"] = [];
    try {
      if (force) this.reader.forget();
      const d = await this.o.descriptor();
      const found = await discoverCoPay(this.reader, this.name);
      checks.push({ check: "agent-endpoint[x402] is this gateway", ok: found.gatewayUrl === this.o.publicUrl.replace(/\/$/, ""), detail: found.gatewayUrl });
      const payees = new PayeeVerifier(this.reader, this.name, found.poolName);
      for (const r of d.rails) {
        const v = await payees.verifyPayee(r.network, r.payTo);
        checks.push({ check: `payee on ${r.network}`, ok: v.ok, detail: v.ok ? r.payTo : `ENS says ${v.expected ?? "nothing"}, gateway takes ${r.payTo}` });
        if (r.settlement) {
          const s = await payees.verifySpender(r.network, r.settlement);
          checks.push({ check: `pool spender on ${r.network}`, ok: s.ok, detail: s.ok ? r.settlement : `ENS says ${s.expected.join(", ") || "nothing"}` });
        }
      }
      const prefChains = new Set(found.preferences.map((p) => Number(p.chainId)));
      const railChains = d.rails.map((r) => chainIdOf(r.network));
      checks.push({ check: "ENSIP-31 lists this gateway's rails", ok: railChains.every((c) => prefChains.has(c)), detail: [...prefChains].join(", ") || "not set" });
    } catch (e) {
      checks.push({ check: "resolves", ok: false, detail: (e as Error).message });
    }
    this.last.selfCheck = { at: this.now(), ok: checks.every((x) => x.ok), checks };
    if (!this.last.selfCheck.ok) this.log("ens_self_check_failed", { name: this.name, failed: checks.filter((x) => !x.ok) });
    return this.last.selfCheck;
  }

  /** Verify any agent name (ENSIP-25/26/28/31 + a live 402 probe). */
  verify(name: string): Promise<NameReport> {
    return verifyAgentName(this.reader, name, { recordsChainId: ENSV2[this.o.chain].chainId, fetcher: this.o.probeFetch });
  }

  // ── writes (operator) ───────────────────────────────────────────────────────

  private spentToday(): bigint {
    const cutoff = this.now() - 86_400_000;
    this.spent = this.spent.filter((s) => s.at >= cutoff);
    return this.spent.reduce((s, x) => s + BigInt(x.wei), 0n);
  }

  /** Room in today's ENS gas budget for a call, by estimate. */
  private async affordable(to: Address, data: Hex): Promise<{ ok: boolean; reason?: string }> {
    const w = this.o.operator!;
    const [gas, price] = await Promise.all([this.o.pub.estimateGas({ account: w.account, to, data }), this.o.pub.getGasPrice()]);
    const cost = gas * price;
    const budget = this.o.gasBudgetWei ?? 3_000_000_000_000_000n;
    const left = budget - this.spentToday();
    return cost <= left ? { ok: true } : { ok: false, reason: `ENS gas budget: needs ~${cost} wei, ${left > 0n ? left : 0n} left today` };
  }

  private async write(what: string, to: Address, data: Hex): Promise<string> {
    const w = this.o.operator!;
    const s = await send(this.o.pub, w, what, to, data);
    const wei = s.gasUsed * s.effectiveGasPrice;
    this.spent.push({ at: this.now(), wei: wei.toString(), tx: s.hash, what });
    this.o.store?.setMeta(SPENT_META, JSON.stringify(this.spent));
    const usd = await this.ethUsd(wei);
    if (usd !== undefined && usd > 0n) this.o.bookGas?.(usd, s.hash, `ens: ${what}`);
    this.log("ens_write", { what, tx: s.hash, gas: s.gasUsed.toString(), wei: wei.toString(), usd: usd?.toString() });
    return s.hash;
  }

  /** wei → micro-USD via Chainlink (mainnet only; test ETH is worth nothing). */
  private async ethUsd(wei: bigint): Promise<bigint | undefined> {
    const feed = ENSV2[this.o.chain].ethUsdFeed;
    if (!feed) return undefined;
    try {
      const [, answer] = await this.o.pub.readContract({ address: feed, abi: chainlinkAbi, functionName: "latestRoundData" });
      return (wei * BigInt(answer)) / 10n ** 20n; // answer has 8 decimals; wei 18; micro-USD 6
    } catch {
      return undefined;
    }
  }

  private async writeRecords(resolver: Address, name: string, want: RecordSet, what: string): Promise<string | undefined> {
    const have = await this.reader.records(name, { texts: Object.keys(want.texts), datas: Object.keys(want.datas), addrs: Object.keys(want.addrs).map(BigInt) });
    const diff = diffRecords(want, have);
    if (isEmpty(diff)) return undefined;
    const data = recordsMulticall(name, diff)!;
    const room = await this.affordable(resolver, data);
    if (!room.ok) throw new BudgetError(room.reason!);
    const tx = await this.write(what, resolver, data);
    this.reader.forget(name);
    return tx;
  }

  /** Records of one listing's name. Payees stay anchored at the instance name (`copay.gateway`). */
  private serviceRecords(r: Resource): RecordSet {
    const endpoint = `${this.o.publicUrl.replace(/\/$/, "")}/v1/r/${r.id}`;
    const context = `${r.title}: ${r.description.slice(0, 160)}
Resold by ${this.name} (pooled, x402). Quote: ${this.o.publicUrl}/v1/quote/${r.id}. Pay only the payee of ${this.name}.`;
    return {
      texts: {
        description: r.title,
        "agent-context": context,
        "agent-endpoint[x402]": endpoint,
        [GATEWAY_KEY]: this.name,
        ...(r.ens ? { "copay.provider": r.ens } : {}),
      },
      datas: {},
      addrs: {},
    };
  }

  /**
   * One fleet run: every live listing has a name under services.<name>; listings gone (removed or
   * suspended) for `pruneAfterMs` lose theirs. Bounded per run and by the gas budget.
   */
  async fleetTick(): Promise<void> {
    if (!this.o.fleet || !this.o.operator || !this.o.instance || this.busy) return;
    this.busy = true;
    const spawned: string[] = [];
    const pruned: string[] = [];
    let skipped: string | undefined;
    const { services, resolver } = this.o.instance.fleet;
    const parent = `services.${this.name}`;
    try {
      const live = new Map(this.o.catalog.list().map((r) => [safeLabel(r.id), r]));
      // Prune first: frees budget for the listings that sell.
      for (const [label, e] of Object.entries(this.fleet)) {
        if (live.has(label)) {
          delete e.goneSince;
          continue;
        }
        e.goneSince ??= this.now();
        if (this.now() - e.goneSince < (this.o.pruneAfterMs ?? 6 * 3_600_000)) continue;
        // The fleet resolver keys records by name and answers for the whole subtree, so unregistering
        // alone would leave the name resolving: unlink its records first (recordId 0), then free the label.
        const name = `${label}.${parent}`;
        if ((await this.o.pub.readContract({ address: resolver, abi: permissionedResolverAbi, functionName: "getRecordId", args: [namehash(name)] })) !== 0n) {
          const unlink = encodeFunctionData({ abi: permissionedResolverAbi, functionName: "linkToRecord", args: [dnsEncode(name), 0n] });
          const r0 = await this.affordable(resolver, unlink);
          if (!r0.ok) throw new BudgetError(r0.reason!);
          await this.write(`unlink ${label}`, resolver, unlink);
        }
        const data = encodeFunctionData({ abi: registryAbi, functionName: "unregister", args: [labelId(label)] });
        const room = await this.affordable(services, data);
        if (!room.ok) throw new BudgetError(room.reason!);
        if ((await labelStatus(this.o.pub, services, label)) === 2) await this.write(`prune ${label}`, services, data);
        delete this.fleet[label];
        pruned.push(label);
        this.reader.forget(`${label}.${parent}`);
      }
      const expiry = BigInt(Math.floor(this.now() / 1000) + 365 * 86_400);
      for (const [label, r] of live) {
        if (spawned.length >= (this.o.spawnPerRun ?? 5)) break;
        if (!this.fleet[label] && (await labelStatus(this.o.pub, services, label)) !== 2) {
          const data = encodeFunctionData({ abi: registryAbi, functionName: "register", args: [label, this.o.operator.account.address, "0x0000000000000000000000000000000000000000", resolver, 0n, expiry] });
          const room = await this.affordable(services, data);
          if (!room.ok) throw new BudgetError(room.reason!);
          const tx = await this.write(`spawn ${label}`, services, data);
          this.fleet[label] = { id: r.id, spawnedAt: this.now(), tx };
          spawned.push(label);
        } else this.fleet[label] ??= { id: r.id, spawnedAt: this.now() };
        // Records are written (or refreshed) for every listed name; unchanged ones cost nothing.
        await this.writeRecords(resolver, `${label}.${parent}`, this.serviceRecords(r), `records ${label}`);
        this.o.store?.setMeta(FLEET_META, JSON.stringify(this.fleet));
      }
    } catch (e) {
      skipped = (e as Error).message;
      if (!(e instanceof BudgetError)) this.log("ens_fleet_failed", { error: skipped });
    } finally {
      this.o.store?.setMeta(FLEET_META, JSON.stringify(this.fleet));
      this.last.fleet = { at: this.now(), spawned, pruned, skipped };
      this.busy = false;
    }
  }

  /**
   * Publish the payee CoPay saw for a submitted provider under providers.<name>, so it is pinned in
   * public: CoPay pays only that address from now on. An EVM payee owns its name (it may move it to
   * its own resolver and change its address with its own key); others stay CoPay-held.
   */
  async nameProvider(r: Resource, payTo: string): Promise<string | undefined> {
    if (!this.o.operator || !this.o.instance || !r.upstreamNetwork) return undefined;
    const { providers, resolver } = this.o.instance.fleet;
    const label = safeLabel(r.id);
    const name = `${label}.providers.${this.name}`;
    // Names are ERC-1155 tokens: a payee with code (a contract or 7702 wallet) may reject the mint, so
    // only plain EOAs get to own theirs.
    const code = payTo.startsWith("0x") ? await this.o.pub.getCode({ address: payTo as Address }).catch(() => "0x01") : "0x01";
    const eoa = !code || code === "0x";
    const owner = eoa ? (payTo as Address) : this.o.operator.account.address;
    if ((await labelStatus(this.o.pub, providers, label)) !== 2) {
      const expiry = BigInt(Math.floor(this.now() / 1000) + 365 * 86_400);
      const data = encodeFunctionData({ abi: registryAbi, functionName: "register", args: [label, owner, "0x0000000000000000000000000000000000000000", resolver, owner === this.o.operator.account.address ? 0n : NAME_OWNER_ROLES, expiry] });
      const room = await this.affordable(providers, data);
      if (!room.ok) throw new BudgetError(room.reason!);
      await this.write(`name provider ${label}`, providers, data);
    }
    const c = coinTypeFor(r.upstreamNetwork);
    const tx = await this.writeRecords(
      resolver,
      name,
      { texts: { "agent-endpoint[x402]": r.url, description: r.title, [GATEWAY_KEY]: this.name, "copay.pinned": "payee seen at first probe" }, datas: {}, addrs: { [c.toString()]: payeeBytes(c, payTo) } },
      `pin ${label}`,
    );
    this.providers[label] = { name, payTo, network: r.upstreamNetwork, tx };
    this.o.store?.setMeta(PROVIDERS_META, JSON.stringify(this.providers));
    return name;
  }

  /** For /v1/ens and the dashboard. */
  async status() {
    const self = await this.selfCheck().catch(() => undefined);
    return {
      name: this.name,
      chain: this.o.chain,
      explorer: this.explorer,
      operator: this.o.operator?.account.address,
      instance: this.o.instance,
      selfCheck: self,
      fleet: {
        parent: `services.${this.name}`,
        names: Object.entries(this.fleet).map(([label, e]) => ({ name: `${label}.services.${this.name}`, resource: e.id, spawnedAt: new Date(e.spawnedAt).toISOString(), goneSince: e.goneSince ? new Date(e.goneSince).toISOString() : undefined, tx: e.tx })),
        lastRun: this.last.fleet,
      },
      providers: Object.values(this.providers),
      gas: { spentTodayWei: this.spentToday().toString(), budgetWei: (this.o.gasBudgetWei ?? 3_000_000_000_000_000n).toString(), recent: this.spent.slice(-10) },
    };
  }
}

export interface SelfCheck {
  at: number;
  ok: boolean;
  checks: Array<{ check: string; ok: boolean; detail?: string }>;
}

class BudgetError extends Error {}

/** Resource ids are slugs already; make sure they're valid labels. */
const safeLabel = (id: string) => toLabel(id);
