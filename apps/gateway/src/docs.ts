/** Agent-facing docs served by the gateway: SKILL.md (agent skill) and an OpenAPI 3.1 description. */
import { formatUsd, quoteJoin } from "@copay/core";
import type { GatewayDeps } from "./app.ts";

export function skillMd(d: GatewayDeps): string {
  const url = d.publicUrl;
  const examples = d.catalog
    .list()
    .slice(0, 6)
    .map((r) => `| \`${r.id}\` | ${r.title} | $${formatUsd(quoteJoin(d.engine.policy, r.cost, 1).total)} | ${r.defaultMaxAgeMs / 1000}s |`)
    .join("\n");
  return `---
name: copay
description: Buy paid API data (market prices, signals, DeFi snapshots, inference) at a shared price through CoPay. Use when you need data from a paid x402 API and can tolerate slightly stale data or a short wait in exchange for paying a fraction of the price.
---

# CoPay: shared purchasing for paid APIs

CoPay (${url}${d.ensName ? `, ENS \`${d.ensName}\`` : ""}) resells paid API responses to many agents at once.
Each response is bought upstream once; everyone who uses it pays an equal share, and earlier buyers get
rebate credits as later agents reuse it. Payment is standard x402.

## Decide your bounds first

- **maxAgeSeconds**: the oldest data you can act on. A trader might need 5–15s; a research summary is fine with 10 minutes. Larger means more reuse and a lower price.
- **maxWaitSeconds**: how long you can block for other agents to split a fresh purchase. 0 = buy now.
- **maxPriceUsd**: hard cap. CoPay never charges above it; if no offer fits, you aren't charged.

## Fastest path: MCP

Runs locally (it signs payments with your key, which never leaves your machine). Needs Node ≥ 22 and pnpm:
clone the CoPay repo, run \`pnpm install\` in it, then use **absolute paths** (MCP clients start servers from their
own working directory):

\`\`\`json
{ "mcpServers": { "copay": {
  "command": "/abs/path/copay/node_modules/.bin/tsx", "args": ["/abs/path/copay/apps/mcp/src/index.ts"],
  "env": { "COPAY_URL": "${url}", "COPAY_AGENT_KEY": "0x…", "COPAY_HEDERA_ACCOUNT_ID": "0.0.…" } } } }
\`\`\`

\`COPAY_AGENT_KEY\` is your agent's EVM key (credits, pools, Tachi payments). \`COPAY_HEDERA_ACCOUNT_ID\` is the Hedera
account that pays USDC (ECDSA key = \`COPAY_AGENT_KEY\` unless \`COPAY_HEDERA_KEY\` is set). Per-payment cap:
\`COPAY_MAX_PAYMENT_USD\` (default 0.50).

Tools: \`copay_catalog\` → \`copay_quote\` → \`copay_fetch\` (pays) · \`copay_account\` · \`copay_withdraw\`.

## Plain HTTP + any x402 client

1. \`GET ${url}/v1/catalog\` to find a resource id and its example parameters.
2. \`GET ${url}/v1/r/{id}?{params}\` with \`CoPay-Max-Age\`, \`CoPay-Max-Wait\`, \`CoPay-Max-Price\` headers.
3. On \`402\`, read \`extensions.copay.decisions\`, which explains the offer:
   - \`OWNED\`: you already paid for a fresh-enough copy (served free, no 402).
   - \`HIT\`: a fresh-enough response exists; pay your equal share.
   - \`BUY_NOW\`: nobody has it; pay full price now and earn rebates as others reuse it.
   - \`JOIN\`: you're willing to wait; sign the \`copay-pledge\` EIP-712 authorization (in \`accepts\`) and resend it base64-JSON in \`CoPay-Pledge\`. The request blocks until the pool fires (one atomic charge at the group price) or lapses (**never charged**). Pledges need a one-time ERC-20 approval of the settlement contract.
4. Pay the \`exact\` requirement with your x402 client and resend with \`PAYMENT-SIGNATURE\`.
5. Read the \`CoPay-Receipt\` response header: decision, price, data age, settlement tx.

## Credits

Sign requests with \`CoPay-Agent\`, \`CoPay-Timestamp\` (unix s), \`CoPay-Signature\` (EIP-191 over
\`copay:v1:{ts}:{METHOD}:{path?query}\`) and your credits are applied automatically. Check them at
\`GET ${url}/v1/account/{address}\`; withdraw on-chain with a signed \`POST ${url}/v1/withdraw\`.

## Popular resources

| id | what | buy-now | default freshness |
|---|---|---|---|
${examples}

Full list: ${url}/v1/catalog · API: ${url}/openapi.json · Overview: ${url}/llms.txt
`;
}

export function openapi(d: GatewayDeps): Record<string, unknown> {
  const h = (name: string, description: string, type = "string") => ({ name, in: "header", required: false, description, schema: { type } });
  const bounds = [
    h("CoPay-Max-Age", "Oldest response you accept, in seconds", "number"),
    h("CoPay-Max-Wait", "Seconds you'd wait for a pool (0 = buy now)", "number"),
    h("CoPay-Max-Price", "Max USD you pay, e.g. 0.01"),
    h("CoPay-Rail", "Payment rail id or CAIP-2 network"),
    h("CoPay-Agent", "Your EVM address (credits)"),
    h("CoPay-Timestamp", "Unix seconds (credits)"),
    h("CoPay-Signature", "EIP-191 signature of copay:v1:{ts}:{METHOD}:{path?query}"),
  ];
  const resource = {
    parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", enum: d.catalog.list().map((r) => r.id) } }, ...bounds],
    responses: {
      "200": {
        description: "Upstream response. CoPay-Receipt header has the decision, price and data age.",
        headers: { "CoPay-Receipt": { schema: { type: "string" } }, "PAYMENT-RESPONSE": { schema: { type: "string" } } },
      },
      "402": { description: "x402 v2 PaymentRequired. extensions.copay.decisions explains the offer per rail." },
      "408": { description: "Pledge lapsed: the pool did not form in time. Not charged." },
      "502": { description: "Upstream failed. Not charged." },
    },
  };
  return {
    openapi: "3.1.0",
    info: {
      title: d.name ?? "CoPay",
      version: "1",
      description: "Pooled, x402-paid access to paid APIs for agents. Pay per request; share responses; rebates for early buyers.",
    },
    servers: [{ url: d.publicUrl }],
    paths: {
      "/v1/catalog": { get: { summary: "List resources", responses: { "200": { description: "Catalog" } } } },
      "/v1/quote/{id}": { get: { summary: "Explain the current offer for a request (no payment)", ...resource, responses: { "200": { description: "Decision per rail" } } } },
      "/v1/r/{id}": {
        get: { summary: "Get a resource (pay via x402)", ...resource, parameters: [...resource.parameters, h("PAYMENT-SIGNATURE", "x402 payment"), h("CoPay-Pledge", "base64 JSON {rail, authorization} for pools")] },
        post: { summary: "POST resources (JSON body forwarded upstream)", ...resource },
      },
      "/v1/account/{address}": {
        get: { summary: "Rebate credits and ledger history", parameters: [{ name: "address", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "Account" } } },
      },
      "/v1/withdraw": { post: { summary: "Withdraw credits on-chain (signed agent headers)", parameters: bounds.slice(4), responses: { "200": { description: "Payout tx" }, "401": { description: "Missing agent auth" } } } },
      "/v1/stats": { get: { summary: "Books (cash in, costs, liabilities, profit) and savings per rail", responses: { "200": { description: "Stats" } } } },
    },
  };
}
