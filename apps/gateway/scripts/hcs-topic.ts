/**
 * Create CoPay's public ledger topic on HCS and write deployments/hcs-<network>.json.
 *
 *   node --env-file=../.secrets/keys.env --import tsx apps/gateway/scripts/hcs-topic.ts [testnet|mainnet]
 */
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { TopicMessageSubmitTransaction } from "@hiero-ledger/sdk";
import { createLedgerTopic, hederaClient, type HederaNetwork } from "../src/hcs.ts";

const net = (process.argv[2] ?? "testnet") as HederaNetwork;
const account = process.env.COPAY_HEDERA_ACCOUNT!;
const client = hederaClient(net, account, process.env.COPAY_PRIVATE_KEY!);
const topicId = await createLedgerTopic(client);
const hello = await new TopicMessageSubmitTransaction()
  .setTopicId(topicId)
  .setMessage(JSON.stringify({ v: 1, hello: "CoPay ledger: payments, rebates, credits, payouts and upstream costs; amounts in micro-USD", operator: account }))
  .execute(client);
await hello.getReceipt(client);
const out = join(dirname(fileURLToPath(import.meta.url)), "../../../deployments", `hcs-${net}.json`);
writeFileSync(out, JSON.stringify({ network: net, topicId, operator: account, createdAt: new Date().toISOString() }, null, 2) + "\n");
console.log(`topic ${topicId}  https://hashscan.io/${net}/topic/${topicId}\nwrote ${out}`);
client.close();
