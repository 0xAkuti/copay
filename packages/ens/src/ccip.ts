/**
 * The gateway side of CoPayOffchainResolver (ERC-3668 CCIP-Read, ENSIP-10 wildcard): decode what a
 * client asked about which name, answer from records the caller supplies, and sign the answer the way
 * the resolver checks it (ENS reference OffchainResolver format).
 */
import {
  bytesToString,
  decodeFunctionData,
  encodeAbiParameters,
  encodeFunctionResult,
  encodePacked,
  hexToBytes,
  keccak256,
  namehash,
  parseAbi,
  toFunctionSelector,
  getAddress,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
import type { RecordSet } from "./records.ts";

/** viem answers the Universal Resolver's batch lookups itself with this gateway URL (no third-party batch gateway). */
export const LOCAL_BATCH_GATEWAY = "x-batch-gateway:true";

export const resolverServiceAbi = parseAbi(["function resolve(bytes name, bytes data) view returns (bytes result, uint64 expires, bytes sig)"]);

const profileAbi = parseAbi([
  "function text(bytes32 node, string key) view returns (string)",
  "function addr(bytes32 node) view returns (address)",
  "function addr(bytes32 node, uint256 coinType) view returns (bytes)",
  "function data(bytes32 node, string key) view returns (bytes)",
  "function contenthash(bytes32 node) view returns (bytes)",
  "function multicall(bytes[] data) view returns (bytes[] results)",
]);

/** DNS wire format → dotted name (the inverse of dnsEncode). */
export function dnsDecode(encoded: Hex): string {
  const b = hexToBytes(encoded);
  const labels: string[] = [];
  for (let i = 0; i < b.length && b[i] !== 0; ) {
    const len = b[i]!;
    labels.push(bytesToString(b.slice(i + 1, i + 1 + len)));
    i += 1 + len;
  }
  return labels.join(".");
}

/** ABI-encoded answer to one resolver profile call (multicall answered call by call). */
export function answerQuery(name: string, data: Hex, rec: RecordSet | undefined): Hex {
  const selector = data.slice(0, 10).toLowerCase();
  const item = profileAbi.find((i) => toFunctionSelector(i) === selector);
  if (!item) throw new Error(`unsupported resolver call ${selector}`);
  const { args } = decodeFunctionData({ abi: [item], data }) as { args: readonly unknown[] };
  // A query for another node than the name asked about gets nothing.
  const own = item.name === "multicall" || args[0] === namehash(name);
  const r = own ? rec : undefined;
  const enc = (result: unknown) => encodeFunctionResult({ abi: [item], functionName: item.name, result } as never);
  switch (item.name) {
    case "multicall":
      return enc((args[0] as Hex[]).map((q) => answerQuery(name, q, rec)));
    case "text":
      return enc(r?.texts[args[1] as string] ?? "");
    case "data":
      return enc(r?.datas[args[1] as string] ?? "0x");
    case "contenthash":
      return enc("0x");
    case "addr": {
      if (args.length === 1) {
        const a = r?.addrs["60"];
        return enc(a && a !== "0x" ? getAddress(a) : zeroAddress);
      }
      return enc(r?.addrs[(args[1] as bigint).toString()] ?? "0x");
    }
  }
  throw new Error("unsupported resolver call");
}

/** The digest CoPayOffchainResolver.makeSignatureHash computes. */
export function ccipSignatureHash(target: Address, expires: bigint, request: Hex, result: Hex): Hex {
  return keccak256(encodePacked(["bytes2", "address", "uint64", "bytes32", "bytes32"], ["0x1900", target, expires, keccak256(request), keccak256(result)]));
}

export interface CcipSigner {
  address: Address;
  sign(p: { hash: Hex }): Promise<Hex>;
}

/**
 * Answer one CCIP-Read request for `sender` (the resolver) and sign it. `records` returns what a name
 * publishes, or undefined for names that don't exist (they resolve to empty records).
 */
export async function ccipAnswer(o: {
  sender: Address;
  request: Hex;
  records: (name: string) => RecordSet | undefined | Promise<RecordSet | undefined>;
  signer: CcipSigner;
  ttlS?: number;
  nowS?: number;
}): Promise<{ name: string; data: Hex }> {
  const { functionName, args } = decodeFunctionData({ abi: resolverServiceAbi, data: o.request });
  if (functionName !== "resolve") throw new Error("not a resolve request");
  const [dnsName, query] = args;
  const name = dnsDecode(dnsName);
  const result = answerQuery(name, query, await o.records(name));
  const expires = BigInt((o.nowS ?? Math.floor(Date.now() / 1000)) + (o.ttlS ?? 300));
  const sig = await o.signer.sign({ hash: ccipSignatureHash(o.sender, expires, o.request, result) });
  return { name, data: encodeAbiParameters([{ type: "bytes" }, { type: "uint64" }, { type: "bytes" }], [result, expires, sig]) };
}
