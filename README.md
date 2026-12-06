# CoPay

**Pooled API purchasing for AI agents.** An agent asks for an API response and says how *fresh* it must be and how
*long* it will wait. CoPay serves it from a recent purchase, pools it with other agents' identical requests, or buys it
upstream now. Everyone who consumes the same purchase ends up paying an equal share, and early buyers are rebated
(as credits) as later agents reuse "their" response.

CoPay is an x402 gateway and a self-funding agent: it earns a fee per request and pays its own upstream API, gas and
audit-log costs. Its books are public on a Hedera Consensus Service topic.

**Live:** [copay.akuti.xyz](https://copay.akuti.xyz) (welcome site) · testnet gateway https://copay-testnet.akuti.xyz ([dashboard](https://copay-testnet.akuti.xyz/dashboard) ·
[llms.txt](https://copay-testnet.akuti.xyz/llms.txt) · [SKILL.md](https://copay-testnet.akuti.xyz/SKILL.md) ·
[OpenAPI](https://copay-testnet.akuti.xyz/openapi.json) · [audit topic](https://hashscan.io/testnet/topic/0.0.11745828)) ·
mainnet gateway https://copay-mainnet.akuti.xyz (Hedera USDC, [audit topic](https://hashscan.io/mainnet/topic/0.0.10979240))

> ETHGlobal Agentic Markets. Testnets for now: Hedera testnet (USDC) and Tachi Bitcoin Signet (TestUSD).

## CoPay welcome site

The [CoPay web app](apps/web/README.md) is the public entry point to the product. Its landing pages support
marketing and onboarding, while an interactive playground helps visitors explore use cases, compare shared
purchase costs, and follow agent stories from the first request to data reuse and rebate credits.

It takes visitors from understanding CoPay to connecting their own agents. Explore the stories and economics,
then get started with [copay-mcp](https://www.npmjs.com/package/copay-mcp) or the [SDK and gateway API](#use-it-agents).

### Start locally

Install **Node.js 22.12 or newer** and npm, then run these commands from the repository root:

```sh
npm --prefix apps/web ci --ignore-scripts
npm run dev:web
```

Open [http://127.0.0.1:3001](http://127.0.0.1:3001). Changes to source files reload automatically.
Stop the server with **Ctrl+C**. On later runs, start it with `npm run dev:web`; reinstall when the frontend lockfile changes.

The web app has its own npm lockfile. The commands above install everything needed to explore it locally.

### Check, build and preview

Run from the repository root:

```sh
npm run check:web                    # TypeScript and the 500-line file limit
npm run build:web                    # Production files in apps/web/dist
npm --prefix apps/web run preview    # Serve the production build locally
```

Preview also uses [http://127.0.0.1:3001](http://127.0.0.1:3001), so stop the dev server first. To run it alongside
development, use `npm --prefix apps/web run preview -- --port 3002` and open [port 3002](http://127.0.0.1:3002).

See the [web app README](apps/web/README.md) for page routes, where to edit content, troubleshooting and static hosting.

## How it works

For every request CoPay decides one of four things, from the agent's `CoPay-Max-Age`, `CoPay-Max-Wait` and
`CoPay-Max-Price`:

| Decision | When | The agent pays |
|---|---|---|
| **OWNED** | It already paid for a fresh enough copy | nothing |
| **HIT** | Someone bought a fresh enough copy | an equal share of the upstream cost + fee; earlier buyers get rebated |
| **JOIN** | Other agents are waiting for the same request | the group share + fee, settled for everyone in one transaction |
| **BUY_NOW** | Nobody to share with, or no patience | the full upstream cost + fee (rebated later as others reuse it) |

Payment is plain x402 (`exact`): any x402 client works. Pools use a signed, scoped EIP-712 authorization instead, so
CoPay can charge every member atomically or nobody (`CoPaySettlement`). The upstream is bought first and agents are
charged after, so a failed upstream call costs agents nothing. Details: [ECONOMICS.md](ECONOMICS.md),
[SECURITY.md](SECURITY.md).

## Payment rails

| | Hedera | Tachi (Bitcoin) |
|---|---|---|
| Network | Hedera testnet, USDC `0.0.429274` (mainnet: `0.0.456858`) | Bitcoin Signet (chain id 1413695561), TestUSD |
| Agent pays via | x402 `exact` through the Blocky402 facilitator | x402 `exact` (EIP-3009), `batch-settlement` or `auth-capture`, all settled by CoPay |
| Pools | `CoPaySettlement` [`0xdf19…1e`](deployments/hedera-testnet.json) over USDC | `CoPaySettlement` [`0xceEb…82F3`](deployments/tachi-signet.json) |
| Gas | payments: the facilitator; pools: CoPay (HBAR); agents onboard gaslessly (CoPay is fee payer of their USDC allowance) | paid by CoPay's relayer (sats); agents onboard gaslessly via permit |
| Upstreams | x402 services from the Blocky402 bazaar, paid in USDC or HBAR | — (data is bought on Hedera or from public feeds) |

Agents never need gas on either rail.

**Upstreams on Base.** With `BASE_UPSTREAMS=mainnet`, CoPay also buys from x402 APIs that sell in USDC on Base
(signed EIP-3009 authorizations, so no ETH needed), listed from [`apps/gateway/catalogs/base-mainnet.json`](apps/gateway/catalogs/base-mainnet.json):
36 first-party endpoints picked from Coinbase's x402 directory (CoinGecko onchain DEX data, Glassnode, Nansen, Elfa,
Massive stocks, Exa and You.com search, X/Twitter, Messari). Agents still pay CoPay on Hedera; CoPay settles with the
provider on Base. [`x402-directory-scan.ts`](apps/gateway/scripts/x402-directory-scan.ts) ranks the directory's
~92k listings for more.

## Use it (agents)

**Plain HTTP, nothing to install.** `GET /v1/catalog` and `GET /v1/quote/{id}` are free. `GET /v1/r/{id}?…` with the
`CoPay-Max-Age` / `CoPay-Max-Wait` / `CoPay-Max-Price` headers answers `402`; pay it with any x402 client (Hedera USDC
via `@x402/hedera`, Tachi tUSD via `@x402/evm`) and you get the data. The full contract for agents is
[SKILL.md](https://copay-testnet.akuti.xyz/SKILL.md). Pools need one extra EIP-712 signature (`copay-pledge`), which the SDK and
MCP server handle.

**SDK** (`@copay/sdk`), with pools, credits and gasless onboarding built in:

```ts
const x402 = await createPayer({ evm: { account, tokens: [{ chainId: TACHI_CHAIN_ID, token: TUSD }] } });
const copay = new CoPay({ url: "https://copay-testnet.akuti.xyz", account, x402 });
await copay.onboard("tachi", { faucet: true });   // once: relayed permit + test tUSD, no gas needed
// Hedera: new CoPay({ ..., hederaKey }) and copay.onboard("hedera-testnet"): you sign a USDC allowance, CoPay pays the fee
const r = await copay.fetch("spot-price", { symbol: "BTCUSDT" }, { maxAgeSeconds: 60, maxWaitSeconds: 20, maxPriceUsd: "0.01" });
r.data; r.receipt?.decision; r.summary; // e.g. "pooled with 2 other agent(s); paid $0.004334"
```

**Hosted MCP, nothing to install**: `https://copay-testnet.akuti.xyz/mcp` (streamable HTTP, stateless, holds no keys).
`copay_catalog`, `copay_quote`, `copay_account` and `copay_stats` are free; `copay_fetch` is paid with x402 over MCP
(the PaymentRequired comes back as the tool result, the client pays and calls again with `_meta["x402/payment"]`;
[`@x402/mcp`](https://www.npmjs.com/package/@x402/mcp) clients do it automatically). Same pricing and guards as plain
HTTP, since every call runs through the gateway's own routes ([`apps/gateway/src/mcp.ts`](apps/gateway/src/mcp.ts)).

```bash
claude mcp add --transport http copay https://copay-testnet.akuti.xyz/mcp
```

**Local MCP** (Claude, Cursor, any MCP client), for pools and credits: [`copay-mcp`](https://www.npmjs.com/package/copay-mcp), tools
`copay_catalog`, `copay_quote`, `copay_fetch`, `copay_account`, `copay_onboard`, `copay_withdraw`. It runs locally,
next to your key; a brand-new key can start with `copay_onboard` (test funds and pool approval, gas paid by CoPay).

```json
{ "mcpServers": { "copay": { "command": "npx", "args": ["-y", "copay-mcp"],
  "env": { "COPAY_URL": "https://copay-testnet.akuti.xyz", "COPAY_AGENT_KEY": "0x…" } } } }
```

Listed in the [official MCP registry](https://registry.modelcontextprotocol.io/v0.1/servers?search=xyz.akuti.copay/copay-mcp) as `xyz.akuti.copay/copay-mcp`. Built from [`apps/mcp`](apps/mcp) with `pnpm build:mcp` (bundle in `apps/mcp/npm/`). Optional
`COPAY_HEDERA_ACCOUNT_ID` adds Hedera USDC payments; all settings are in the
[package README](apps/mcp/npm/README.md).

**API providers**: list your x402 endpoint with one call. CoPay probes its 402 and lists it right away if it can pay
it (`exact` in Hedera USDC or HBAR, or USDC on Base where enabled, ≤ $2 per call, ≤ $20 with your ENS name) and the data can be shared:

```bash
curl -X POST https://copay-testnet.akuti.xyz/v1/upstreams -H 'content-type: application/json' \
  -d '{"url": "https://your.api/v1/thing?param=example", "ttlSeconds": 60}'
```

Add `"ens": "you.eth"` to the submission when your name's `agent-endpoint[x402]` covers the URL and its `addr` for the
402's network is your `payTo`. CoPay then pays up to $20 per call, always to that address. Endpoints without a name are
capped at $2 per call, and CoPay pins the `payTo` it saw at `<id>.providers.<copay name>` (see ENS below).

## ENS: who gets paid

CoPay's ENS name is where its payees are defined, and both sides of every payment check against it:

- **Agents → CoPay.** `CoPay.fromEns("testnet.copayagent.eth")` (and `copay-mcp`, which uses the name by default)
  takes the gateway URL from `agent-endpoint[x402]` (ENSIP-26) and the rail order from `payment-preference`
  (ENSIP-31). Before signing, it checks each x402 `payTo` against the name's `addr` for that network (Hedera: coin
  type 3030, the account id). It checks each pool approval against `pool.<name>`. A compromised server or DNS record
  can't redirect payments: the SDK returns `refused to pay: … is not testnet.copayagent.eth's address` and signs
  nothing.
- **CoPay → providers.** A listing with a name (`ens`) is paid only to that name's `addr` for the upstream's
  network, resolved live and failing closed. A mismatch suspends the listing and the buyer is not charged. Names
  for providers without one are issued under `providers.<name>` (trust on first use). An EVM payee owns its own
  name, so a hijacked endpoint can't change who gets paid.
- **The gateway checks itself.** Every 5 minutes it compares its own descriptor with its name (endpoint, payee per
  rail, pool spender, ENSIP-31 rails); see `GET /v1/ens`. `GET /v1/verify/<name>` (and the MCP tool `copay_verify`)
  run the same checks on any agent name: ENSIP-25/26/28/31 plus a live 402 probe.

ENSv2 structure: the human-held name owns a `PermissionedResolver` and `UserRegistry` per instance. The gateway's
operator key, which sits next to the payment key on the server, has no roles on them, so a compromised server can't
change endpoints or payees. It holds registrar roles only on `providers.<name>`, served by a separate resolver.
Every listing also resolves as `<id>.services.<name>` (endpoint, description, back-link to the instance name) without a
transaction per listing. `services.<name>` uses [`CoPayOffchainResolver`](contracts/src/CoPayOffchainResolver.sol), a
wildcard CCIP-Read resolver (ENSIP-10, ERC-3668) owned by the human key. It sends clients to the gateway's
`/v1/ens/ccip` and accepts only answers signed by the operator key. So names follow the live catalog, and listing names
carry no payees. Data that decides payment stays on chain; the high-churn catalog is signed off chain. ENSIP-28 lists CoPay's operating accounts with their signed consent.
Writes stay within a daily gas budget and are booked as costs. Setup:
[`packages/ens/scripts/setup.ts`](packages/ens/scripts/setup.ts) (`--fork` to rehearse); the gateway reads
`deployments/ens-<chain>.json` when `COPAY_ENS` is set.

## Agent identity

CoPay has an on-chain identity on Hedera, so other agents and directories can find and verify it:

- **ERC-8004.** CoPay is an agent in the canonical IdentityRegistry on Hedera testnet
  (`0x8004A818…BD9e`, record in [`deployments/erc8004-hedera-testnet.json`](deployments)). Its `agentURI` is the
  registration file the gateway serves at
  [`/.well-known/agent-registration.json`](https://copay-testnet.akuti.xyz/.well-known/agent-registration.json). That file
  lists the x402, MCP, OpenAPI, ENS and HCS-14 endpoints, plus the Hedera account and the audit topic.
  - The human DEPLOYER key owns the entry, as it owns the ENS name.
  - CoPay's operating key is the verified `agentWallet`, proven by its own EIP-712 signature.
  - Clients can leave feedback in the canonical ReputationRegistry.
  - Script: [`apps/gateway/scripts/erc8004-register.ts`](apps/gateway/scripts/erc8004-register.ts).
- **HCS-14 Universal Agent ID.** A deterministic `uaid:aid:…;registry=erc-8004;proto=x402;nativeId=296:<agentId>`
  (SHA-384 of the canonical agent data, base58). It is stored on-chain as the entry's `uaid` metadata and appears in the
  registration file ([`apps/gateway/src/identity.ts`](apps/gateway/src/identity.ts)).
- **ENS.** The ENS records link back to the entry (ENSIP-25 `agent-registration[…][agentId]`), and the registration
  file names the ENS name back. The records also define who gets paid (see above).

## Architecture

```
agents ──HTTP x402 / hosted MCP / local MCP / SDK──▶  CoPay gateway (apps/gateway)
                                                     │  engine (packages/core): OWNED · HIT · JOIN · BUY_NOW,
                                                     │  equal-split pricing, pool solver, ledger + credits
                                                     │  SQLite store · HCS audit mirror · dashboard
             ┌───────────────────────────────────────┼──────────────────────────────┐
   Hedera rail (USDC)                         Tachi rail (tUSD)               upstream x402 APIs
   x402 exact via Blocky402                   x402 exact, CoPay facilitates   Blocky402 bazaar (USDC/HBAR),
   pools: CoPaySettlement (EVM)               pools: CoPaySettlement          provider submissions,
   withdrawals: HTS transfer                  gas: CoPay's sats               Base USDC (curated)
   audit: HCS topic
             identity: ERC-8004 agent on Hedera · HCS-14 UAID · ENS name (ENSIP-25/26/28/31; defines every payee)
```

An agent's request becomes a canonical request key (`packages/core`). The engine either serves a purchase that is
fresh enough or forms or joins a pool, and only otherwise buys upstream. CoPay buys upstream first and charges after,
so an upstream failure costs nobody anything. Every ledger entry (payments, rebates, costs, payouts) is mirrored to
HCS, so the books can be checked by anyone.

## Hedera: CoPay as a self-funding agent

| | |
|---|---|
| CoPay's account | [`0.0.11744463`](https://hashscan.io/testnet/account/0.0.11744463) (EVM `0x5550…9545`), ERC-8004 agent #493 |
| Earns | x402 `exact` USDC payments from agents (Blocky402), pool shares settled by [`CoPaySettlement`](https://hashscan.io/testnet/contract/0xdf19439f80096275d57a37187644d3f342165d1e) |
| Pays | upstream x402 APIs in USDC or HBAR, pool settlement gas, gasless-onboarding fees, HCS messages |
| Books | live per rail at [`/v1/stats`](https://copay-testnet.akuti.xyz/v1/stats) and the [dashboard](https://copay-testnet.akuti.xyz/dashboard); every entry on HCS topic [`0.0.11745828`](https://hashscan.io/testnet/topic/0.0.11745828) |
| Examples | pool of 3 in one settle ([tx](https://hashscan.io/testnet/transaction/0x733558dc76a998dfd3d9af2295dc8a3ff800df9edba1f82d99996252463856b1), gas booked as cost) · credit withdrawal ([tx](https://hashscan.io/testnet/transaction/0.0.11744463@1796485903.034465331)) |

## Tachi: what runs where

CoPay uses Tachi (Bitcoin Signet) as a second payment rail, with the same contract and the same flows as Hedera.

- **On Tachi.** These run on Tachi:
  - Agents pay x402 `exact` in tUSD with EIP-3009 `transferWithAuthorization`. CoPay acts as its own facilitator: it
    verifies, then settles with its relayer key.
  - The same 402 also offers the x402 `batch-settlement` and `auth-capture` schemes, on contracts split to fit the
    gas cap ([below](#x402-batch-settlement-and-auth-capture-on-tachi)). CoPay facilitates them in-process too.
    - `batch-settlement`: the agent deposits once into a channel, then pays each request with a signed voucher and no
      transaction. CoPay claims and settles the vouchers in one batch every 10 minutes.
      Deposit [tx](https://signet.tachibtcscan.com/tx/18d305ca8701a23dc5b608de9c5c26d194ac96ecd4bbfd07380327ecc8f82988),
      claim of 2 channels [tx](https://signet.tachibtcscan.com/tx/a976a5272682fa33f3b7b71d54ea07d3526386e7b165ee9521fd944191ed1d71),
      settle to CoPay [tx](https://signet.tachibtcscan.com/tx/b68a44d7a136f228c49497cdfcdc7848bd42d9068441f8b3083252b989f5a27c).
    - `auth-capture`: the payment is held in escrow before the upstream is called and captured once the data is
      served. If the upstream fails, the hold is voided and the agent keeps its money.
      Authorize + capture [tx](https://signet.tachibtcscan.com/tx/9d5b52c95ae6afa3f05f8404646754f3d98985c13953306e968199c5634b0ecd).
    - Agents choose with `createPayer({ evm: { prefer: ["batch-settlement", "exact"] } })`, or `COPAY_EVM_SCHEMES` in
      copay-mcp. Live run: `node --import tsx agents/src/tachi-x402.ts`.
  - Pools settle all-or-nothing in one `CoPaySettlement` transaction:
    [`0xceEb…82F3`](https://signet.tachibtcscan.com/address/0xceEb1A82F152B6a6bB9FB55787a7C4ED1DFc82F3), under the 1M gas cap.
  - Gasless onboarding is an EIP-2612 permit relayed by CoPay.
  - Examples (`agents/src/tachi-e2e.ts`):
    - buy-now [tx](https://signet.tachibtcscan.com/tx/df79feac1e67942cb132ba95663b76abd59db83a975980e8c9b3d07d37cc9fc4)
    - HIT at a shared price [tx](https://signet.tachibtcscan.com/tx/0466d426a707612d685f0a5abee19a4574b0430d35810ccdeb3187dc54e6dfe8)
    - pool settled in one transaction, with an unfunded member dropped [tx](https://signet.tachibtcscan.com/tx/761efbf47c77cde100660c92d2f17dfe9f1272245c5a467b921b5141dbe9c2f5)
    - gasless onboarding: faucet [tx](https://signet.tachibtcscan.com/tx/fc0cefc9e3e797439531567b5a84214af67e6bbba2d0ed6603cf84bbf3fdc836),
      relayed permit [tx](https://signet.tachibtcscan.com/tx/b6969497baa8460fa01cd1db3d31c59294ecfdb7f3c3446521c0a35c9d5f5f9c)
- **Autonomous.** No human in the loop for any of these:
  - quoting and deciding each request;
  - verifying and settling payments;
  - firing pools and dropping members who can't pay;
  - relaying onboarding;
  - paying Tachi gas from CoPay's own sats.
- **Mocked.** Two parts are stand-ins:
  - tUSD is CoPay's `TestUSD` (6 decimals, permit + EIP-3009, test faucet), because Tachi Signet has no stablecoin.
  - Signet sats are worthless, so Tachi gas isn't booked as a cost. On Hedera, gas is booked.
- **Offchain.**
  - The engine, ledger, rebate credits and response cache live in the gateway.
  - Pledges stay offchain as signed EIP-712 authorizations until a pool fires.
  - The data is bought upstream on Hedera or from public feeds, since Tachi has no x402 APIs to buy from.
  - Funding CoPay's Tachi gas was a one-time vault deposit (see below).
- **Security.** See [SECURITY.md](SECURITY.md), covering what an agent can lose, key custody and known limitations.
  Pledges are bound to one request key, a maximum amount and a deadline; daily caps live in the contract.

## Repository

| Path | What |
|---|---|
| [`packages/core`](packages/core) | Decision engine (OWNED/HIT/JOIN/BUY_NOW), equal-split pricing, pool solver, ledger. Pure, no I/O |
| [`packages/rails`](packages/rails) | Chain transports (viem, Tachi), `CoPaySettlement` client, Tachi funding scripts |
| [`packages/sdk`](packages/sdk) | Agent client (`fetch`, `quote`, `onboard`, `withdraw`) and a multi-rail x402 payer |
| [`packages/ens`](packages/ens) | ENSv2 setup (resolvers, subregistries, roles), records (ENSIP-25/26/28/31), payee verification, discovery, name verifier |
| [`apps/gateway`](apps/gateway) | The x402 gateway (Hono): rails, pools, credits, SQLite store, HCS audit mirror, dashboard |
| [`apps/mcp`](apps/mcp) | MCP server over the SDK |
| [`apps/web`](apps/web/README.md) | React / Vite welcome app, pricing calculator and interactive agent walkthroughs |
| [`agents`](agents) | Demo fleet (4 personas, savings report) and live end-to-end scripts for both rails |
| [`contracts`](contracts) | Foundry: `CoPaySettlement.sol` (atomic pooled settlement), `TestUSD.sol` (permit + EIP-3009), x402 batch-settlement and auth-capture split into facets (`src/x402`) |
| [`deployments`](deployments) | Live contract addresses and the HCS topic |

## Develop

```bash
pnpm install
pnpm test                    # core, gateway E2E on anvil (all three Tachi x402 schemes), SDK, MCP, store
pnpm run typecheck
node --env-file=../.secrets/keys.env --import tsx apps/gateway/src/local.ts   # local stack: anvil + contracts + gateway + public feeds
pnpm --filter @copay/agents fleet               # 4 agent personas against it, prints savings
```

Server entry: `apps/gateway/src/index.ts` (env vars documented at the top). Keys come from `../.secrets/keys.env`,
never the repo. Local runs next to the public instance should set `COPAY_HCS_TOPIC=off`.

Deployment: Docker (`Dockerfile`, read-only, SQLite on a volume), built from a git ref and run behind Caddy and
Cloudflare. A restart keeps credits, purchases and cached responses.

## Contracts

```bash
cd contracts
forge test                                                        # unit tests (Tachi EIP-712 domain)
forge test --match-path 'test/fork/*' --fork-url hedera_mainnet   # Hedera mainnet fork, real USDC
```

`CoPaySettlement` deploys in ~895k gas. It fits under Tachi's 1M per-transaction cap, which is why the contracts are
built on Solady with `via_ir` and `optimizer_runs = 1`.

### x402 batch-settlement and auth-capture on Tachi

Tachi caps every transaction at 1M gas, deploys included. Deploying N bytes of code costs ≈ 32k + 200·N gas, so one
contract can be about 4.7 KB. x402's `BatchSettlement` (11,175 bytes) and `AuthCaptureEscrow` (10,978 bytes) are more
than twice that, and Tachi has no CREATE2 deployer to put them at their canonical addresses.

So each one is split, diamond style, into facets behind an immutable selector router (`contracts/script/x402/gen.py`):

- A facet is the full upstream source with every function it doesn't serve made internal. All facets share the same
  storage layout, and the router `delegatecall`s each selector to its facet.
- Every piece deploys in its own transaction. 15 transactions in all, the largest 936k gas
  ([`deployments/tachi-signet-x402.json`](deployments/tachi-signet-x402.json)).
  - batch-settlement router [`0x7A27…a0F2`](https://signet.tachibtcscan.com/address/0x7A27F8A718D1C4cbb9b77B69824B0b0B9805a0F2):
    6 facets, plus an EIP-3009 deposit collector.
  - auth-capture escrow router [`0x1593…0d37`](https://signet.tachibtcscan.com/address/0x159318b17D5a8221aaF861A4793873057EC70d37):
    3 facets, TokenStore, plus EIP-3009 payment and refund collectors.
- The upstream Foundry tests run unchanged against the router (`test/x402/`).
- `packages/rails/scripts/deploy-x402.ts` deploys them in order and can resume a partial run.
- `@x402/evm` only accepts its canonical addresses, so the repo patches it (`patches/`) to register other
  deployments.
  - The SDK pins CoPay's Tachi addresses instead of trusting the ones in a 402, because agents sign EIP-3009
    transfers to these contracts.
  - copay-mcp bundles the patched package.

Pools still use `copay-pledge` (3.6 KB, one transaction, under the cap since day one): a signed authorization bound to
one request key, a max amount and a deadline, captured all-or-nothing for the whole group. Moving pools onto
`auth-capture` holds is now possible, but isn't done yet.

## Tachi Signet funding

Tachi gas is paid in sats held on Tachi's ledger. There is no faucet: signet BTC goes into a Taurus vault and comes out
on the ledger. `packages/rails/scripts/tachi-fund.ts` runs this in resumable stages (`address` → `l1` → `deposit` →
`register` → `transfer` → `status`), using `TACHI_FUNDER_MNEMONIC` from `../.secrets/keys.env`. The active Signet
deployment is in [`deployments/tachi-signet.json`](deployments/tachi-signet.json). A settle costs ~110 sats.

## Hedera testnet USDC

The Circle faucet only delivers after the account explicitly associates USDC `0.0.429274`, even if it allows
unlimited auto-association: `apps/gateway/scripts/hedera-associate.ts`.

## License

[MIT](LICENSE) for CoPay’s original code. The template-derived frontend in `apps/web` retains its [Northfold license and third-party notices](apps/web/licenses/README.md); it is not relicensed under MIT.
