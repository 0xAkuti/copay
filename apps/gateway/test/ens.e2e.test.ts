/**
 * End to end on real ENSv2 contracts (a Sepolia fork): the setup script builds CoPay's namespace for
 * a local gateway, the gateway's ENS agent checks itself, answers its listing names off chain
 * (CCIP-Read through the real Universal Resolver) and pins a provider; an agent connects by name only
 * and pays, and stops paying the moment the name's payee and the gateway's disagree.
 *
 *   ENS_E2E=1 npx vitest run apps/gateway/test/ens.e2e.test.ts      (needs a Sepolia RPC; SEPOLIA_RPC_URL)
 */
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { serve } from "@hono/node-server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPublicClient, createWalletClient, encodeFunctionData, http, labelhash, type Hex, type PublicClient } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { usd } from "@copay/core";
import { TACHI_CHAIN_ID } from "@copay/rails";
import { EnsReader, ccipAnswer, coinTypeFor, dnsEncode, permissionedResolverAbi, registryAbi, type GatewayDescriptor } from "@copay/ens";
import { CoPay } from "@copay/sdk";
import { createPayer } from "@copay/sdk/payers";
import { EnsAgent, type EnsInstance } from "../src/ens.ts";
import { Catalog, type Resource } from "../src/upstream.ts";
import { BASE, riskResource, startHarness, type Harness } from "./harness.ts";

const run = promisify(execFile);
const root = join(import.meta.dirname, "../../..");

