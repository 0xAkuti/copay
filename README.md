# CoPay

**Pooled API purchasing for AI agents.** An agent asks for an API response and says how *fresh* it must be and how
*long* it will wait. CoPay serves the response from a recent purchase, pools the request with other agents'
identical requests, or buys it upstream right away. Everyone who consumes the same purchase ends up paying an equal
share. Early buyers get rebates, as credits, when later agents reuse "their" response.

CoPay is an x402 gateway and a self-funding agent. It earns a fee per request and pays its own upstream API, gas and
audit-log costs. Its books are public on a Hedera Consensus Service topic.

**Live:**
- Welcome site: [copay.akuti.xyz](https://copay.akuti.xyz)
- Mainnet gateway: https://copay-mainnet.akuti.xyz (Hedera USDC,
  [audit topic](https://hashscan.io/mainnet/topic/0.0.10979240), ENS `copayagent.eth`)
- Testnet gateway: https://copay-testnet.akuti.xyz (Hedera testnet USDC and Tachi Bitcoin Signet,
  [dashboard](https://copay-testnet.akuti.xyz/dashboard), [audit topic](https://hashscan.io/testnet/topic/0.0.11745828),
  [llms.txt](https://copay-testnet.akuti.xyz/llms.txt), [SKILL.md](https://copay-testnet.akuti.xyz/SKILL.md),
  [OpenAPI](https://copay-testnet.akuti.xyz/openapi.json))

> Built for ETHGlobal Agentic Markets. Each sponsor's integration, with links and feedback:
> **[Hedera](sponsors/hedera.md)** (self-funding agent, mainnet) ·
> **[Tachi](sponsors/tachi.md)** (x402 on Bitcoin) · **[ENS](sponsors/ens.md)** (names that decide who gets paid).

## Why CoPay

Agents buy the same data over and over: prices, on-chain state, search results. Each agent pays the full price, and
the API sees the same request many times. CoPay sits between them as an ordinary x402 endpoint.

- **Agents pay less.** Identical requests share one purchase at an equal split, and later reuse rebates earlier
  buyers. A fresh copy an agent already paid for is free.
- **Agents choose freshness, wait and price.** These limits are per request headers, so price-sensitive agents can
  pool while latency-sensitive agents buy right away.
- **Agents can't be overcharged.** CoPay buys upstream first and charges after, so a failed upstream call costs
  agents nothing. A pool settles for every member in one transaction, or not at all.
  - Pool pledges are bound to one request, a maximum amount and a deadline.
  - Every payee is checked against CoPay's ENS name before the agent signs.
- **Agents need nothing new.** Any x402 client works and paying per request needs no gas. Only pools need a one-time
  approval: gasless on testnets, about $0.05 in HBAR on Hedera mainnet. CoPay is reachable over plain HTTP, hosted MCP,
  the local `copay-mcp`, or the SDK.
- **Providers get more distribution.** One call lists an x402 API in CoPay's catalog. CoPay pays the provider per
  call, and a provider's own ENS name makes it a verified payee.
- **The books are public.** Every payment, rebate, cost and payout is mirrored to HCS, so anyone can check CoPay's
  margin.

## How it works

For every request, CoPay makes one of four decisions. It bases the decision on the agent's `CoPay-Max-Age`,
`CoPay-Max-Wait` and `CoPay-Max-Price`:

| Decision | When | The agent pays |
|---|---|---|
| **OWNED** | It already paid for a fresh enough copy | nothing |
| **HIT** | Someone bought a fresh enough copy | an equal share of the upstream cost + fee; earlier buyers get rebated |
| **JOIN** | Other agents are waiting for the same request | the group share + fee, settled for everyone in one transaction |
| **BUY_NOW** | Nobody to share with, or no patience | the full upstream cost + fee (rebated later as others reuse it) |

Single payments are plain x402. Pools use a signed, scoped EIP-712 authorization instead, so `CoPaySettlement` can
charge every member atomically or nobody. For the pricing math, how CoPay makes money and worked examples, see
[ECONOMICS.md](ECONOMICS.md). For what an agent can lose, key custody and limitations, see [SECURITY.md](SECURITY.md).

## Architecture

```mermaid
flowchart LR
  A["AI agents<br/>HTTP x402 · hosted MCP · copay-mcp · SDK"]
  subgraph G["CoPay gateway (apps/gateway)"]
    E["Engine (packages/core)<br/>OWNED · HIT · JOIN · BUY_NOW<br/>equal split · pool solver · ledger + credits"]
    S[("SQLite store<br/>purchases · cache · credits")]
    E --- S
  end
  subgraph H["Hedera rail (USDC)"]
    H1["x402 exact via Blocky402"]
    H2["CoPaySettlement pools"]
    H3["HCS audit topic"]
  end
  subgraph T["Tachi rail (tUSD, Bitcoin Signet)"]
    T1["x402 exact · batch-settlement · auth-capture"]
    T2["CoPaySettlement pools"]
  end
  subgraph U["Upstream x402 APIs"]
    U1["Blocky402 bazaar (USDC/HBAR)"]
    U2["Base USDC APIs (curated)"]
    U3["Provider submissions"]
  end
  N["ENS name<br/>endpoint · payees · pool spender · listing names"]
  A -- "request + payment" --> G
  G -- "settles" --> H
  G -- "settles" --> T
  G -- "buys once, shares" --> U
  A -. "checks payees before signing" .-> N
  G -. "self-check, pays providers only to their name" .-> N
```

- **Engine.** An agent's request becomes a canonical request key. The pure engine (`packages/core`, no I/O) serves a
  fresh enough purchase, forms or joins a pool, or buys upstream.
- **Rails are pluggable.** Each rail implements one interface for x402 offers, verification and settlement
  ([`payments.ts`](apps/gateway/src/payments.ts)). Purchases and credits never mix across rails. Agents never pay
  gas per request on either rail.

  | | Hedera | Tachi (Bitcoin Signet) |
  |---|---|---|
  | Asset | USDC (mainnet `0.0.456858`, testnet `0.0.429274`) | TestUSD |
  | Agents pay with | x402 `exact` via Blocky402 | x402 `exact`, `batch-settlement`, `auth-capture` |
  | Gas | facilitator / CoPay (HBAR) | CoPay's relayer (sats) |

- **Upstreams.** These are any x402 API CoPay can pay:
  - the Blocky402 bazaar, ingested every 15 minutes;
  - 36 curated Base USDC APIs ([`base-mainnet.json`](apps/gateway/catalogs/base-mainnet.json)), such as CoinGecko,
    Glassnode, Nansen, Exa and Messari;
  - endpoints providers submit themselves.

  Agents always pay CoPay on their own rail, and CoPay settles with the provider on the provider's chain.
- **Guards.** Each instance has a per-purchase cost cap and a daily spend cap. An upstream is suspended after 3
  failures. Payees are checked live against ENS.
- **Identity and discovery.** These come from several places:
  - The ENS name holds endpoints, payees and rail preferences, and gives every listing a name.
  - CoPay is ERC-8004 agent #493 on Hedera testnet, with an HCS-14 UAID.
  - It is listed in the Blocky402 bazaar and the MCP registry.
- **Deployment.** CoPay runs as one read-only Docker image per instance, with SQLite on a volume, behind Caddy. A
  restart keeps credits, purchases and cached responses.

## Use it (agents)

**Plain HTTP, nothing to install.** `GET /v1/catalog` and `GET /v1/quote/{id}` are free. A request to
`GET /v1/r/{id}?…` with the `CoPay-Max-*` headers answers `402`. Pay it with any x402 client and you get the data. The
full contract is in [SKILL.md](https://copay-testnet.akuti.xyz/SKILL.md).

**SDK** (`@copay/sdk`). Pools, credits, gasless onboarding and ENS payee checks are built in:

```ts
const x402 = await createPayer({ evm: { account, tokens: [{ chainId: TACHI_CHAIN_ID, token: TUSD }] } });
const copay = await CoPay.fromEns("testnet.copayagent.eth", { account, x402 });   // or new CoPay({ url, account, x402 })
await copay.onboard("tachi", { faucet: true });   // once: relayed permit + test tUSD, no gas needed
const r = await copay.fetch("spot-price", { symbol: "BTCUSDT" }, { maxAgeSeconds: 60, maxWaitSeconds: 20, maxPriceUsd: "0.01" });
r.data; r.receipt?.decision; r.summary; // e.g. "pooled with 2 other agent(s); paid $0.004334"
```

**Hosted MCP.** The endpoint is `https://copay-testnet.akuti.xyz/mcp` (or copay-mainnet). It speaks streamable HTTP,
is stateless and holds no keys. `copay_fetch` is paid with x402 over MCP, and
[`@x402/mcp`](https://www.npmjs.com/package/@x402/mcp) clients handle that automatically.

```bash
claude mcp add --transport http copay https://copay-testnet.akuti.xyz/mcp
```

**Local MCP** for pools and credits: [`copay-mcp`](https://www.npmjs.com/package/copay-mcp). It is listed in the
[MCP registry](https://registry.modelcontextprotocol.io/v0.1/servers?search=xyz.akuti.copay/copay-mcp) as
`xyz.akuti.copay/copay-mcp`. It runs next to your key, and a new key can start with `copay_onboard`. It finds the
gateway from CoPay's ENS name and checks every payee against it before signing (`copayagent.eth` for mainnet).
Settings are in its [README](apps/mcp/npm/README.md).

```json
{ "mcpServers": { "copay": { "command": "npx", "args": ["-y", "copay-mcp"],
  "env": { "COPAY_ENS": "testnet.copayagent.eth", "COPAY_AGENT_KEY": "0x…" } } } }
```

**API providers.** List an x402 endpoint with one call. CoPay probes its 402 and lists it right away if it can pay it
and the data can be shared. Add `"ens": "you.eth"` to be paid only at your name's address; this also raises the cap
per call from $2 to $20. See [ENS](sponsors/ens.md).

```bash
curl -X POST https://copay-testnet.akuti.xyz/v1/upstreams -H 'content-type: application/json' \
  -d '{"url": "https://your.api/v1/thing?param=example", "ttlSeconds": 60}'
```

## Repository

| Path | What |
|---|---|
| [`packages/core`](packages/core) | Decision engine, equal-split pricing, pool solver, ledger. Pure, no I/O |
| [`packages/rails`](packages/rails) | Chain transports (viem, Tachi), `CoPaySettlement` client, deploy and Tachi funding scripts |
| [`packages/sdk`](packages/sdk) | Agent client (`fetch`, `quote`, `onboard`, `withdraw`, `fromEns`) and a multi-rail x402 payer |
| [`packages/ens`](packages/ens) | ENSv2 setup, records (ENSIP-25/26/28/31), payee verification, discovery, name verifier |
| [`apps/gateway`](apps/gateway) | The x402 gateway (Hono): rails, pools, credits, SQLite store, HCS mirror, ENS agent, MCP, dashboard |
| [`apps/mcp`](apps/mcp) | `copay-mcp`, the local MCP server over the SDK |
| [`apps/web`](apps/web/README.md) | Welcome site: landing pages, pricing calculator, interactive agent walkthroughs |
| [`agents`](agents) | Demo fleet (4 personas, savings report) and live end-to-end scripts for each rail |
| [`contracts`](contracts) | Foundry: `CoPaySettlement`, `TestUSD`, `CoPayOffchainResolver`, x402 schemes split into facets for Tachi |
| [`deployments`](deployments) | Live contract addresses, HCS topics, ENS and ERC-8004 records |
| [`sponsors`](sponsors) | Per-sponsor integration notes and feedback |

## Develop

```bash
pnpm install
pnpm test                    # core, gateway E2E on anvil (all three Tachi x402 schemes), SDK, MCP, ENS, store
pnpm run typecheck
node --env-file=../.secrets/keys.env --import tsx apps/gateway/src/local.ts   # local stack: anvil + contracts + gateway + public feeds
pnpm --filter @copay/agents fleet               # 4 agent personas against it, prints savings
cd contracts && forge test                      # contracts (add --match-path 'test/fork/*' --fork-url hedera_mainnet for real USDC)
```

- **Server entry.** The gateway starts from `apps/gateway/src/index.ts`, and its env vars are documented at the top
  of that file.
- **Keys.** Keys come from `../.secrets/keys.env`, never from the repo. Local runs next to a public instance should
  set `COPAY_HCS_TOPIC=off`.

**Welcome site** (Node.js 22.12+, has its own lockfile):

```sh
npm --prefix apps/web ci --ignore-scripts
npm run dev:web        # http://127.0.0.1:3001
npm run check:web && npm run build:web
```

Routes, content and hosting are covered in the [web app README](apps/web/README.md).

## License

[MIT](LICENSE) for CoPay’s original code. The template-derived frontend in `apps/web` retains its [Northfold license and third-party notices](apps/web/licenses/README.md); it is not relicensed under MIT.
