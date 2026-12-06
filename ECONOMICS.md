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
| `floorBps` | 1000 | the smallest cost share anyone pays is 10% of the upstream cost C… |
| `priceFloor` | $0.0005 | …but at least $0.0005 (and never more than C) |

**Equal split.** When the k-th agent consumes a purchase of upstream cost C, it pays `ceil(C/k)` toward the cost plus
the fee, and every earlier consumer is rebated down to `ceil(C/k)` as a credit. At any moment everyone who consumed the
purchase has paid the same share. Rounding dust (< k micro-USD) stays with CoPay.

**Price floor.** Once `ceil(C/k)` would fall below the floor, newcomers pay the floor and nobody is rebated any more.
Past this *rebate horizon* every sale is margin. Because the floor is 10% of C, the horizon is 10 consumers for any
upstream from $0.005 up. Cheap upstreams rebate too, and popular expensive ones earn in proportion to their price.
The floor never exceeds C, so being served from a shared purchase never costs more than buying alone (a property test
checks this for random policies).

**Pools.** n agents that buy together each pay `max(ceil(C/n), floor)` + fee, in one atomic transaction. On rails where
settling costs CoPay real gas (Hedera: ≈ $0.0049 per settlement + $0.0048 per member, from the live gas price and HBAR
rate), each member also pays an equal share of it: `perMember + base/n`. That gas is passed through, never rebated.
The pool solver (`packages/core/src/pool.ts`) picks the largest group whose every member's `maxPrice` covers the group
price. A larger group only lowers the price, so that is also the cheapest group for everyone in it. Pools fire when
full or 3 s before the earliest member's deadline. A pledge that never finds a feasible group lapses and is never
charged. If no pool size could beat buying now (cheap upstreams on Hedera), CoPay doesn't offer one.

**Late pledges.** If the data gets bought while an agent waits in a pool, the agent takes that purchase at the HIT
price. On Hedera it pays that HIT through plain x402 `exact` (the facilitator pays the fee) instead of a one-charge
settlement, which would cost ~$0.009 of gas to earn a $0.001 fee. The SDK does this automatically.

**Credits.** Rebates are credits on CoPay's ledger. They are spent automatically on the agent's next signed request and
can be withdrawn at any time (`POST /v1/withdraw`): on Tachi through the settlement contract, on Hedera as a plain
USDC transfer from CoPay's account.

## Worked examples

Upstream cost **$0.01** (rebate horizon: 10 consumers):

| k-th consumer (HIT) | Cost share | Fee | Pays | Rebate to each earlier consumer |
|---|---|---|---|---|
| 1 (BUY_NOW) | $0.0100 | $0.0015 | **$0.0115** | — |
| 2 | $0.0050 | $0.0010 | **$0.0060** | first buyer: $0.005 |
| 3 | $0.003334 | $0.0010 | **$0.004334** | $0.001666 each |
| 5 | $0.0020 | $0.0010 | **$0.0030** | $0.0005 each |
| 10 | $0.0010 | $0.0010 | **$0.0020** | $0.000112 each |
| 11+ | $0.0010 (floor) | $0.0010 | **$0.0020** | none: margin |

With 10 consumers: agents pay $0.02 together (**−83%** vs $0.0115 each alone). CoPay keeps $0.01 in fees. From the
11th consumer on, CoPay earns $0.002 per sale.

Upstream cost **$0.0032** (the usevouch feed on Hedera testnet): buy-now $0.0042, the 2nd consumer $0.0026, the 3rd
$0.002067, and the first buyer is rebated each time. Three agents pay $0.0062 together (−51%) and CoPay keeps $0.003.
Under the old fixed $0.002 floor, nobody past the buyer was rebated and the 2nd and 3rd saved only 29%.

Pools on Hedera, gas included (buy-now in brackets):

| Upstream | pool of 2 | pool of 3 | pool of 5 | pool of 10 |
|---|---|---|---|---|
| $0.01 ($0.0115) | $0.01325: dearer than buying now, never forms | $0.010768 | $0.00878 | $0.00729 |
| $0.02 ($0.023) | $0.01875 | $0.014101 | $0.01078 | $0.00829 |
| $0.05 ($0.0575) | $0.036 | $0.025601 | $0.01728 | $0.01129 |

The full sweep over upstream cost and demand (`node --import tsx packages/core/scripts/pricing-sweep.ts`):

