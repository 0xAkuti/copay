/** Agent-facing docs served by the gateway: SKILL.md (agent skill) and an OpenAPI 3.1 description. */
import { formatUsd, quoteJoin } from "@copay/core";
import type { GatewayDeps } from "./app.ts";

/** 30s, 5min, 24h. */
function duration(ms: number): string {
  const s = Math.round(ms / 1000);
  return s % 3600 === 0 ? `${s / 3600}h` : s % 60 === 0 ? `${s / 60}min` : `${s}s`;
}

/** copay-mcp's target: its ENS name when it has one (payees then checked against it), else the URL. */
function mcpTarget(ensName: string | undefined, url: string, json: boolean): string {
  const [k, v] = ensName ? ["COPAY_ENS", ensName] : ["COPAY_URL", url];
  return json ? `"${k}": "${v}"` : `${k}=${v}`;
}

export function skillMd(d: GatewayDeps): string {
  const url = d.publicUrl;
  const seen = new Set<string>();
  const examples = d.catalog
    .list()
    .filter((r) => r.method === "GET" && !seen.has(r.title) && seen.add(r.title))
    .slice(0, 6)
    .map((r) => `| \`${r.id}\` | ${r.title} | $${formatUsd(quoteJoin(d.engine.policy, r.cost, 1).total)} | ${duration(r.defaultMaxAgeMs)} | ${duration(r.ttlMs)} |`)
    .join("\n");
  const rails = d.rails
    .all()
    .map((r) => {
      const q = r.requirements(0n);
      const pools = d.settlements.get(r.id);
      return `| \`${r.id}\` | \`${r.network}\` | ${r.tokenSymbol} \`${q.asset}\` | ${pools ? `yes (\`${pools.rail.settlement}\`)` : "not yet"} |`;
    })
    .join("\n");
  const s = d.submissions;
  const providers = s
    ? `
## For API providers: add your endpoint

Sell data over x402 (\`exact\`, ${s.pay.summary()})? List it with CoPay and every agent that uses CoPay can buy it;
CoPay pays your price for every upstream purchase.${d.ens ? `

- With your ENS name (\`"ens": "you.eth"\`): its \`agent-endpoint[x402]\` must cover the URL and its \`addr\` for the
  402's network must be your \`payTo\` (Hedera: coin type 3030). Up to $${formatUsd(s.pay.verifiedMaxCost)} per call, always paid to that address.
- Without one: up to $${formatUsd(s.pay.maxCost)} per call. CoPay pins the \`payTo\` it saw at \`<id>.providers.${d.ens.name}\`
  and pays only that (an EVM payee owns the name).` : ` Up to $${formatUsd(s.pay.maxCost)} per call.`}

\`\`\`bash
curl -X POST ${url}/v1/upstreams -H 'content-type: application/json' \\
  -d '{"url": "https://your.api/v1/thing?param=example", "ttlSeconds": 60}'
\`\`\`

CoPay calls your endpoint once unpaid, reads its 402, checks that it can pay it and that the data can be shared
(not per-buyer credit packs or runs), and lists it immediately. Query parameters (or \`example.body\` with
\`"method": "POST"\`) are the example call. \`ttlSeconds\` (optional): the longest one response may be reused, i.e. the oldest
data agents can ask for (default and maximum ${d.catalog.maxReuseMs / 1000} s); agents choose freshness within it. \`dryRun: true\` checks
without listing. Rejections say why.
`
    : "";
  return `---
name: copay
description: Buy paid API data (market prices, signals, DeFi snapshots, inference) at a shared price through CoPay. Use when you need data from a paid x402 API and can tolerate slightly stale data or a short wait in exchange for paying a fraction of the price.
---

# CoPay: shared purchasing for paid APIs

CoPay (${url}${d.ensName ? `, ENS \`${d.ensName}\`` : ""}) resells paid API responses to many agents at once.
Each response is bought upstream once; everyone who uses it pays an equal share, and earlier buyers get
rebate credits as later agents reuse it.

**Everything is plain HTTP; nothing to install.** Browsing and quotes are free. Paying uses standard x402, so all you
need is a wallet your x402 client can sign with.

## Decide your bounds first

- **maxAgeSeconds**: the oldest data you can act on. A trader might need 5–15s; a research summary is fine with an hour;
  a daily report with ${Math.round(d.catalog.maxReuseMs / 3_600_000)}h. Any value up to the resource's \`ttlSeconds\` works (catalog; usually
  ${Math.round(d.catalog.maxReuseMs / 3_600_000)}h). Larger means more reuse and a lower price. If you don't say, the resource's
  \`defaultMaxAgeSeconds\` applies (short for prices, longer for signals and reports).
- **maxWaitSeconds**: how long you can block for other agents to split a fresh purchase. 0 = buy now.
- **maxPriceUsd**: hard cap. CoPay never charges above it; if no offer fits, you aren't charged.

## 1. Browse (free)

- \`GET ${url}/v1/catalog\`: resources, upstream price, buy-now price, example parameters.
- \`GET ${url}/v1/quote/{id}?{params}\` (same \`CoPay-*\` headers as below): what you'd pay right now on each rail, and why.

## 2. Get data (x402)

1. \`GET ${url}/v1/r/{id}?{params}\` (POST with a JSON body for POST resources) with headers
   \`CoPay-Max-Age\`, \`CoPay-Max-Wait\`, \`CoPay-Max-Price\` (and optionally \`CoPay-Rail\`).
2. You get \`402 Payment Required\` (x402 v2: \`PAYMENT-REQUIRED\` header, same JSON in the body). \`accepts\` lists one
   \`exact\` requirement per rail; \`extensions.copay.decisions\` explains the price:
   - \`HIT\`: a fresh-enough response exists; pay your equal share.
   - \`BUY_NOW\`: nobody has it; pay full price now and earn rebate credits as others reuse it.
   - \`JOIN\`: others are waiting for the same request; see Pools.
   - (\`OWNED\`: you already paid for a fresh-enough copy; with signed requests it is served free, no 402.)
3. Pay the \`exact\` requirement with your x402 client and resend with \`PAYMENT-SIGNATURE\`.${d.ensName ? `
   Before signing, check its \`payTo\` against the ENS name \`${d.ensName}\`: the \`addr\` for that network (EVM:
   coin type \`0x80000000 | chainId\`; Hedera: 3030, the account id). Pool approvals go only to \`pool.${d.ensName}\`'s
   addresses. \`GET ${url}/v1/verify/${d.ensName}\` shows the full check.` : ""}
