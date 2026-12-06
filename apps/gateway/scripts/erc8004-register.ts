/**
 * Register CoPay as an ERC-8004 agent on Hedera and derive its HCS-14 UAID.
 *
 *   node --env-file=../.secrets/keys.env --import tsx apps/gateway/scripts/erc8004-register.ts [--dry-run]
 *
 * - Owner: DEPLOYER (human-held, like the ENS name). If it has no HBAR, CoPay's account sends it a few
 *   via a native transfer (no EVM nonce involved, so the live gateway is unaffected).
 * - agentURI: <PUBLIC_URL>/.well-known/agent-registration.json, served by the gateway.
 * - agentWallet: CoPay's operating key, proven by its EIP-712 signature (off-chain; DEPLOYER submits).
 * - Metadata `uaid`: the HCS-14 UAID (uaid:aid:…;registry=erc-8004;nativeId=<chainId>:<agentId>).
 * Writes deployments/erc8004-hedera-<net>.json. Re-running skips what is already done.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { AccountId, Client, Hbar, PrivateKey, TransferTransaction } from "@hiero-ledger/sdk";
import { createPublicClient, createWalletClient, decodeEventLog, defineChain, http, parseAbi, toHex, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { copayUaid, type Erc8004Deployment } from "../src/identity.ts";

const NETS = {
  testnet: {
    chainId: 296,
    rpc: "https://testnet.hashio.io/api",
    identity: "0x8004A818BFB912233c491871b3d84c89A494BD9e" as Address,
    reputation: "0x8004B663056A597Dffe9eCcC1965A193B7388713" as Address,
    explorer: "https://hashscan.io/testnet",
  },
} as const;

const abi = parseAbi([
  "function register(string agentURI) returns (uint256)",
  "function setAgentURI(uint256 agentId, string newURI)",
  "function setAgentWallet(uint256 agentId, address newWallet, uint256 deadline, bytes signature)",
  "function setMetadata(uint256 agentId, string metadataKey, bytes metadataValue)",
  "function getMetadata(uint256 agentId, string metadataKey) view returns (bytes)",
  "function getAgentWallet(uint256 agentId) view returns (address)",
  "function ownerOf(uint256 agentId) view returns (address)",
  "function tokenURI(uint256 agentId) view returns (string)",
  "event Registered(uint256 indexed agentId, string agentURI, address indexed owner)",
]);

const dry = process.argv.includes("--dry-run");
const netName = (process.env.HEDERA_NETWORK ?? "testnet") as keyof typeof NETS;
const N = NETS[netName];
if (!N) throw new Error(`ERC-8004 registries are not deployed on Hedera ${netName}`);
const need = (k: string) => process.env[k] ?? (() => { throw new Error(`missing env ${k}`); })();
const owner = privateKeyToAccount(need("DEPLOYER_PRIVATE_KEY") as Hex);
const agent = privateKeyToAccount(need("COPAY_PRIVATE_KEY") as Hex);
const copayAccount = need("COPAY_HEDERA_ACCOUNT");
const publicUrl = (process.env.PUBLIC_URL ?? "https://copay-testnet.akuti.xyz").replace(/\/$/, "");
const agentURI = `${publicUrl}/.well-known/agent-registration.json`;
const out = join(dirname(fileURLToPath(import.meta.url)), "../../../deployments", `erc8004-hedera-${netName}.json`);

const chain = defineChain({ id: N.chainId, name: `hedera-${netName}`, nativeCurrency: { name: "HBAR", symbol: "HBAR", decimals: 18 }, rpcUrls: { default: { http: [N.rpc] } } });
const pub = createPublicClient({ chain, transport: http(N.rpc) });
const wallet = createWalletClient({ account: owner, chain, transport: http(N.rpc) });
const prev: Partial<Erc8004Deployment> = existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : {};
const txs: Record<string, string> = { ...(prev.txs ?? {}) };
const link = (h: string) => `${N.explorer}/transaction/${h}`;

async function send(name: string, functionName: "register" | "setAgentURI" | "setAgentWallet" | "setMetadata", args: readonly unknown[]) {
  const { request } = await pub.simulateContract({ account: owner, address: N.identity, abi, functionName, args: args as never });
  if (dry) {
    console.log(`[dry-run] ${name}: simulated OK`);
    return undefined;
  }
  const hash = await wallet.writeContract(request);
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`${name} reverted: ${link(hash)}`);
  txs[name] = hash;
  console.log(`${name}: ${link(hash)}`);
  return r;
}

console.log(`owner ${owner.address} · agentWallet ${agent.address} · registry ${N.identity} (chain ${N.chainId})\nagentURI ${agentURI}`);

// 1. Gas for the owner: a native HBAR transfer from CoPay's account to the owner's EVM alias.
const bal = await pub.getBalance({ address: owner.address });
if (bal < 2n * 10n ** 18n) {
  console.log(`owner has ${Number(bal) / 1e18} HBAR; sending 5 HBAR from ${copayAccount}`);
  if (!dry) {
    const client = (netName === "testnet" ? Client.forTestnet() : Client.forMainnet()).setOperator(AccountId.fromString(copayAccount), PrivateKey.fromStringECDSA(need("COPAY_PRIVATE_KEY").replace(/^0x/, "")));
    const res = await new TransferTransaction()
      .addHbarTransfer(copayAccount, new Hbar(-5))
      .addHbarTransfer(AccountId.fromEvmAddress(0, 0, owner.address), new Hbar(5))
      .execute(client);
    const rc = await res.getReceipt(client);
    txs.fundOwner = res.transactionId.toString();
    console.log(`fund owner: ${rc.status.toString()} ${N.explorer}/transaction/${res.transactionId.toString()}`);
    client.close();
    for (let i = 0; i < 30 && (await pub.getBalance({ address: owner.address })) < 2n * 10n ** 18n; i++) await new Promise((r) => setTimeout(r, 2000));
  }
}

// 2. Register (once).
let agentId = prev.agentId ? BigInt(prev.agentId) : undefined;
if (agentId === undefined) {
  const r = await send("register", "register", [agentURI]);
  if (!r) process.exit(0);
  for (const l of r.logs) {
    try {
      const ev = decodeEventLog({ abi, data: l.data, topics: l.topics });
      if (ev.eventName === "Registered") agentId = ev.args.agentId;
    } catch {
      /* other events */
    }
  }
  if (agentId === undefined) throw new Error("no Registered event");
  console.log(`agentId ${agentId}`);
  // Persist at once: a re-run after a later failure must not register a second agent.
  writeFileSync(out, `${JSON.stringify({ ...prev, agentId: agentId.toString(), txs }, null, 2)}\n`);
} else if ((await pub.readContract({ address: N.identity, abi, functionName: "tokenURI", args: [agentId] })) !== agentURI) {
  await send("setAgentURI", "setAgentURI", [agentId, agentURI]);
}

