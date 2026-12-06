import { decodeFunctionResult, encodeFunctionData, namehash, type Address, type Hex, type PublicClient } from "viem";
import { normalize } from "viem/ens";
import { dnsEncode } from "./encoding.ts";
import { permissionedResolverAbi, universalResolverAbi } from "./contracts.ts";
import { LOCAL_BATCH_GATEWAY } from "./ccip.ts";

const UR: Address = "0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe";

export interface RecordQuery {
  texts?: string[];
  /** Coin types (ENSIP-9/11). */
  addrs?: bigint[];
  /** ENSIP-24 data keys. */
  datas?: string[];
}

export interface Records {
  name: string;
  texts: Record<string, string | undefined>;
  addrs: Record<string, Hex | undefined>;
  datas: Record<string, Hex | undefined>;
}

/**
 * Reads ENS records the way any client does: through the Universal Resolver (ENSv2 walks the
 * registry tree to the closest resolver, so subnames without their own entry use their parent's).
 * Values are cached for `ttlMs`; a failed lookup is never cached.
 */
export class EnsReader {
  private readonly cache = new Map<string, { v: unknown; at: number }>();
  readonly universalResolver: Address;

  constructor(
    readonly client: PublicClient,
    private readonly o: { universalResolver?: Address; ttlMs?: number; now?: () => number } = {},
  ) {
    this.universalResolver = o.universalResolver ?? UR;
  }

  private now() {
    return (this.o.now ?? Date.now)();
  }

  /** One profile call through the Universal Resolver; undefined when the name or record doesn't exist. */
  private async call(name: string, fn: "text" | "addr" | "data", arg: string | bigint): Promise<Hex | string | undefined> {
    const n = normalize(name);
    const key = `${n}|${fn}|${arg}`;
    const hit = this.cache.get(key);
    if (hit && this.now() - hit.at < (this.o.ttlMs ?? 60_000)) return hit.v as Hex | string | undefined;
    const node = namehash(n);
    const data =
      fn === "text"
        ? encodeFunctionData({ abi: permissionedResolverAbi, functionName: "text", args: [node, arg as string] })
        : fn === "data"
          ? encodeFunctionData({ abi: permissionedResolverAbi, functionName: "data", args: [node, arg as string] })
          : encodeFunctionData({ abi: permissionedResolverAbi, functionName: "addr", args: [node, arg as bigint] });
    let v: Hex | string | undefined;
    try {
      const [result] = await this.client.readContract({ address: this.universalResolver, abi: universalResolverAbi, functionName: "resolveWithGateways", args: [dnsEncode(n), data, [LOCAL_BATCH_GATEWAY]] });
      const out = decodeFunctionResult({ abi: permissionedResolverAbi, functionName: fn, data: result }) as Hex | string;
      v = out === "" || out === "0x" ? undefined : out;
    } catch (e) {
      // Name not found / no resolver / record unsupported: "unset". Transport errors propagate.
      if (!isResolutionError(e)) throw e;
      v = undefined;
    }
    this.cache.set(key, { v, at: this.now() });
    return v;
  }

  text(name: string, key: string): Promise<string | undefined> {
    return this.call(name, "text", key) as Promise<string | undefined>;
  }

  addr(name: string, coinType: bigint): Promise<Hex | undefined> {
    return this.call(name, "addr", coinType) as Promise<Hex | undefined>;
  }

  data(name: string, key: string): Promise<Hex | undefined> {
    return this.call(name, "data", key) as Promise<Hex | undefined>;
  }

  async records(name: string, q: RecordQuery): Promise<Records> {
    const [texts, addrs, datas] = await Promise.all([
      Promise.all((q.texts ?? []).map(async (k) => [k, await this.text(name, k)] as const)),
      Promise.all((q.addrs ?? []).map(async (c) => [c.toString(), await this.addr(name, c)] as const)),
      Promise.all((q.datas ?? []).map(async (k) => [k, await this.data(name, k)] as const)),
    ]);
    return { name: normalize(name), texts: Object.fromEntries(texts), addrs: Object.fromEntries(addrs), datas: Object.fromEntries(datas) };
  }

  /** The resolver serving `name` (its own, or the closest ancestor's), or undefined. */
  async resolver(name: string): Promise<Address | undefined> {
    try {
      const [r] = await this.client.readContract({ address: this.universalResolver, abi: universalResolverAbi, functionName: "findResolver", args: [dnsEncode(normalize(name))] });
      return /^0x0{40}$/.test(r) ? undefined : r;
    } catch {
      return undefined;
    }
  }

  forget(name?: string): void {
    if (!name) return this.cache.clear();
    const n = normalize(name);
    for (const k of this.cache.keys()) if (k.startsWith(`${n}|`)) this.cache.delete(k);
  }
}

function isResolutionError(e: unknown): boolean {
  const s = `${(e as Error)?.name ?? ""} ${(e as Error)?.message ?? ""}`;
  // Reverts (ResolverNotFound, ResolverError, UnsupportedResolverProfile, …) mean "no such record";
  // HTTP/timeouts don't.
  return /revert|ResolverNotFound|ResolverError|Unsupported|returned no data|ContractFunctionExecutionError/i.test(s) && !/HTTP request failed|timed? ?out|fetch failed/i.test(s);
}