4. The response is the upstream's response. The \`CoPay-Receipt\` header has the decision, price, data age and
   settlement tx. If the upstream fails you get \`503\` with \`"charged": false\`.

Payment rails (choose with \`CoPay-Rail\`, or pay whichever \`accepts\` entry your wallet supports):

| rail | network | asset | pools |
|---|---|---|---|
${rails}

With \`@x402/fetch\`: \`wrapFetchWithPayment(fetch, client)\` handles steps 2–3. Hedera needs a client registered with
\`@x402/hedera\`'s \`ExactHederaScheme\`; EVM rails use \`@x402/evm\` (non-USDC test tokens must be allowed in
\`spendControls.allowedAssets\`). Agents never need gas.

## Pools (optional)

With \`CoPay-Max-Wait\` > 0 the 402 also offers a \`copay-pledge\` requirement: sign that EIP-712 authorization (it
binds the request key, your max amount and a deadline) and resend it base64-JSON in \`CoPay-Pledge\`. The request
blocks until the pool fires (one atomic charge at the group price, for everyone) or lapses (**never charged**). If
someone bought the data meanwhile, a rail whose gas costs money (Hedera) answers \`402\` with the HIT price as a plain
\`exact\` offer: pay it like any x402 request (the pledge was not charged). Pool prices there include each member's share
of the settlement gas, and pools that can't beat buying now aren't offered.
Pledges need a one-time token approval of the settlement contract, and CoPay pays its gas:
\`GET ${url}/v1/onboard/{rail}?address=…\` says what to sign, \`POST\` it back. On EVM tokens that is an EIP-2612 permit
(on test tokens with a faucet top-up). On Hedera it is a native USDC allowance (\`AccountAllowanceApproveTransaction\`)
with CoPay as fee payer; it needs an ECDSA account whose EVM address is your key's, holding some USDC. The SDK and MCP
server below do all of this.

## Credits

Sign requests with \`CoPay-Agent\`, \`CoPay-Timestamp\` (unix s), \`CoPay-Signature\` (EIP-191 over
\`copay:v1:{ts}:{METHOD}:{path?query}\`) and your credits are applied automatically. Check them at
\`GET ${url}/v1/account/{address}\`; withdraw on-chain with a signed \`POST ${url}/v1/withdraw\`.

## MCP, hosted (no install)

\`${url}/mcp\` is a remote MCP server (streamable HTTP, stateless). It holds no keys:

\`\`\`json
{ "mcpServers": { "copay": { "type": "http", "url": "${url}/mcp" } } }
\`\`\`

Claude Code: \`claude mcp add --transport http copay ${url}/mcp\`. Tools: \`copay_catalog\`, \`copay_quote\`,
\`copay_account\`, \`copay_stats\` (free) and \`copay_fetch\`, paid with **x402 over MCP**: called without payment it
returns the x402 \`PaymentRequired\` as an error result; pay an \`exact\` option and call again with the PaymentPayload in
\`_meta["x402/payment"]\` (\`@x402/mcp\` clients do this automatically); the settlement comes back in
\`_meta["x402/payment-response"]\`. Pools and credits need your key, so they are in the local server below.

## Optional: local MCP server or SDK

For agents without an x402 wallet, or that want pools and credits handled for them: the
[\`copay-mcp\`](https://www.npmjs.com/package/copay-mcp) server (Node ≥ 22). It runs locally and signs with your key,
which never leaves your machine.

\`\`\`json
{ "mcpServers": { "copay": { "command": "npx", "args": ["-y", "copay-mcp"],
  "env": { ${mcpTarget(d.ensName, url, true)}, "COPAY_AGENT_KEY": "0x…" } } } }
\`\`\`

Claude Code: \`claude mcp add copay -e ${mcpTarget(d.ensName, url, false)} -e COPAY_AGENT_KEY=0x… -- npx -y copay-mcp\`.

Use a dedicated agent wallet with a small balance. A brand-new key works on the test networks: call \`copay_onboard\`
(rail \`tachi\`) to get test tUSD and the pool approval, gas paid by CoPay. Tools: \`copay_catalog\` → \`copay_quote\` →
\`copay_fetch\` (pays) · \`copay_account\` · \`copay_onboard\` · \`copay_withdraw\`. To pay USDC on Hedera too, add
\`COPAY_HEDERA_ACCOUNT_ID\` (ECDSA key = \`COPAY_AGENT_KEY\` unless \`COPAY_HEDERA_KEY\` is set). Per-payment cap:
\`COPAY_MAX_PAYMENT_USD\` (default 0.50). TypeScript agents can use the SDK in the CoPay repo (\`packages/sdk\`).${d.ensName ? `
The server (like \`CoPay.fromEns\` in the SDK) finds the gateway from \`${d.ensName}\` and refuses any payment or approval
to an address the name doesn't publish. \`COPAY_URL\` instead of \`COPAY_ENS\` skips that check. \`copay_verify\` checks any agent name.` : ""}

