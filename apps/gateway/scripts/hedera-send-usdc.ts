/**
 * Move test USDC between our Hedera accounts (e.g. spread one faucet drip across agents).
 *
 *   node --env-file=../.secrets/keys.env --import tsx apps/gateway/scripts/hedera-send-usdc.ts ALICE 5 COPAY BOB CAROL
 */
import { AccountId, Client, PrivateKey, TransferTransaction } from "@hiero-ledger/sdk";
import { HEDERA } from "../src/hedera.ts";

const [from, amountStr, ...to] = process.argv.slice(2);
const net = (process.env.HEDERA_NETWORK ?? "testnet") as "testnet" | "mainnet";
if (!from || !amountStr || !to.length) throw new Error("usage: <FROM> <usdc each> <TO...>");
const acct = (n: string) => process.env[`${n}_HEDERA_ACCOUNT`] ?? (() => { throw new Error(`no ${n}_HEDERA_ACCOUNT`); })();
const each = BigInt(Math.round(Number(amountStr) * 1e6));
const pk = PrivateKey.fromStringECDSA(process.env[`${from}_PRIVATE_KEY`]!.replace(/^0x/, ""));
const client = (net === "mainnet" ? Client.forMainnet() : Client.forTestnet()).setOperator(AccountId.fromString(acct(from)), pk);
const tx = new TransferTransaction().addTokenTransfer(HEDERA[net].usdc, acct(from), -each * BigInt(to.length));
for (const n of to) tx.addTokenTransfer(HEDERA[net].usdc, acct(n), each);
const res = await tx.execute(client);
const r = await res.getReceipt(client);
console.log(`${r.status.toString()}: ${amountStr} USDC ${from} → ${to.join(", ")}  ${HEDERA[net].explorer}/transaction/${res.transactionId.toString()}`);
client.close();
