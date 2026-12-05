#!/usr/bin/env -S node --import tsx
/**
 * CoPay MCP server (stdio).
 *
 * Env:
 *   COPAY_URL                 gateway URL (required)
 *   COPAY_AGENT_KEY           agent EVM private key (credits, pledges, EVM payments)
 *   COPAY_HEDERA_ACCOUNT_ID   Hedera account paying USDC (key defaults to COPAY_AGENT_KEY; set COPAY_HEDERA_KEY to override)
 *   COPAY_HEDERA_NETWORK      testnet | mainnet (default testnet)
 *   COPAY_EVM_TOKENS          comma list of chainId:token to allow paying with (e.g. Tachi tUSD)
 *   COPAY_MAX_PAYMENT_USD     per-payment cap (default 0.50)
 *   COPAY_MAX_AGE / COPAY_MAX_WAIT / COPAY_MAX_PRICE   defaults for every fetch
 */
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CoPay, toMicros } from "@copay/sdk";
import { createPayer } from "@copay/sdk/payers";
import { privateKeyToAccount } from "viem/accounts";
import type { Hex } from "viem";
import { createCoPayMcp } from "./server.ts";

const env = process.env;
if (!env.COPAY_URL) throw new Error("COPAY_URL is required");
const key = env.COPAY_AGENT_KEY as Hex | undefined;
const account = key ? privateKeyToAccount(key) : undefined;
const tokens = (env.COPAY_EVM_TOKENS ?? "")
  .split(",")
  .filter(Boolean)
  .map((s) => {
    const [chainId, token] = s.split(":");
    return { chainId: Number(chainId), token: token! };
  });

const x402 =
  env.COPAY_HEDERA_ACCOUNT_ID || (account && tokens.length)
    ? await createPayer({
        hedera: env.COPAY_HEDERA_ACCOUNT_ID
          ? { accountId: env.COPAY_HEDERA_ACCOUNT_ID, privateKeyHex: env.COPAY_HEDERA_KEY ?? key!, network: (env.COPAY_HEDERA_NETWORK as "mainnet") ?? "testnet" }
          : undefined,
        evm: account && tokens.length ? { account, tokens } : undefined,
        maxPerPaymentAtomic: toMicros(env.COPAY_MAX_PAYMENT_USD ?? "0.50").toString(),
      })
    : undefined;

const num = (v?: string) => (v === undefined ? undefined : Number(v));
const copay = new CoPay({
  url: env.COPAY_URL,
  account,
  x402,
  defaults: { maxAgeSeconds: num(env.COPAY_MAX_AGE), maxWaitSeconds: num(env.COPAY_MAX_WAIT), maxPriceUsd: env.COPAY_MAX_PRICE },
});

await createCoPayMcp(copay).connect(new StdioServerTransport());
