# CoPay economics

CoPay buys an API response once and sells it to every agent that can use it. Agents pay less than buying alone; CoPay
earns a fee on every sale plus the margin on popular responses. All amounts are in micro-USD internally
(`packages/core/src/units.ts`), so $0.01 = 10,000.

## Pricing rule

Policy (`packages/core/src/pricing.ts`, `DEFAULT_POLICY`):

| Parameter | Value | Meaning |
|---|---|---|
| `feeBps` | 1500 | fee = 15% of the agent's cost share… |
| `feeMin` | $0.001 | …but at least $0.001 per sale |
| `priceFloor` | $0.002 | the smallest cost share anyone pays |

**Equal split.** When the k-th agent consumes a purchase of upstream cost C, it pays `ceil(C/k)` toward the cost plus
the fee, and every earlier consumer is rebated down to `ceil(C/k)` as a credit. At any moment everyone who consumed the
purchase has paid the same share. Rounding dust (< k micro-USD) stays with CoPay.

**Price floor.** Once `ceil(C/k)` would fall below the floor, newcomers pay the floor and nobody is rebated any more.
Past this *rebate horizon* every sale is margin. The horizon is `ceil(C / (floor − 1)) − 1` consumers.

**Pools.** n agents that buy together each pay `max(ceil(C/n), floor)` + fee, in one atomic transaction. The pool solver
(`packages/core/src/pool.ts`) picks the largest group whose every member's `maxPrice` covers the group price; a larger
group only lowers the price, so that is also the cheapest group for everyone in it. Pools fire when full (64) or 3 s
before the earliest member's deadline. A pledge that never finds a feasible group lapses and is never charged.

**Credits.** Rebates are credits on CoPay's ledger. They are spent automatically on the agent's next signed request and,
can be withdrawn at any time (`POST /v1/withdraw`): on Tachi through the settlement contract, on Hedera as a plain
USDC transfer from CoPay's account.

## Worked examples

Upstream cost **$0.01** (rebate horizon: 5 consumers):

| k-th consumer (HIT) | Cost share | Fee | Pays | Rebate to each earlier consumer |
|---|---|---|---|---|
| 1 (BUY_NOW) | $0.0100 | $0.0015 | **$0.0115** | — |
| 2 | $0.0050 | $0.0010 | **$0.0060** | first buyer: $0.005 |
| 3 | $0.003334 | $0.0010 | **$0.004334** | $0.001666 each |
| 4 | $0.0025 | $0.0010 | **$0.0035** | $0.000834 each |
| 5 | $0.0020 | $0.0010 | **$0.0030** | $0.0005 each |
| 6+ | $0.0020 (floor) | $0.0010 | **$0.0030** | none: margin |

With 10 consumers in total: agents pay $0.0305 together (average $0.00305 each, **−73%** vs $0.0115 alone).
CoPay pays $0.01 upstream and keeps $0.0205: $0.0105 in fees and $0.01 of floor margin from consumers 6–10.

The same $0.01 bought by a **pool** of n agents: n = 2 → $0.006 each, n = 3 → $0.004334, n ≥ 5 → $0.003.

Upstream cost **$0.05**: buy-now $0.0575, a pool of 2 pays $0.02875 each, 10 pay $0.006 each (horizon: 25 consumers).

Upstream cost **$0.0032** (the usevouch price feed on Hedera testnet): the share is below the floor from the second
consumer on, so the buyer pays $0.0042, every later consumer $0.003, and nobody is rebated. In the live run 3 agents
paid $0.0102 for one $0.0032 purchase: **$0.007 profit**, and agents 2 and 3 saved 29% each.

## Measured

| Run | Result |
|---|---|
| Demo fleet (`agents/src/fleet.ts`, 4 personas, local) | agents save **34–72%** vs buying alone; CoPay profit ≈ **25% of upstream spend** |
| Live Hedera testnet (`agents/src/hedera-e2e.ts`) | $0.0032 upstream → $0.0102 collected from 3 agents, $0.007 profit |
| Live Hedera pool (`agents/src/hedera-pool.ts`) | 3 agents onboard gaslessly, then a pool of 3 settles in one transaction over testnet USDC: $0.007667 each for a $0.02 purchase (buy-now: $0.023) |
| Live Tachi Signet (`agents/src/tachi-e2e.ts`) | buy-now $0.0115, HIT $0.006, pool of 2 settled in one transaction, lapsed pool not charged |

The live P&L is at [`/v1/stats`](https://copay.akuti.xyz/v1/stats) and the [dashboard](https://copay.akuti.xyz/dashboard).

## CoPay's costs and books

Every money movement is a ledger entry (`packages/core/src/ledger.ts`), stored in SQLite and mirrored to the public HCS
topic, so the P&L below can be recomputed by anyone from the mirror node.

| Cost | Who pays | Size |
|---|---|---|
| Upstream API | CoPay, in USDC via x402 on Hedera | the listed price (capped by `BAZAAR_MAX_COST_USD`, default $0.25) |
| Hedera transaction fees (agent payments, upstream payments) | the Blocky402 facilitator | $0 to CoPay |
| HCS audit messages | CoPay | ≈ $0.0001 per message, batched up to 40 entries every 10 s |
| Tachi gas (EIP-3009 payments, pool settlements, gasless onboarding) | CoPay's relayer, in sats | ≈ 1 sat per 1k gas; a pool settlement ≈ 110 sats |
| Hedera pool settlements (`CoPaySettlement` via JSON-RPC) | CoPay, in HBAR | ≈ 215k gas for 3 members ≈ 0.41 HBAR ≈ $0.018 |
| Hedera gasless onboarding (USDC allowance, CoPay as fee payer) | CoPay, in HBAR | ≈ $0.05 per agent, once |

`profit = cash in − costs − payouts − outstanding credits`. Credits CoPay owes count against profit until spent or
withdrawn, so the number is never flattered by unpaid rebates.

**Signet caveat.** Signet sats have no value. On a mainnet Bitcoin L2, ~60–110 sats per transaction would exceed a
$0.003 sale, so per-request settlement would need a gas component in the fee or batching. Pools already amortize
it: one transaction settles every member.

## Levers and open questions

- **Floor vs fee for cheap upstreams.** With a $0.002 floor, upstreams under ~$0.004 never rebate, and the second
  consumer saves only ~29%. A lower floor (or a floor relative to C) shares more savings; a higher one earns more.
- **Fee as a share of savings.** The fee could be set to a fraction of what the agent saves vs buying alone, which keeps
  CoPay's incentive aligned with sharing.
- **Freshness.** Agents choose `maxAgeSeconds`. Looser freshness means more sharing, so CoPay can quote the price at
  several ages (`GET /v1/quote/:id`) and let agents trade freshness for cost.
- **Patience.** Pools are capped at 75 s publicly (Cloudflare's response timeout); an async pledge mode would allow
  longer waits and bigger pools.