// Hashio reads from the mirror node, which trails consensus by a few seconds: wait until the entry is visible.
for (let i = 0; ; i++) {
  try {
    await pub.readContract({ address: N.identity, abi, functionName: "ownerOf", args: [agentId] });
    break;
  } catch (e) {
    if (i >= 30) throw e;
    await new Promise((r) => setTimeout(r, 2000));
  }
}

// 3. agentWallet = CoPay's key, proven by its EIP-712 signature.
if ((await pub.readContract({ address: N.identity, abi, functionName: "getAgentWallet", args: [agentId] })).toLowerCase() !== agent.address.toLowerCase()) {
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 180);
  const signature = await agent.signTypedData({
    domain: { name: "ERC8004IdentityRegistry", version: "1", chainId: N.chainId, verifyingContract: N.identity },
    types: { AgentWalletSet: [{ name: "agentId", type: "uint256" }, { name: "newWallet", type: "address" }, { name: "owner", type: "address" }, { name: "deadline", type: "uint256" }] },
    primaryType: "AgentWalletSet",
    message: { agentId, newWallet: agent.address, owner: owner.address, deadline },
  });
  await send("setAgentWallet", "setAgentWallet", [agentId, agent.address, deadline, signature]);
}

// 4. HCS-14 UAID as on-chain metadata.
const uaid = copayUaid(N.chainId, agentId);
const onchain = await pub.readContract({ address: N.identity, abi, functionName: "getMetadata", args: [agentId, "uaid"] });
if (onchain !== toHex(uaid)) await send("setMetadata:uaid", "setMetadata", [agentId, "uaid", toHex(uaid)]);

if (dry) process.exit(0);
const dep: Erc8004Deployment = {
  chainId: N.chainId,
  agentRegistry: `eip155:${N.chainId}:${N.identity}`,
  identityRegistry: N.identity,
  reputationRegistry: N.reputation,
  agentId: agentId.toString(),
  owner: await pub.readContract({ address: N.identity, abi, functionName: "ownerOf", args: [agentId] }),
  agentWallet: await pub.readContract({ address: N.identity, abi, functionName: "getAgentWallet", args: [agentId] }),
  agentURI,
  uaid,
  txs,
};
writeFileSync(out, `${JSON.stringify(dep, null, 2)}\n`);
console.log(`wrote ${out}\nUAID ${uaid}`);
