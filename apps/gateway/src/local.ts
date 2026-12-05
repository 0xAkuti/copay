/**
 * Self-contained local CoPay: anvil (Tachi chain id) + TestUSD + CoPaySettlement + gateway on
 * :8402, reselling free public market APIs at notional prices. Agents in keys.env are funded and
 * pre-approved, so the demo fleet and dashboard run with no faucets.
 *
 *   node --env-file=../.secrets/keys.env --import tsx apps/gateway/src/local.ts
 */
import { spawn } from "node:child_process";
import { serve } from "@hono/node-server";
import { encodeFunctionData, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { CoPayEngine } from "@copay/core";
import { SettlementClient, TACHI_CHAIN_ID, TestUSDAbi, ViemTransport, deploySettlement, deployTestUSD, encodePermit, signPermit } from "@copay/rails";
import { createGateway } from "./app.ts";
import { EvmExactRail, Rails } from "./payments.ts";
import { PUBLIC_FEEDS } from "./feeds.ts";
import { Catalog, Upstream } from "./upstream.ts";

const port = Number(process.env.PORT ?? 8402);
const anvilPort = Number(process.env.ANVIL_PORT ?? 8545);
const rpc = `http://127.0.0.1:${anvilPort}`;
const ANVIL_KEY0 = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" as Hex;
const log = (msg: string, extra?: Record<string, unknown>) => console.log(JSON.stringify({ t: new Date().toISOString(), msg, ...extra }));


async function waitForRpc() {
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' });
      if (r.ok) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("anvil did not start");
}

const anvil = spawn("anvil", ["--port", String(anvilPort), "--chain-id", String(TACHI_CHAIN_ID), "--hardfork", "cancun", "--silent"], { stdio: "ignore" });
process.on("exit", () => anvil.kill());
process.on("SIGINT", () => process.exit(0));
await waitForRpc();

const relayer = new ViemTransport({ name: "tachi-local", rpcUrl: rpc, chainId: TACHI_CHAIN_ID, privateKey: ANVIL_KEY0 });
const token = (await deployTestUSD(relayer, relayer.address)).address;
const settlement = (await deploySettlement(relayer, { token, treasury: relayer.address, relayer: relayer.address, owner: relayer.address })).address;
const rail = { id: "tachi", chainId: TACHI_CHAIN_ID, settlement, token, tokenSymbol: "tUSD", decimals: 6 };

const funded: string[] = [];
for (const name of ["ALICE", "BOB", "CAROL", "DEPLOYER"]) {
  const k = process.env[`${name}_PRIVATE_KEY`] as Hex | undefined;
  if (!k) continue;
  const a = privateKeyToAccount(k);
  await relayer.send({ to: token, data: encodeFunctionData({ abi: TestUSDAbi, functionName: "faucet", args: [a.address, 100_000_000n] }) });
  const p = await signPermit(a, { address: token, chainId: TACHI_CHAIN_ID, name: "CoPay Test USD", nonce: 0n }, settlement, 2n ** 255n, BigInt(Math.floor(Date.now() / 1000) + 86_400));
  await relayer.send({ to: token, data: encodePermit(a.address, settlement, p) });
  funded.push(`${name.toLowerCase()} ${a.address}`);
}

const engine = new CoPayEngine();
const gw = createGateway({
  engine,
  rails: new Rails([new EvmExactRail({ id: "tachi", chainId: TACHI_CHAIN_ID, token, tokenName: "CoPay Test USD", tokenSymbol: "tUSD", transport: relayer })]),
  catalog: new Catalog(PUBLIC_FEEDS),
  upstream: new Upstream(fetch, fetch),
  settlements: new Map([["tachi", new SettlementClient(rail, relayer)]]),
  onboarding: new Map([["tachi", { tokenName: "CoPay Test USD", faucet: true }]]),
  publicUrl: process.env.PUBLIC_URL ?? `http://localhost:${port}`,
  name: "CoPay (local)",
  log,
});
let running = false;
setInterval(() => {
  if (running) return;
  running = true;
  gw.runPools()
    .catch((e) => log("pools_failed", { error: (e as Error).message }))
    .finally(() => (running = false));
}, 1_000);
setInterval(() => gw.prune(), 60_000).unref();

serve({ fetch: gw.app.fetch, port }, () => log("listening", { url: `http://localhost:${port}`, rpc, chainId: TACHI_CHAIN_ID, token, settlement, funded }));
