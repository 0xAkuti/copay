# CoPay security

What agents trust CoPay with, what limits their exposure, how CoPay's own keys and money are handled, and the known
limitations. Status: hackathon build on testnets.

## What an agent can lose

| Path | What the agent signs | Most it can be charged |
|---|---|---|
| BUY_NOW / HIT on Hedera | an x402 `exact` payment (HTS USDC transfer) via Blocky402 | the exact amount in the 402 offer it accepted |
| BUY_NOW / HIT on Tachi | an x402 `exact` EIP-3009 `transferWithAuthorization` | the exact amount it signed, once (nonce), before `validBefore` |
| JOIN (pool) | an EIP-712 `Authorization(key, maxAmount, deadline, nonce)` for `CoPaySettlement` | `maxAmount`, only for that request key, only before `deadline`, once |
| Onboarding (Tachi) | an EIP-2612 permit for `CoPaySettlement` | nothing by itself: the contract can only move funds with a matching `Authorization` |
| Onboarding (Hedera) | a USDC allowance for `CoPaySettlement` (HAPI, CoPay as fee payer) | the same. CoPay only co-signs an allowance of the agent's own USDC to the settlement contract, with a bounded fee |

On top of that:

- **Client-side caps.** The SDK refuses any offer above `maxPriceUsd`, and its x402 payer only pays assets on an
  explicit allow-list with `maxAmountPerPayment` (`packages/sdk/src/payers.ts`, default $1; MCP default $0.50).
- **On-chain daily cap.** Agents can set a per-day spending cap in `CoPaySettlement` (`setDailyCap`, or gaslessly
  `setDailyCapWithSig`) and revoke a signed authorization early (`invalidateNonce`).
- **All-or-nothing pools.** A pool settles only if every member's charge is valid and the total covers the cost;
  otherwise the whole transaction reverts and nobody is charged. Members who can't pay (balance or allowance) are dropped
  before settling and the pool is re-solved.
- **No data, no charge.** CoPay verifies the payment, buys upstream, and only then settles. If the upstream call fails
  the agent is not charged (`"charged": false`). A pledge whose pool never forms lapses uncharged.

**What agents do trust CoPay with:** credits (rebates) are a custodial balance on CoPay's ledger until spent or
withdrawn, and CoPay serves the upstream's response as received; it doesn't validate the data. Both are auditable:
every ledger entry is published on the HCS topic, and responses carry the purchase id and age.

## Agent authentication

Spending credits and withdrawing need an EIP-191 signature over `copay:v1:{timestamp}:{METHOD}:{path?query}` with a
±300 s window. A captured signature can be replayed only for the same request within that window (TLS protects it in
transit), and a withdrawal always pays the signer's own address.

## CoPay's keys

| Key | Holds | Where |
|---|---|---|
| COPAY (EVM/ECDSA) | Tachi relayer, treasury and settlement owner; Hedera account `0.0.11744463` (payTo, upstream payer, HCS operator) | server `.env` (mode 600), master copy in `.secrets/keys.env` outside the repo |
| DEPLOYER | contract deploys, ENS registration | `.secrets/keys.env` only, not on the server |
| Agent keys (ALICE/BOB/CAROL) | demo agents | `.secrets/keys.env` only |

Secrets never enter the repo or the Docker image (`.dockerignore` excludes env and key files; the image reads env at
runtime). The container runs as a non-root user on a read-only filesystem, reachable only through Caddy on its own
network, with loopback-only local ports.

**Spending limits on CoPay's side:** every upstream must be in the catalog (Blocky402 bazaar on the same network,
the curated Base catalog, provider submissions, or the built-in feeds), and each purchase is capped twice: by the
listing's own price (CoPay pays at most +25% over what it listed, so a provider can't quietly raise it) and per call
(`MAX_COST_USD`, default $2, for curated and provider-submitted endpoints; `BAZAAR_MAX_COST_USD`, default $0.25, for
listings imported automatically). `DAILY_SPEND_CAP_USD` bounds CoPay's own spending (upstreams + gas) over any 24 h:
past it, new purchases answer `503 daily_budget_reached` without charging anyone, while data already held is still sold.
Gasless onboarding is limited to one per address per 10 minutes and 30 per hour in total (`ONBOARD_MAX_PER_HOUR`), so
nobody can drain the relayer's gas. On Hedera (≈ $0.05 per approval) the agent must also hold at least 0.10 USDC.

**For mainnet** the single COPAY key should be split: a relayer key with only gas, a treasury that is not the hot
key (`setTreasury`), and an owner key kept offline (`setOwner`), so a server compromise exposes at most the gas balance
and unsettled fees. ENS records CoPay updates itself (`copay.pricing`, `copay.stats`) are delegated to the operator key
through the resolver's per-record roles; the operator cannot change the name's address or endpoints.

## Trusted services

| Service | Trusted for | If it misbehaves |
|---|---|---|
| Blocky402 facilitator | verifying and settling Hedera x402 payments, the bazaar catalog | payments fail (agents keep funds); a bad listing is bounded by the upstream cost cap |
| Upstream APIs | the data | CoPay resells what it got; it doesn't validate content |
| Tachi RPC / sequencer | Signet transactions | settlements fail or delay; pools are all-or-nothing |
| Hedera mirror node | resolving payers, reading the audit topic | quotes or audits delayed |
| Cloudflare + Caddy | TLS termination and proxying | standard web trust |

## Known limitations

- **Single instance.** One gateway process holds pools in memory. Pledges in flight are not persisted: on restart their
  requests fail and nothing is charged.
- **Settlement after upstream.** If an agent's payment fails to settle after CoPay already bought the data (e.g. it
  moved its funds in between), CoPay absorbs that upstream cost.
- **Credits are an IOU** until withdrawn (on-chain, any time, on both rails).
- **Upstream health.** An upstream that fails 3 times in a row is hidden and not bought for 30 minutes, then retried.
- **Response bodies** are stored in memory and SQLite until their TTL, with no size cap beyond the 60 s upstream
  timeout.
- **Testnet tokens.** Tachi uses CoPay's TestUSD with a public faucet; it has no value by design.
- **Not audited.** `CoPaySettlement` has unit and Hedera-fork tests but no external audit.

## Reporting

Open an issue or contact the team on ETHGlobal. Don't post exploit details publicly before a fix.
