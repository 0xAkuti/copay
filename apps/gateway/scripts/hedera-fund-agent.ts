/**
 * Give an agent key a Hedera account with USDC: FROM sends HBAR + USDC to the key's EVM address, which
 * auto-creates a (hollow) account; the agent then pays for one tiny transfer back, which completes the
 * account with its ECDSA key so it can sign x402 USDC payments.
 *
 *   HEDERA_NETWORK=mainnet node --env-file=../.secrets/keys.env --import tsx apps/gateway/scripts/hedera-fund-agent.ts COPAY_MAINNET MAINNET_AGENT 1 2
 *                                                                                                          FROM          AGENT      USDC HBAR
 */
import { AccountId, Client, Hbar, PrivateKey, TransferTransaction } from "@hiero-ledger/sdk";
import { privateKeyToAccount } from "viem/accounts";
import type { Hex } from "viem";
import { HEDERA } from "../src/hedera.ts";

const [from, agent, usdcStr = "1", hbarStr = "2"] = process.argv.slice(2);
if (!from || !agent) throw new Error("usage: <FROM> <AGENT> [usdc] [hbar]");
const net = (process.env.HEDERA_NETWORK ?? "testnet") as "testnet" | "mainnet";
const H = HEDERA[net];
const env = (k: string) => process.env[k] ?? (() => { throw new Error(`${k} not set`); })();
// Account creation is throttled harder than other transfers: nodes answer BUSY, so retry patiently.
const client = (account: string, key: string) =>
  (net === "mainnet" ? Client.forMainnet() : Client.forTestnet())
    .setOperator(AccountId.fromString(account), PrivateKey.fromStringECDSA(key.replace(/^0x/, "")))
    .setMaxAttempts(40)
    .setMaxBackoff(16_000);
const mirrorAccount = async (evm: string) =>
  (await fetch(`${H.mirror}/api/v1/accounts/${evm}`).then((x) => (x.ok ? x.json() : undefined))) as { account?: string } | undefined;

const agentKey = env(`${agent}_PRIVATE_KEY`) as Hex;
const evm = privateKeyToAccount(agentKey).address;
const fromAccount = env(`${from}_HEDERA_ACCOUNT`);
const payer = client(fromAccount, env(`${from}_PRIVATE_KEY`));
const usdc = BigInt(Math.round(Number(usdcStr) * 1e6));

const alias = AccountId.fromEvmAddress(0, 0, evm);
if ((await mirrorAccount(evm))?.account) {
  console.log(`${evm} already has an account: not funding it again`);
} else {
  const res = await new TransferTransaction()
    .addHbarTransfer(fromAccount, new Hbar(-Number(hbarStr)))
    .addHbarTransfer(alias, new Hbar(Number(hbarStr)))
    .addTokenTransfer(H.usdc, fromAccount, -usdc)
    .addTokenTransfer(H.usdc, alias, usdc)
    .execute(payer);
  const r = await res.getReceipt(payer);
  console.log(`${r.status.toString()}: ${hbarStr} HBAR + ${usdcStr} USDC ${from} → ${evm}  ${H.explorer}/transaction/${res.transactionId.toString()}`);
}
payer.close();

// Wait for the mirror node to show the new account, then have the agent pay once to complete it.
let id: string | undefined;
for (let i = 0; i < 30 && !id; i++) {
  id = (await mirrorAccount(evm))?.account;
  if (!id) await new Promise((ok) => setTimeout(ok, 2_000));
}
if (!id) throw new Error(`no account for ${evm} on the mirror node yet; rerun later`);
const own = client(id, agentKey);
const fin = await new TransferTransaction().addHbarTransfer(id, Hbar.fromTinybars(-1)).addHbarTransfer(fromAccount, Hbar.fromTinybars(1)).execute(own);
const fr = await fin.getReceipt(own);
own.close();
console.log(`${fr.status.toString()}: ${agent} account ${id} completed  ${H.explorer}/account/${id}`);
console.log(`add to keys.env: ${agent}_HEDERA_ACCOUNT=${id}`);
