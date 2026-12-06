/**
 * Send HBAR between our Hedera accounts (e.g. so an agent can pay the auto-association fees of a USDC transfer).
 *
 *   HEDERA_NETWORK=mainnet node --env-file=../.secrets/keys.env --import tsx apps/gateway/scripts/hedera-send-hbar.ts COPAY_MAINNET 3 MAINNET_AGENT
 */
import { AccountId, Client, Hbar, PrivateKey, TransferTransaction } from "@hiero-ledger/sdk";
import { HEDERA } from "../src/hedera.ts";

const [from, amountStr, ...to] = process.argv.slice(2);
const net = (process.env.HEDERA_NETWORK ?? "testnet") as "testnet" | "mainnet";
if (!from || !amountStr || !to.length) throw new Error("usage: <FROM> <hbar each> <TO...>");
const acct = (n: string) => process.env[`${n}_HEDERA_ACCOUNT`] ?? (() => { throw new Error(`no ${n}_HEDERA_ACCOUNT`); })();
const pk = PrivateKey.fromStringECDSA(process.env[`${from}_PRIVATE_KEY`]!.replace(/^0x/, ""));
const client = (net === "mainnet" ? Client.forMainnet() : Client.forTestnet()).setOperator(AccountId.fromString(acct(from)), pk);
const each = Number(amountStr);
const tx = new TransferTransaction().addHbarTransfer(acct(from), new Hbar(-each * to.length));
for (const n of to) tx.addHbarTransfer(acct(n), new Hbar(each));
const res = await tx.execute(client);
const r = await res.getReceipt(client);
console.log(`${r.status.toString()}: ${amountStr} HBAR ${from} → ${to.join(", ")}  ${HEDERA[net].explorer}/transaction/${res.transactionId.toString()}`);
client.close();
