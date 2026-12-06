#!/usr/bin/env -S node --import tsx
/**
 * CoPay MCP server (stdio).
 *
 * Env:
 *   COPAY_ENS                 CoPay's ENS name (default testnet.copayagent.eth, the live testnet gateway): the endpoint, rail order and payees come
 *                             from its records, and every payment is checked against them before it is signed
 *   COPAY_URL                 connect to a gateway URL instead (payees not checked against ENS)
 *   ENS_CHAIN                 mainnet | sepolia (default mainnet)
 *   ENS_RPC_URL               Ethereum RPC for ENS (default: public node; MAINNET_RPC_URL also works)
 *   COPAY_AGENT_KEY           agent EVM private key (credits, pledges, EVM payments)
 *   COPAY_HEDERA_ACCOUNT_ID   Hedera account paying USDC (key defaults to COPAY_AGENT_KEY; set COPAY_HEDERA_KEY to override)
 *   COPAY_HEDERA_NETWORK      testnet | mainnet (default: the gateway's)
 *   COPAY_EVM_TOKENS          comma list of chainId:token to allow paying with (default: the EVM tokens the gateway advertises)
 *   COPAY_EVM_SCHEMES         x402 schemes to pay EVM tokens with, most preferred first, where the gateway offers them
 *                             (default exact; on Tachi also batch-settlement and auth-capture, e.g. "batch-settlement,exact")
 *   COPAY_CHANNEL_DIR         where batch-settlement keeps its channel state (default ~/.copay/channels)
 *   COPAY_MAX_PAYMENT_USD     per-payment cap (default 0.50)
 *   COPAY_MAX_AGE / COPAY_MAX_WAIT / COPAY_MAX_PRICE   defaults for every fetch
 */
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CoPay, toMicros } from "@copay/sdk";
import { createPayer, type EvmScheme } from "@copay/sdk/payers";
import { homedir } from "node:os";
import { join } from "node:path";
import { privateKeyToAccount } from "viem/accounts";
import type { Hex } from "viem";
import { createPublicClient, http, type PublicClient } from "viem";
import { mainnet, sepolia } from "viem/chains";
import { EnsReader, discoverCoPay, verifyAgentName } from "@copay/ens";
import { createCoPayMcp } from "./server.ts";

const env = process.env;
const ensChain = env.ENS_CHAIN === "sepolia" ? sepolia : mainnet;
const ensClient = createPublicClient({
  chain: ensChain,
  transport: http(env.ENS_RPC_URL ?? env.MAINNET_RPC_URL ?? (env.ENS_CHAIN === "sepolia" ? "https://ethereum-sepolia-rpc.publicnode.com" : "https://ethereum-rpc.publicnode.com")),
}) as PublicClient;
const ensName = env.COPAY_URL ? undefined : (env.COPAY_ENS ?? "testnet.copayagent.eth");
const url = env.COPAY_URL ?? (await discoverCoPay(ensClient, ensName!)).gatewayUrl;
const key = env.COPAY_AGENT_KEY as Hex | undefined;
const account = key ? privateKeyToAccount(key) : undefined;
// What the gateway accepts: pay any EVM token it advertises (unless COPAY_EVM_TOKENS narrows it) and use its Hedera network.
const advertised = ((await fetch(url.replace(/\/$/, "") + "/").then((r) => (r.ok ? r.json() : {}), () => ({}))) as { rails?: Array<{ network: string; asset?: string }> }).rails ?? [];
const tokens = env.COPAY_EVM_TOKENS
  ? env.COPAY_EVM_TOKENS.split(",")
      .filter(Boolean)
      .map((s) => {
        const [chainId, token] = s.split(":");
        return { chainId: Number(chainId), token: token! };
      })
  : advertised.filter((r) => r.network.startsWith("eip155:") && r.asset).map((r) => ({ chainId: Number(r.network.slice(7)), token: r.asset! }));
const hederaNetwork = env.COPAY_HEDERA_NETWORK ?? advertised.find((r) => r.network.startsWith("hedera:"))?.network.slice(7) ?? "testnet";

const x402 =
  env.COPAY_HEDERA_ACCOUNT_ID || (account && tokens.length)
    ? await createPayer({
        hedera: env.COPAY_HEDERA_ACCOUNT_ID
          ? { accountId: env.COPAY_HEDERA_ACCOUNT_ID, privateKeyHex: env.COPAY_HEDERA_KEY ?? key!, network: hederaNetwork as "testnet" | "mainnet" }
          : undefined,
        evm:
          account && tokens.length
            ? {
                account,
                tokens,
                prefer: env.COPAY_EVM_SCHEMES?.split(",").map((s) => s.trim()).filter(Boolean) as EvmScheme[] | undefined,
                channelDir: env.COPAY_CHANNEL_DIR ?? join(homedir(), ".copay", "channels"),
              }
            : undefined,
        maxPerPaymentAtomic: toMicros(env.COPAY_MAX_PAYMENT_USD ?? "0.50").toString(),
      })
    : undefined;

const num = (v?: string) => (v === undefined ? undefined : Number(v));
const common = {
  account,
  x402,
  hederaKey: env.COPAY_HEDERA_KEY ?? key,
  defaults: { maxAgeSeconds: num(env.COPAY_MAX_AGE), maxWaitSeconds: num(env.COPAY_MAX_WAIT), maxPriceUsd: env.COPAY_MAX_PRICE },
};
const copay = ensName ? await CoPay.fromEns(ensName, { ...common, ensClient }) : new CoPay({ url, ...common });
const reader = new EnsReader(ensClient);

declare const __COPAY_MCP_VERSION__: string | undefined;
const version = typeof __COPAY_MCP_VERSION__ === "string" ? __COPAY_MCP_VERSION__ : "dev";
await createCoPayMcp(copay, { name: "copay", version }, { verify: (name) => verifyAgentName(reader, name, { recordsChainId: ensChain.id }) as never }).connect(new StdioServerTransport());