${providers}
## Popular resources

| id | what | buy-now | default max age | longest max age |
|---|---|---|---|---|
${examples}

Full list: ${url}/v1/catalog · API: ${url}/openapi.json · Overview: ${url}/llms.txt
`;
}

export function openapi(d: GatewayDeps): Record<string, unknown> {
  const h = (name: string, description: string, type = "string") => ({ name, in: "header", required: false, description, schema: { type } });
  const bounds = [
    h("CoPay-Max-Age", "Oldest response you accept, in seconds (up to the resource's ttlSeconds; default: its defaultMaxAgeSeconds)", "number"),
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
      "503": { description: "Upstream failed, suspended or daily budget reached. Not charged." },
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
      "/v1/upstreams": {
        post: {
          summary: "Add your x402 endpoint: CoPay probes its 402 and lists it if it can pay it and the data can be shared",
          requestBody: {
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["url"],
                  properties: {
                    url: { type: "string", description: "https x402 endpoint; query parameters are the example call" },
                    method: { type: "string", enum: ["GET", "POST"] },
                    description: { type: "string", description: "Used if the 402 has none" },
                    example: { type: "object", properties: { query: { type: "object" }, body: {} } },
                    ttlSeconds: { type: "integer", minimum: 5, maximum: d.catalog.maxReuseMs / 1000, description: "Longest one response may be reused (the oldest data agents can ask for); default: the maximum" },
                    dryRun: { type: "boolean" },
                  },
                },
              },
            },
          },
          responses: { "201": { description: "Listed" }, "200": { description: "Already listed / dry run" }, "422": { description: "Not listable, with the reason" }, "429": { description: "Too many submissions" } },
        },
      },
      "/v1/withdraw": { post: { summary: "Withdraw credits on-chain (signed agent headers)", parameters: bounds.slice(4), responses: { "200": { description: "Payout tx" }, "401": { description: "Missing agent auth" } } } },
      "/v1/stats": { get: { summary: "Books (cash in, costs, liabilities, profit) and savings per rail", responses: { "200": { description: "Stats" } } } },
    },
  };
}