**Current policy**, k agents share one purchase (buy-now + HITs, average price after rebates, and CoPay's margin on the purchase):

| upstream C | buy-now | k = 1 | k = 2 | k = 3 | k = 5 | k = 10 | k = 25 |
|---|---|---|---|---|---|---|---|
| $0.001 | $0.002 | margin $0.001 | $0.0015 (−25%), margin $0.002 | $0.0015 (−25%), margin $0.0035 | $0.0015 (−25%), margin $0.0065 | $0.0015 (−25%), margin $0.014 | $0.0015 (−25%), margin $0.0365 |
| $0.003 | $0.004 | margin $0.001 | $0.0025 (−38%), margin $0.002 | $0.002 (−50%), margin $0.003 | $0.0016 (−60%), margin $0.005 | $0.0015 (−63%), margin $0.012 | $0.0015 (−63%), margin $0.0345 |
| $0.01 | $0.0115 | margin $0.0015 | $0.00625 (−46%), margin $0.0025 | $0.0045 (−61%), margin $0.003502 | $0.0031 (−73%), margin $0.0055 | $0.00205 (−82%), margin $0.0105 | $0.00202 (−82%), margin $0.0405 |
| $0.05 | $0.0575 | margin $0.0075 | $0.030625 (−47%), margin $0.01125 | $0.02125 (−63%), margin $0.013751 | $0.013425 (−77%), margin $0.017125 | $0.007244 (−87%), margin $0.022446 | $0.006497 (−89%), margin $0.112446 |
| $0.25 | $0.2875 | margin $0.0375 | $0.153125 (−47%), margin $0.05625 | $0.10625 (−63%), margin $0.068752 | $0.067125 (−77%), margin $0.085625 | $0.035983 (−87%), margin $0.109835 | $0.031643 (−89%), margin $0.541085 |


## Measured

| Run | Result |
|---|---|
| Demo fleet (`agents/src/fleet.ts`, 4 personas, local, previous policy) | agents save **34–72%** vs buying alone; CoPay profit ≈ **25% of upstream spend** |
| Fleet on copay-testnet.akuti.xyz, Hedera, current policy (8 rounds, 3 agents) | agents save **24–70%**; CoPay +$0.0165 on $0.08 upstream (≈ 21%), no settlement gas (late pledges paid as x402 HITs) |
| Same fleet before the late-pledge fix | each late pledge settled alone (~$0.009 gas): CoPay **−$0.021** on the run. That is what led to the fix |
| Fleet on copay-testnet.akuti.xyz, Tachi (6 rounds, 4 agents) | agents save **9–68%** (the latency-sensitive buyer least) |
| Live Hedera testnet (`agents/src/hedera-e2e.ts`) | $0.0032 upstream → $0.0102 collected from 3 agents, $0.007 profit |
| Live Hedera pool (`agents/src/hedera-pool.ts`, before gas pricing) | 3 agents onboard gaslessly, then a pool of 3 settles in one transaction over testnet USDC: $0.007667 each for a $0.02 purchase (buy-now: $0.023). The settlement cost CoPay $0.018 of gas, now priced in: $0.014101 each |
| Live Tachi Signet (`agents/src/tachi-e2e.ts`) | buy-now $0.0115, HIT $0.006, pool of 2 settled in one transaction, lapsed pool not charged |
| Mainnet, three agents (`agents/src/mainnet-fleet.ts`, real USDC) | buy, shares, pools of 2–3 and solo buys on $0.003–$0.0725 APIs: cash in $1.33, upstream $1.01, gas $0.22, profit **+$0.062**. Three approvals CoPay paid ($0.05 each) had put it at −$0.13, which is why mainnet agents now pay their own |

The live P&L is at `/v1/stats` and the dashboard of each gateway: [testnet](https://copay-testnet.akuti.xyz/dashboard),
[mainnet](https://copay-mainnet.akuti.xyz/dashboard).

## CoPay's costs and books

Every money movement is a ledger entry (`packages/core/src/ledger.ts`), stored in SQLite and mirrored to the public HCS
topic, so the P&L below can be recomputed by anyone from the mirror node.

| Cost | Who pays | Size |
|---|---|---|
| Upstream API | CoPay, via x402: USDC or HBAR on Hedera, USDC on Base | the listed price (≤ $2 for curated or submitted endpoints, ≤ $20 when the provider's ENS name vouches for it, ≤ $0.25 for auto-imported ones; mainnet: ≤ $0.25 and $2 a day) |
| Hedera transaction fees (agent payments, upstream payments) | the Blocky402 facilitator | $0 to CoPay |
| HCS audit messages | CoPay | ≈ $0.0001 per message, batched up to 40 entries every 10 s (not booked: below the ledger's resolution per entry) |
| Tachi gas (EIP-3009 payments, pool settlements, gasless onboarding) | CoPay's relayer, in sats | ≈ 1 sat per 1k gas; a pool settlement ≈ 110 sats |
| Hedera pool settlements (`CoPaySettlement` via JSON-RPC) | the pool members (priced in); CoPay books the actual cost | ≈ 55k + 53.5k gas per member; 3 members = 0.41 HBAR ≈ $0.018 |
| Hedera onboarding (USDC allowance for pools) | testnet: CoPay, booked as gas, for agents holding ≥ $0.10 USDC; mainnet: the agent (`ONBOARD_SPONSOR=never`) | ≈ $0.05 per agent, once. CoPay earns at most ~$0.02 per buyer on today's mainnet catalog, so it can't recoup the fee from one request |

`profit = cash in − costs − payouts − outstanding credits`. Credits CoPay owes count against profit until spent or
withdrawn, so the number is never flattered by unpaid rebates.

**Signet caveat.** Signet sats have no value. On a mainnet Bitcoin L2, ~60–110 sats per transaction would exceed a
$0.003 sale, so per-request settlement would need a gas component in the fee or batching. Pools already amortize
it: one transaction settles every member.

## Levers and open questions

- **Floor level.** 10% of C shares savings with up to 10 consumers and makes popular data margin after that. A higher
  `floorBps` earns more per popular response; a lower one shares more. `pricing-sweep.ts` shows both sides.
- **Hedera gas.** Pools there pay ~$0.005 per member in gas, so they only pay off from about $0.01 upstream with 3+
  members (on mainnet, measured: from about $0.02). Settling several pools in one transaction, or HTS-native transfers instead of the EVM path, would lower it.
- **Fee as a share of savings.** The fee could be set to a fraction of what the agent saves vs buying alone, which keeps
  CoPay's incentive aligned with sharing.
- **Freshness.** Agents choose `maxAgeSeconds`, anywhere up to a resource's reuse window (24 h by default,
  `MAX_REUSE_HOURS`; shorter only where a submission or curated listing sets `ttlSeconds`). The per-kind values (30 s for
  prices, 5 min for signals, 1 h for inference) are only the default for agents that don't say. Looser freshness means
  more sharing; CoPay could next quote the price at several ages (`GET /v1/quote/:id`) so agents can trade freshness for cost.
- **Patience.** Pools are capped at 75 s publicly (Cloudflare's response timeout); an async pledge mode would allow
  longer waits and bigger pools.
