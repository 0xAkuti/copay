/**
 * One paid fetch through CoPay's hosted MCP endpoint, as a stock x402 MCP client (@x402/mcp) paying Hedera USDC.
 *
 *   node --env-file=../.secrets/keys.env --import tsx agents/src/mcp-fetch.ts <AGENT> <resource> [maxAgeSeconds] [k=v …]
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { wrapMCPClientWithPayment } from "@x402/mcp";
import { createPayer } from "@copay/sdk/payers";

const [name = "ALICE", resource = "spread-agent-signal-divergence", maxAge = "3600", ...kv] = process.argv.slice(2);
const url = process.env.COPAY_MCP_URL ?? "https://copay-testnet.akuti.xyz/mcp";
const pay = await createPayer({
  hedera: { accountId: process.env[`${name}_HEDERA_ACCOUNT`]!, privateKeyHex: process.env[`${name}_PRIVATE_KEY`]!, network: "testnet" },
  maxPerPaymentAtomic: "50000", // $0.05
});
const mcp = new Client({ name: `copay-demo-${name.toLowerCase()}`, version: "1.0.0" });
await mcp.connect(new StreamableHTTPClientTransport(new URL(url)));
const client = wrapMCPClientWithPayment(mcp, pay, {
  autoPayment: true,
  onPaymentRequested: ({ paymentRequired }) => {
    const a = paymentRequired.accepts.find((x) => x.network.startsWith("hedera:"));
    console.log(`payment requested: ${a ? `${Number(a.amount) / 1e6} USDC on ${a.network}` : "no Hedera option"}`);
    return true;
  },
});
const r = await client.callTool("copay_fetch", { resource, params: Object.fromEntries(kv.map((s) => s.split("=") as [string, string])), maxAgeSeconds: Number(maxAge), rail: "hedera-testnet" });
const s = r.structuredContent as { receipt?: Record<string, unknown>; data?: unknown } | undefined;
console.log(r.isError ? "error" : "ok", JSON.stringify(s?.receipt ?? {}), r.paymentResponse ? `tx ${r.paymentResponse.transaction}` : "(no settlement)");
console.log(JSON.stringify(s?.data ?? r.content).slice(0, 200));
await mcp.close();
