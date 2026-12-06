/**
 * Inspect the two dedicated mainnet demo wallets. --activate completes an account
 * funded via its EVM address and associates native Hedera USDC, at most 2 HBAR each.
 * This does not buy data, transfer funds, or approve a spending allowance.
 *
 * node --env-file=../.secrets/keys.env --import tsx apps/gateway/scripts/mainnet-demo-wallets.ts [--activate]
 */
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { closeSync, constants, fsyncSync, lstatSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { AccountId, AccountUpdateTransaction, Client, Hbar, PrivateKey, TokenAssociateTransaction, TransactionId } from "@hiero-ledger/sdk";

const { values } = parseArgs({ options: { activate: { type: "boolean", default: false }, wallet: { type: "string" } } });
const directory = fileURLToPath(new URL("../../../../.secrets/", import.meta.url));
const keysFile = `${directory}keys.env`;
const names = ["MAINNET_DEMO_ALICE", "MAINNET_DEMO_BOB"] as const;
const token = "0.0.456858";
const mirror = "https://mainnet.mirrornode.hedera.com";
const maxFeeHbar = 2;
type MirrorAccount = {
  account: string;
  evm_address: string;
  deleted: boolean;
  key: { _type: string; key: string } | null;
  balance: { balance: number; tokens: Array<{ token_id: string; balance: number }> };
};

async function inspect(address: string): Promise<MirrorAccount | undefined> {
  const response = await fetch(`${mirror}/api/v1/accounts/${address}`, { redirect: "error", signal: AbortSignal.timeout(20_000) });
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error(`Mirror lookup failed: HTTP ${response.status}`);
  return response.json() as Promise<MirrorAccount>;
}

function rememberAccount(name: string, id: string) {
  const stat = lstatSync(keysFile);
  if (!stat.isFile() || stat.isSymbolicLink() || (stat.mode & 0o077) !== 0) throw new Error("keys.env must be a private regular file (0600)");
  const variable = `${name}_HEDERA_ACCOUNT`;
  const contents = readFileSync(keysFile, "utf8");
  const matches = contents.split(/\r?\n/).filter((line) => line.startsWith(`${variable}=`));
  if (matches.length > 1 || (matches.length === 1 && matches[0] !== `${variable}=${id}`)) throw new Error(`${variable} disagrees with the verified account`);
  if (matches.length) return;
  const fd = openSync(keysFile, constants.O_WRONLY | constants.O_APPEND | constants.O_NOFOLLOW);
  try { writeFileSync(fd, `\n${variable}=${id}\n`); fsyncSync(fd); } finally { closeSync(fd); }
}

async function main() {
  if (values.wallet && !["alice", "bob"].includes(values.wallet)) throw new Error("Use --wallet alice or --wallet bob");
  const dirStat = lstatSync(directory);
  if (!dirStat.isDirectory() || dirStat.isSymbolicLink() || (dirStat.mode & 0o077) !== 0) throw new Error("Secrets directory must be private (0700)");
  for (const name of names) {
    if (values.wallet && !name.endsWith(`_${values.wallet.toUpperCase()}`)) continue;
    const raw = process.env[`${name}_PRIVATE_KEY`];
    if (!raw || !/^(0x)?[a-fA-F0-9]{64}$/.test(raw)) throw new Error(`${name}_PRIVATE_KEY is missing or invalid`);
    const key = PrivateKey.fromStringECDSA(raw.replace(/^0x/, ""));
    const address = `0x${key.publicKey.toEvmAddress().replace(/^0x/, "")}`;
    const expected = process.env[`${name}_ADDRESS`];
    if (!expected || address.toLowerCase() !== expected.toLowerCase()) throw new Error(`${name}: public address does not match its local key`);
    const account = await inspect(address);
    if (!account) {
      console.log(`${name}: ${address} — awaiting initial HBAR funding on Hedera mainnet`);
      if (values.activate) throw new Error("Fund the wallet before activation");
      continue;
    }
    if (account.deleted || !/^0\.0\.[1-9]\d*$/.test(account.account) || account.evm_address?.toLowerCase() !== address.toLowerCase()) throw new Error(`${name}: mirror identity mismatch`);
    if (account.key && (account.key._type !== "ECDSA_SECP256K1" || account.key.key.toLowerCase() !== key.publicKey.toStringRaw().toLowerCase())) throw new Error(`${name}: account key mismatch`);
    const associated = account.balance.tokens.some((t) => t.token_id === token);
    const usdc = account.balance.tokens.find((t) => t.token_id === token)?.balance ?? 0;
    console.log(`${name}: ${account.account} / ${address} — ${account.balance.balance / 1e8} HBAR, ${usdc / 1e6} USDC; key ${account.key ? "active" : "awaiting completion"}; USDC ${associated ? "associated" : "not associated"}`);
    if (!values.activate) continue;
    if (account.key && associated) { rememberAccount(name, account.account); continue; }
    if (account.balance.balance < maxFeeHbar * 1e8) throw new Error(`${name}: needs at least ${maxFeeHbar} HBAR available for the bounded activation transaction`);

    // One durable attempt per wallet. An ambiguous response must be reconciled
    // against its transaction ID before a human permits another attempt.
    const journalFile = `${directory}${name.toLowerCase()}-activation.jsonl`;
    const fd = openSync(journalFile, "wx", 0o600);
    const record = (value: unknown) => { writeFileSync(fd, JSON.stringify(value) + "\n"); fsyncSync(fd); };
    const client = Client.forMainnet().setOperator(account.account, key).setMaxAttempts(1);
    try {
      const id = TransactionId.generate(account.account);
      const transaction = associated
        ? new AccountUpdateTransaction().setAccountId(account.account).setAccountMemo("CoPay dedicated demo agent")
        : new TokenAssociateTransaction().setAccountId(account.account).setTokenIds([token]);
      // Use the mainnet node verified by a free receipt query before this run.
      // Random node selection can pick an unreachable gRPC endpoint.
      transaction.setNodeAccountIds([AccountId.fromString("0.0.3")]).setTransactionId(id).setRegenerateTransactionId(false).setMaxTransactionFee(new Hbar(maxFeeHbar)).setTransactionMemo("CoPay demo wallet setup").freezeWith(client);
      await transaction.sign(key);
      record({ phase: "submitting", account: account.account, transaction: id.toString(), maxFeeHbar, action: associated ? "complete-account" : "associate-usdc", at: new Date().toISOString() });
      const response = await transaction.execute(client);
      // getReceipt() can resubmit with a fresh ID after consensus throttling.
      // Poll the original receipt directly so setup can never submit twice.
      const receipt = await response.getReceiptQuery(client)
        .setMaxAttempts(20)
        .setValidateStatus(false)
        .execute(client, 60_000);
      record({ phase: "receipt", status: receipt.status.toString(), transaction: response.transactionId.toString() });
      if (receipt.status.toString() !== "SUCCESS") throw new Error(`${name}: activation was not successful`);
      rememberAccount(name, account.account);
      console.log(`${name}: setup succeeded — https://hashscan.io/mainnet/transaction/${response.transactionId.toString()}`);
    } catch (error) {
      record({ phase: "error", message: safeError(error), at: new Date().toISOString() });
      throw error;
    } finally { client.close(); closeSync(fd); }
  }
}

function safeError(error: unknown) {
  if (!(error instanceof Error)) return "Unknown wallet preparation error";
  // SDK errors may contain serialized payloads. Preserve status diagnostics only.
  return `${error.name}: ${error.message}`
    .replace(/(?:0x)?[a-fA-F0-9]{64,}/g, "[redacted hex]")
    .replace(/[A-Za-z0-9+/]{80,}={0,2}/g, "[redacted data]")
    .split("\n")[0]!.slice(0, 400);
}

main().catch((error: unknown) => {
  console.error(safeError(error));
  console.error("Wallet preparation stopped. Reconcile the activation journal before retrying.");
  process.exitCode = 1;
});
