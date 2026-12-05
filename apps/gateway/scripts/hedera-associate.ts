/**
 * Associate Hedera USDC with CoPay's and the demo agents' accounts (each account signs and pays
 * its own association fee). Needed by faucets/wallets that refuse to send to unassociated accounts.
 *
 *   node --env-file=../.secrets/keys.env --import tsx apps/gateway/scripts/hedera-associate.ts [testnet|mainnet]
 */
import { AccountId, Client, PrivateKey, TokenAssociateTransaction } from "@hiero-ledger/sdk";
import { HEDERA } from "../src/hedera.ts";

const net = (process.argv[2] ?? "testnet") as "testnet" | "mainnet";
const usdc = HEDERA[net].usdc;
for (const who of ["COPAY", "ALICE", "BOB", "CAROL"]) {
  const account = process.env[`${who}_HEDERA_ACCOUNT`];
  const key = process.env[`${who}_PRIVATE_KEY`];
  if (!account || !key) {
    console.log(`${who}: skipped (no ${who}_HEDERA_ACCOUNT)`);
    continue;
  }
  const pk = PrivateKey.fromStringECDSA(key.replace(/^0x/, ""));
  const client = (net === "mainnet" ? Client.forMainnet() : Client.forTestnet()).setOperator(AccountId.fromString(account), pk);
  try {
    const tx = await new TokenAssociateTransaction().setAccountId(account).setTokenIds([usdc]).freezeWith(client).sign(pk);
    const r = await (await tx.execute(client)).getReceipt(client);
    console.log(`${who} ${account}: associated ${usdc} (${r.status.toString()})`);
  } catch (e) {
    const msg = (e as Error).message;
    console.log(`${who} ${account}: ${/TOKEN_ALREADY_ASSOCIATED/.test(msg) ? "already associated" : msg}`);
  } finally {
    client.close();
  }
}
