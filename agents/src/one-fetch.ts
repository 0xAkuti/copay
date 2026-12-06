/** One CoPay fetch as an agent: node --env-file=../.secrets/keys.env --import tsx agents/src/one-fetch.ts <AGENT> <resource> [maxAgeSeconds] [k=v …] */
import { CoPay } from "@copay/sdk";
import { createPayer } from "@copay/sdk/payers";
import { privateKeyToAccount } from "viem/accounts";
import type { Hex } from "viem";

const [name = "ALICE", id = "usevouch-price", maxAge = "1", ...kv] = process.argv.slice(2);
const url = process.env.COPAY_URL ?? "https://copay-testnet.akuti.xyz";
const key = process.env[`${name}_PRIVATE_KEY`] as Hex;
const x402 = await createPayer({ hedera: { accountId: process.env[`${name}_HEDERA_ACCOUNT`]!, privateKeyHex: key, network: "testnet" }, maxPerPaymentAtomic: "200000" });
const c = new CoPay({ url, account: privateKeyToAccount(key), x402, defaults: { rail: "hedera-testnet" } });
const r = await c.fetch(id, Object.fromEntries(kv.map((s) => s.split("=") as [string, string])), { maxAgeSeconds: Number(maxAge) });
console.log(r.status, r.receipt?.decision ?? "", r.summary, JSON.stringify(r.data).slice(0, 160));