describe.skipIf(!process.env.ENS_E2E)("ENS end to end (Sepolia fork)", () => {
  let h: Harness;
  let anvil: ChildProcess;
  let server: ReturnType<typeof serve>;
  let pub: PublicClient;
  let rpc: string;
  let dep: { name: string; instances: Record<string, EnsInstance & { resolver: Hex }> };
  let instName: string;
  let agent: EnsAgent | undefined;
  /** When set, the CCIP endpoint signs with this key instead of the operator's (a forged answer). */
  let forger: ReturnType<typeof privateKeyToAccount> | undefined;
  const catalog = new Catalog([riskResource]);
  const deployerKey = generatePrivateKey();
  // A fresh operator: anvil key 0 carries an EIP-7702 delegation on Sepolia, so it can't receive names.
  const operatorKey = generatePrivateKey();
  const label = `copaye2e${Date.now().toString(36)}`;

  beforeAll(async () => {
    h = await startHarness(["alice"]);
    const port = 21_000 + Math.floor(Math.random() * 10_000);
    // The gateway, plus the CCIP-Read endpoint the services resolver sends clients to.
    server = serve({
      port,
      fetch: async (req) => {
        if (new URL(req.url).pathname !== "/v1/ens/ccip") return h.gw.app.fetch(req);
        const { sender, data } = (await req.json()) as { sender: Hex; data: Hex };
        if (!agent) return Response.json({ message: "not ready" }, { status: 503 });
        if (forger) return Response.json({ data: (await ccipAnswer({ sender, request: data, records: (n) => agent!.listingRecords(n), signer: forger })).data });
        return Response.json({ data: await agent!.ccip(sender, data) });
      },
    });
    const fork = 31_000 + Math.floor(Math.random() * 10_000);
    rpc = `http://127.0.0.1:${fork}`;
    anvil = spawn("anvil", ["--fork-url", process.env.SEPOLIA_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com", "--port", String(fork), "--silent"], { stdio: "ignore" });
    for (let i = 0; i < 150; i++) {
      if (await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' }).then((r) => r.ok, () => false)) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    pub = createPublicClient({ chain: sepolia, transport: http(rpc) }) as PublicClient;

    const out = join(mkdtempSync(join(tmpdir(), "copay-ens-")), "ens.json");
    const { stdout } = await run(
      process.execPath,
      ["--import", "tsx", "packages/ens/scripts/setup.ts", "--chain", "sepolia", "--rpc", rpc, "--anvil", "--label", label, "--days", "30", "--instance", `testnet=http://127.0.0.1:${port}`, "--operator-key-env", "E2E_OPERATOR_KEY", "--extra-account-chains", "1", "--out", out, "--skip-probe"],
      { cwd: root, env: { ...process.env, DEPLOYER_PRIVATE_KEY: deployerKey, E2E_OPERATOR_KEY: operatorKey }, timeout: 280_000 },
    );
    console.log(stdout);
    dep = JSON.parse(readFileSync(out, "utf8"));
    instName = `testnet.${label}.eth`;
    agent = new EnsAgent({
      chain: "sepolia",
      pub,
      name: instName,
      instance: dep.instances[instName],
      operator: createWalletClient({ chain: sepolia, transport: http(rpc), account: privateKeyToAccount(operatorKey) }),
      catalog,
      publicUrl: BASE,
      descriptor: async () => (await h.appFetch(`${BASE}/`)).json() as Promise<GatewayDescriptor>,
      gasBudgetWei: 10n ** 18n,
    });
  }, 300_000);

  afterAll(() => {
    server?.close();
    anvil?.kill();
    h?.stop();
  });

  it("the instance name publishes exactly what the gateway does", async () => {
    const c = await agent!.selfCheck(true);
    expect(c.checks.filter((x) => !x.ok)).toEqual([]);
    expect(c.checks.map((x) => x.check)).toEqual(expect.arrayContaining(["agent-endpoint[x402] is this gateway", "payee on eip155:1413695561", "pool spender on eip155:1413695561", "listing names resolve (CCIP-Read)"]));
  });

  it("an agent connects by name only, picks the rail from ENSIP-31 and pays the verified payee", async () => {
    const alice = h.A.alice!;
    const x402 = await createPayer({ evm: { account: alice, tokens: [{ chainId: TACHI_CHAIN_ID, token: h.rail.token }] } });
    const copay = await CoPay.fromEns(instName, { ensClient: pub, account: alice, x402, fetch: h.appFetch });
    expect(copay.url).toBe(BASE);
    expect(copay.ens?.preferences.map((p) => p.chainId)).toEqual([BigInt(TACHI_CHAIN_ID)]);
    const r = await copay.fetch<{ risk: number }>("btc-risk", { asset: "BTC" });
    expect(r.ok).toBe(true);
    expect(r.summary).toMatch(new RegExp(`payee verified by ${instName.replace(/\./g, "\\.")}`));
  });

  it("refuses to pay once the gateway's payTo and the name disagree (nothing signed, nothing bought)", async () => {
    // The human owner repoints the name's Tachi payee; the gateway still asks to be paid to the old one.
    const owner = createWalletClient({ chain: sepolia, transport: http(rpc), account: privateKeyToAccount(deployerKey) });
    const other = privateKeyToAccount(generatePrivateKey()).address;
    const tx = await owner.writeContract({ address: dep.instances[instName]!.resolver, abi: permissionedResolverAbi, functionName: "setAddress", args: [dnsEncode(instName), coinTypeFor(`eip155:${TACHI_CHAIN_ID}`), other] });
    await pub.waitForTransactionReceipt({ hash: tx });
    const alice = h.A.alice!;
    const x402 = await createPayer({ evm: { account: alice, tokens: [{ chainId: TACHI_CHAIN_ID, token: h.rail.token }] } });
    const copay = await CoPay.fromEns(instName, { ensClient: pub, account: alice, x402, fetch: h.appFetch });
    const calls = h.up.calls;
    const before = await h.bal(alice);
    const r = await copay.fetch("btc-risk", { asset: "ETH" }, { maxAgeSeconds: 0 });
    expect(r.ok).toBe(false);
    expect(r.summary).toMatch(/refused to pay: .* is not .*'s address/);
    expect(h.up.calls).toBe(calls);
    expect(await h.bal(alice)).toBe(before);
    // and the gateway's own self-check flags it
    expect((await agent!.selfCheck(true)).checks.find((c) => c.check === "payee on eip155:1413695561")?.ok).toBe(false);
  });

  it("the gateway's own key can't change the instance's endpoint or payees", async () => {
    const denied = await pub
      .call({ account: privateKeyToAccount(operatorKey).address, to: dep.instances[instName]!.resolver, data: encodeFunctionData({ abi: permissionedResolverAbi, functionName: "setText", args: [dnsEncode(instName), "agent-endpoint[x402]", "https://evil.example"] }) })
      .then(() => false, () => true);
    expect(denied).toBe(true);
  });

  it("resolves every listing as <id>.services.<name> off chain (CCIP-Read), following the catalog", async () => {
    const reader = new EnsReader(pub, { ttlMs: 0 });
    const svc = `btc-risk.services.${instName}`;
    expect((await reader.resolver(svc))?.toLowerCase()).toBe(dep.instances[instName]!.services!.resolver.toLowerCase());
    expect(await reader.text(svc, "agent-endpoint[x402]")).toBe(`${BASE}/v1/r/btc-risk`);
    expect(await reader.text(svc, "copay.gateway")).toBe(instName);
    expect(await reader.text(`services.${instName}`, "description")).toMatch(/following the live catalog/);
    expect(await reader.text(`nope.services.${instName}`, "agent-endpoint[x402]")).toBeUndefined();
    // Signed by anyone but the operator: the resolver rejects the answer on chain.
    forger = privateKeyToAccount(generatePrivateKey());
    expect(await reader.text(svc, "agent-endpoint[x402]")).toBeUndefined();
    forger = undefined;
    // A listing that leaves the catalog stops resolving at once, without a transaction.
    catalog.suspend("btc-risk");
    expect(await reader.text(svc, "agent-endpoint[x402]")).toBeUndefined();
    expect((await agent!.status()).services?.names).toEqual([]);
  });

  it("pins a provider's payee under providers.<name>, owned by the provider", async () => {
    const payTo = privateKeyToAccount(generatePrivateKey()).address;
    const r: Resource = { ...riskResource, id: "signals-funding", kind: "x402", url: "https://signals.example.com/v1/funding", cost: usd("0.01"), upstreamNetwork: "eip155:84532", upstreamAsset: "0x036CbD53842c5426634e7929541eC2318f3dCF7e" };
    const name = await agent!.nameProvider(r, payTo);
    expect(name).toBe(`signals-funding.providers.${instName}`);
    expect(await agent!.payeeFor({ ...r, ens: name })).toBe(payTo);
    const owner = await pub.readContract({ address: dep.instances[instName]!.fleet.providers, abi: registryAbi, functionName: "getOwner", args: [BigInt(labelhash("signals-funding"))] });
    expect(owner).toBe(payTo);
    const v = await agent!.verifyProvider(name!, r.url, r.upstreamNetwork!, payTo);
    expect(v.ok).toBe(true);
    expect((await agent!.verifyProvider(name!, r.url, r.upstreamNetwork!, "0x000000000000000000000000000000000000dEaD")).ok).toBe(false);
  });

  it("verifies any agent name", async () => {
    const report = await agent!.verify(instName);
    const byCheck = Object.fromEntries(report.checks.map((c) => [c.check, c.ok]));
    expect(byCheck["ENSIP-26 endpoint"]).toBe(true);
    expect(byCheck["ENSIP-31 payment-preference"]).toBe(true);
    expect(byCheck["ENSIP-28 signed consent"]).toBe(true);
    expect(report.accounts).toEqual([expect.objectContaining({ account: privateKeyToAccount(operatorKey).address, ok: true })]);
  });
});
