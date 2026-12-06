/**
 * Give an agent key a Hedera account with USDC: FROM creates an ECDSA account for the key (its EVM address
 * as alias, unlimited token auto-association, HBAR as initial balance), then sends it USDC.
 * Rerunning skips the steps already done.
 *
 *   HEDERA_NETWORK=mainnet node --env-file=../.secrets/keys.env --import tsx apps/gateway/scripts/hedera-fund-agent.ts COPAY_MAINNET MAINNET_AGENT 1 2
 *                                                                                                          FROM          AGENT      USDC HBAR
 */
import { AccountCreateTransaction, AccountId, Client, Hbar, PrivateKey, Status, StatusError, TransferTransaction, type Transaction, type TransactionReceipt } from "@hiero-ledger/sdk";
import { privateKeyToAccount } from "viem/accounts";
import type { Hex } from "viem";
import { HEDERA } from "../src/hedera.ts";

const [from, agent, usdcStr = "1", hbarStr = "2"] = process.argv.slice(2);
if (!from || !agent) throw new Error("usage: <FROM> <AGENT> [usdc] [hbar]");
const net = (process.env.HEDERA_NETWORK ?? "testnet") as "testnet" | "mainnet";
const H = HEDERA[net];
const env = (k: string) => process.env[k] ?? (() => { throw new Error(`${k} not set`); })();

const agentKey = env(`${agent}_PRIVATE_KEY`) as Hex;
const evm = privateKeyToAccount(agentKey).address;
const fromAccount = env(`${from}_HEDERA_ACCOUNT`);
const client = (net === "mainnet" ? Client.forMainnet() : Client.forTestnet()).setOperator(
  AccountId.fromString(fromAccount),
  PrivateKey.fromStringECDSA(env(`${from}_PRIVATE_KEY`).replace(/^0x/, "")),
);
const mirrorAccount = async () =>
  (await fetch(`${H.mirror}/api/v1/accounts/${evm}`).then((x) => (x.ok ? x.json() : undefined))) as
    | { account?: string; balance?: { tokens?: Array<{ token_id: string; balance: number }> } }
    | undefined;

/** Account creation is throttled on mainnet (BUSY): retry with a fresh transaction (new id) each time. */
async function submit(label: string, build: () => Transaction): Promise<TransactionReceipt> {
  for (let i = 1; ; i++) {
    try {
      const res = await build().execute(client);
      const r = await res.getReceipt(client);
      console.log(`${label}: ${r.status.toString()}  ${H.explorer}/transaction/${res.transactionId.toString()}`);
      return r;
    } catch (e) {
      const busy = e instanceof StatusError && [Status.Busy, Status.TransactionExpired, Status.PlatformTransactionNotCreated].includes(e.status);
      const retryable = busy || /max attempts|BUSY|timeout/i.test((e as Error).message);
      if (!retryable || i >= 24) throw e;
      console.log(`${label}: ${(e as Error).message.split("\n")[0]}; retry ${i} in 15 s`);
      await new Promise((ok) => setTimeout(ok, 15_000));
    }
  }
}

let id = (await mirrorAccount())?.account;
if (id) console.log(`${evm} already has account ${id}`);
else {
  const r = await submit("create account", () =>
    new AccountCreateTransaction()
      .setECDSAKeyWithAlias(PrivateKey.fromStringECDSA(agentKey.replace(/^0x/, "")).publicKey)
      .setInitialBalance(new Hbar(Number(hbarStr)))
      .setMaxAutomaticTokenAssociations(-1),
  );
  id = r.accountId!.toString();
}

const usdc = BigInt(Math.round(Number(usdcStr) * 1e6));
const held = BigInt((await mirrorAccount())?.balance?.tokens?.find((t) => t.token_id === H.usdc)?.balance ?? 0);
if (held >= usdc) console.log(`${id} already holds ${Number(held) / 1e6} USDC`);
else await submit(`send ${usdcStr} USDC`, () => new TransferTransaction().addTokenTransfer(H.usdc, fromAccount, -usdc).addTokenTransfer(H.usdc, id!, usdc));
client.close();
console.log(`${agent} ${evm} = ${id}  ${H.explorer}/account/${id}\nadd to keys.env: ${agent}_HEDERA_ACCOUNT=${id}`);
