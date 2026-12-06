import { describe, expect, it } from "vitest";
import { decodeAbiParameters, decodeFunctionResult, encodeFunctionData, namehash, pad, parseAbi, recoverAddress, toHex, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import {
  HBAR_COIN_TYPE,
  agentRegistrationKey,
  answerQuery,
  ccipAnswer,
  ccipSignatureHash,
  dnsDecode,
  dnsEncode,
  resolverServiceAbi,
  coinTypeFor,
  decodeChains,
  decodeHederaId,
  decodeListing,
  decodeProof,
  diffRecords,
  encodeChains,
  encodeHederaId,
  encodeListing,
  encodeProof,
  instanceRecords,
  isEmpty,
  parsePaymentPreference,
  payeeBytes,
  payeeFromBytes,
  poolRecords,
  samePayee,
  signConsent,
  toLabel,
  verifyConsent,
  type GatewayDescriptor,
} from "../src/index.ts";

const descriptor: GatewayDescriptor = {
  name: "CoPay",
  endpoints: { catalog: "https://copay.example/v1/catalog", dashboard: "https://copay.example/dashboard", mcp: "https://copay.example/mcp" },
  rails: [
    { id: "hedera-testnet", network: "hedera:testnet", token: "USDC", asset: "0.0.429274", payTo: "0.0.11744463", settlement: "0xdf19439f80096275d57a37187644d3f342165d1e" },
    { id: "tachi", network: "eip155:1413695561", token: "tUSD", asset: "0xaf7616694731f22Ca05EdA8bec2E287Cb76BC274", payTo: "0x5523822946E7cf09dDaB18474fc49109E4F35912", settlement: "0x96BD70DF55d2ef9abF4672B08CeBeb9C368570eB" },
  ],
  audit: { hcsTopic: "0.0.11745828" },
  identity: { erc8004: [{ agentId: "493", agentRegistry: "eip155:296:0x8004A818BFB912233c491871b3d84c89A494BD9e" }] },
};

describe("coin types and payees", () => {
  it("maps x402 networks to ENS coin types", () => {
    expect(coinTypeFor("hedera:mainnet")).toBe(3030n);
    expect(coinTypeFor("hedera:testnet")).toBe(3030n);
    expect(coinTypeFor("eip155:1")).toBe(60n);
    expect(coinTypeFor("eip155:8453")).toBe(0x80002105n);
    expect(coinTypeFor("eip155:1413695561")).toBe(0x80000000n | 1413695561n);
  });

  it("encodes Hedera ids like @ensdomains/address-encoder (shard u32, realm u64, num u64)", () => {
    expect(encodeHederaId("0.0.11744463")).toBe(`0x${"0".repeat(34)}b334cf`);
    expect(encodeHederaId("1.2.3")).toBe(`0x00000001${"0".repeat(15)}2${"0".repeat(15)}3`);
    expect(decodeHederaId(encodeHederaId("0.0.11744463"))).toBe("0.0.11744463");
    expect(decodeHederaId(encodeHederaId("1.2.3"))).toBe("1.2.3");
    expect(() => encodeHederaId("0x12")).toThrow();
  });

  it("round-trips payees and compares them the way x402 writes them", () => {
    expect(payeeFromBytes(HBAR_COIN_TYPE, payeeBytes(HBAR_COIN_TYPE, "0.0.1234"))).toBe("0.0.1234");
    const evm = coinTypeFor("eip155:8453");
    expect(payeeFromBytes(evm, payeeBytes(evm, "0x5523822946e7cf09ddab18474fc49109e4f35912"))).toBe("0x5523822946E7cf09dDaB18474fc49109E4F35912");
    expect(payeeFromBytes(evm, "0x")).toBeUndefined();
    expect(samePayee("0xAbC0000000000000000000000000000000000001", "0xabc0000000000000000000000000000000000001")).toBe(true);
    expect(samePayee("0.0.1", "0.0.10")).toBe(false);
    expect(samePayee(undefined, "0.0.1")).toBe(false);
  });

  it("makes DNS labels from listing ids", () => {
    expect(toLabel("usevouch-price")).toBe("usevouch-price");
    expect(toLabel("Glassnode: BTC/USD!")).toBe("glassnode-btc-usd");
    expect(toLabel("x".repeat(80)).length).toBe(63);
  });
});

describe("instance records come from the gateway descriptor", () => {
  it("publishes endpoints, payees per network, ENSIP-31 rails, ENSIP-25 links and the pool name", () => {
    const r = instanceRecords("testnet.copayagent.eth", descriptor);
    expect(r.texts["agent-endpoint[x402]"]).toBe("https://copay.example");
    expect(r.texts["agent-endpoint[mcp]"]).toBe("https://copay.example/mcp");
    expect(r.texts["copay.pool"]).toBe("pool.testnet.copayagent.eth");
    expect(r.texts[agentRegistrationKey(296, "0x8004A818BFB912233c491871b3d84c89A494BD9e", 493)]).toBe("1");
    expect(payeeFromBytes(3030n, r.addrs["3030"])).toBe("0.0.11744463");
    expect(payeeFromBytes(coinTypeFor("eip155:1413695561"), r.addrs[coinTypeFor("eip155:1413695561").toString()])).toBe("0x5523822946E7cf09dDaB18474fc49109E4F35912");
    expect(parsePaymentPreference(r.datas["payment-preference"]!)).toEqual([
      { chainId: 296n, token: "0x0000000000000000000000000000000000068cDa" },
      { chainId: 1413695561n, token: "0xaf7616694731f22Ca05EdA8bec2E287Cb76BC274" },
    ]);
  });

  it("lists pool spenders per chain, with the Hedera contract id under 3030", () => {
    const p = poolRecords(descriptor, { "hedera:testnet": "0.0.5001" });
    expect(payeeFromBytes(0x80000128n, p.addrs[(0x80000128n).toString()])?.toLowerCase()).toBe("0xdf19439f80096275d57a37187644d3f342165d1e");
    expect(payeeFromBytes(3030n, p.addrs["3030"])).toBe("0.0.5001");
  });

  it("diffs against what's on chain so reruns write nothing", () => {
    const want = instanceRecords("testnet.copayagent.eth", descriptor);
    expect(isEmpty(diffRecords(want, { texts: { ...want.texts }, datas: { ...want.datas }, addrs: Object.fromEntries(Object.entries(want.addrs).map(([k, v]) => [k, v.toUpperCase().replace("0X", "0x") as Hex])) }))).toBe(true);
    const d = diffRecords(want, { texts: { ...want.texts, url: "https://old.example" }, datas: {}, addrs: {} });
    expect(Object.keys(d.texts)).toEqual(["url"]);
    expect(Object.keys(d.datas)).toEqual(["payment-preference"]);
    expect(Object.keys(d.addrs).length).toBe(2);
  });
});

describe("CCIP-Read answers for listing names", () => {
  const abi = parseAbi([
    "function text(bytes32 node, string key) view returns (string)",
    "function addr(bytes32 node) view returns (address)",
    "function multicall(bytes[] data) view returns (bytes[] results)",
  ]);
  const name = "btc-risk.services.testnet.copayagent.eth";
  const rec = { texts: { "agent-endpoint[x402]": "https://copay.example/v1/r/btc-risk" }, datas: {}, addrs: {} };
  const text = (n: string, key: string) => encodeFunctionData({ abi, functionName: "text", args: [namehash(n), key] });

  it("decodes DNS names and answers text, addr and multicall queries", () => {
    expect(dnsDecode(dnsEncode(name))).toBe(name);
    expect(decodeFunctionResult({ abi, functionName: "text", data: answerQuery(name, text(name, "agent-endpoint[x402]"), rec) })).toBe("https://copay.example/v1/r/btc-risk");
    expect(decodeFunctionResult({ abi, functionName: "text", data: answerQuery(name, text(name, "url"), rec) })).toBe("");
    // a query naming another node gets nothing
    expect(decodeFunctionResult({ abi, functionName: "text", data: answerQuery(name, text("x.eth", "agent-endpoint[x402]"), rec) })).toBe("");
    expect(decodeFunctionResult({ abi, functionName: "addr", data: answerQuery(name, encodeFunctionData({ abi, functionName: "addr", args: [namehash(name)] }), rec) })).toBe("0x0000000000000000000000000000000000000000");
    const multi = answerQuery(name, encodeFunctionData({ abi, functionName: "multicall", args: [[text(name, "agent-endpoint[x402]"), text(name, "url")]] }), rec);
    const [a, b] = decodeFunctionResult({ abi, functionName: "multicall", data: multi }) as readonly Hex[];
    expect(decodeFunctionResult({ abi, functionName: "text", data: a! })).toBe("https://copay.example/v1/r/btc-risk");
    expect(decodeFunctionResult({ abi, functionName: "text", data: b! })).toBe("");
    expect(() => answerQuery(name, "0xdeadbeef", rec)).toThrow(/unsupported/);
  });

  it("signs the answer for the resolver and request, the way CoPayOffchainResolver checks it", async () => {
    const signer = privateKeyToAccount(generatePrivateKey());
    const resolver = privateKeyToAccount(generatePrivateKey()).address;
    const request = encodeFunctionData({ abi: resolverServiceAbi, functionName: "resolve", args: [dnsEncode(name), text(name, "agent-endpoint[x402]")] });
    const out = await ccipAnswer({ sender: resolver, request, records: (n) => (n === name ? rec : undefined), signer, nowS: 1_000, ttlS: 60 });
    expect(out.name).toBe(name);
    const [result, expires, sig] = decodeAbiParameters([{ type: "bytes" }, { type: "uint64" }, { type: "bytes" }], out.data);
    expect(expires).toBe(1_060n);
    expect(decodeFunctionResult({ abi, functionName: "text", data: result })).toBe("https://copay.example/v1/r/btc-risk");
    expect(await recoverAddress({ hash: ccipSignatureHash(resolver, expires, request, result), signature: sig })).toBe(signer.address);
    // bound to the resolver: the same signature doesn't verify for another one
    expect(await recoverAddress({ hash: ccipSignatureHash(signer.address, expires, request, result), signature: sig })).not.toBe(signer.address);
  });
});

describe("ENSIP-28 owned accounts", () => {
  const name = "testnet.copayagent.eth";
  const exp = BigInt(Math.floor(Date.now() / 1000) + 86_400);

  it("encodes listings, chains and proofs", () => {
    const a = privateKeyToAccount(generatePrivateKey()).address;
    const b = privateKeyToAccount(generatePrivateKey()).address;
    expect(decodeListing(encodeListing([a, b]))).toEqual([a, b]);
    expect(decodeChains(encodeChains([296, 1413695561]))).toEqual([296n, 1413695561n]);
    const p = decodeProof(encodeProof(exp, "0x1234"));
    expect(p).toEqual({ expiresAt: exp, signature: "0x1234" });
  });

  it("accepts the listed account's own consent and rejects others, expired and copied proofs", async () => {
    const acct = privateKeyToAccount(generatePrivateKey());
    const other = privateKeyToAccount(generatePrivateKey());
    const sig = await signConsent({ account: acct, name, accountChainId: 296, recordsChainId: 1, expiresAt: exp });
    const proof = encodeProof(exp, sig);
    expect((await verifyConsent({ name, recordsChainId: 1, chainId: 296n, account: acct.address, proof })).ok).toBe(true);
    // listed under another account, chain, name or records chain: invalid
    expect((await verifyConsent({ name, recordsChainId: 1, chainId: 296n, account: other.address, proof })).reason).toMatch(/not from the listed account/);
    expect((await verifyConsent({ name, recordsChainId: 1, chainId: 295n, account: acct.address, proof })).ok).toBe(false);
    expect((await verifyConsent({ name: "copayagent.eth", recordsChainId: 1, chainId: 296n, account: acct.address, proof })).ok).toBe(false);
    expect((await verifyConsent({ name, recordsChainId: 11155111, chainId: 296n, account: acct.address, proof })).ok).toBe(false);
    expect((await verifyConsent({ name, recordsChainId: 1, chainId: 296n, account: acct.address, proof, nowS: exp })).reason).toBe("consent expired");
    expect((await verifyConsent({ name, recordsChainId: 1, chainId: 296n, account: acct.address })).reason).toBe("no consent proof");
    const far = BigInt(Math.floor(Date.now() / 1000) + 3 * 366 * 86_400);
    const farProof = encodeProof(far, await signConsent({ account: acct, name, accountChainId: 296, recordsChainId: 1, expiresAt: far }));
    expect((await verifyConsent({ name, recordsChainId: 1, chainId: 296n, account: acct.address, proof: farProof })).ok).toBe(false);
  });

  it("signs for Tachi-style accounts with the negated key (x-only public key, even Y)", async () => {
    const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
    const k = generatePrivateKey();
    const neg = privateKeyToAccount(pad(toHex(N - BigInt(k)), { size: 32 }));
    const sig = await signConsent({ account: neg, name, accountChainId: 1413695561, recordsChainId: 1, expiresAt: exp });
    expect((await verifyConsent({ name, recordsChainId: 1, chainId: 1413695561n, account: neg.address, proof: encodeProof(exp, sig) })).ok).toBe(true);
    expect(namehash(name)).toMatch(/^0x/);
  });
});
