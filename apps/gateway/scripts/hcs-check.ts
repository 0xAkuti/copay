/** Publish a sample ledger batch to the HCS topic and read it back from the mirror node. */
import { readFileSync } from "node:fs";
import { Ledger } from "@copay/core";
import { HcsMirror, hederaClient, type HederaNetwork } from "../src/hcs.ts";

const net = (process.argv[2] ?? "testnet") as HederaNetwork;
const { topicId } = JSON.parse(readFileSync(new URL(`../../../deployments/hcs-${net}.json`, import.meta.url), "utf8")) as { topicId: string };
const client = hederaClient(net, process.env.COPAY_HEDERA_ACCOUNT!, process.env.COPAY_PRIVATE_KEY!);
const ledger = new Ledger();
const m = new HcsMirror({ client, topicId, log: console.log }).attach(ledger);
ledger.record({ type: "payment", rail: `check-${net}`, agent: "0xcheck", amount: 57_500n, ref: "selftest" });
ledger.record({ type: "cost", rail: `check-${net}`, category: "upstream", amount: 50_000n, ref: "selftest" });
await m.flush();
m.stop();
console.log("published", m.stats);
await new Promise((r) => setTimeout(r, 6000));
const mirror = net === "mainnet" ? "https://mainnet.mirrornode.hedera.com" : "https://testnet.mirrornode.hedera.com";
const res = (await (await fetch(`${mirror}/api/v1/topics/${topicId}/messages?order=desc&limit=1`)).json()) as { messages: Array<{ sequence_number: number; message: string }> };
const last = res.messages[0]!;
console.log(`mirror seq ${last.sequence_number}:`, Buffer.from(last.message, "base64").toString());
client.close();
