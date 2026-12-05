/**
 * Outbound requests to upstreams go only to public internet addresses. Upstream URLs come from
 * strangers (bazaar listings, provider submissions), so a URL that resolves to loopback, a private
 * network or the Docker bridge must not let them read internal services through CoPay. The check
 * runs at connect time, on every hop and redirect, so later DNS changes can't get around it.
 */
import { BlockList, isIP, type LookupFunction } from "node:net";
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { Agent, fetch as undiciFetch } from "undici";
import type { Fetcher } from "./upstream.ts";

const blocked = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)
  blocked.addSubnet(net, prefix, "ipv4");
for (const [net, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["64:ff9b::", 96],
  ["64:ff9b:1::", 48],
  ["100::", 64],
  ["2001:db8::", 32],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const)
  blocked.addSubnet(net, prefix, "ipv6");

export function isPublicAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) return !blocked.check(ip, "ipv4");
  if (v === 6) {
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
    if (mapped) return isPublicAddress(mapped[1]!);
    return !blocked.check(ip, "ipv6");
  }
  return false;
}

export class NonPublicAddressError extends Error {
  readonly code = "ENONPUBLIC";
}

const guardedLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses: LookupAddress[]) => {
    if (err) return callback(err, "", 0);
    const ok = addresses.filter((a) => isPublicAddress(a.address));
    if (!ok.length) return callback(new NonPublicAddressError(`${hostname} resolves to a non-public address`), "", 0);
    if ((options as { all?: boolean }).all) return (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, ok);
    callback(null, ok[0]!.address, ok[0]!.family);
  });
};

const agent = new Agent({ connect: { lookup: guardedLookup } });

/** `fetch` that only connects to public addresses (http and https). Accepts what `fetch` accepts. */
export const publicFetch: Fetcher = async (input: string | URL | Request, init?: RequestInit) => {
  if (input instanceof Request) {
    // A Request from Node's built-in fetch isn't the undici package's Request: pass its parts.
    const body = input.method === "GET" || input.method === "HEAD" ? undefined : await input.arrayBuffer();
    init = { method: input.method, headers: Object.fromEntries(input.headers), body, redirect: input.redirect, signal: input.signal, ...init };
    input = input.url;
  }
  const u = new URL(input);
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new NonPublicAddressError(`unsupported protocol ${u.protocol}`);
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) && !isPublicAddress(host)) throw new NonPublicAddressError(`${host} is not a public address`);
  return (await undiciFetch(u, { ...(init as object), dispatcher: agent })) as unknown as Response;
};
