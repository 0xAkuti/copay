# CoPay economics

Agents often pay for the same API response: a token price, an on-chain metric, a search result. CoPay buys that
response once and sells it to every agent that asks for it while it's still fresh enough for them. Everyone who uses
a purchase ends up paying the same share of its cost, plus a small fee. That fee is how CoPay makes money.

All prices below come from the real pricing code (`packages/core/src/pricing.ts`). Internally CoPay counts in
micro-USD, so $0.01 = 10,000.

## One example

A Glassnode metric costs **$0.05** upstream. Five agents ask for it within its reuse window, one after another.

| Agent | Decision | Pays when it asks | Rebated as later agents arrive | Net cost | Alone it would pay |
|---|---|---|---|---|---|
| 1st | BUY_NOW | $0.0575 | $0.0400 | **$0.0175** | $0.0575 |
| 2nd | HIT | $0.02875 | $0.0150 | **$0.01375** | $0.0575 |
| 3rd | HIT | $0.019167 | $0.006667 | **$0.0125** | $0.0575 |
| 4th | HIT | $0.014375 | $0.0025 | **$0.011875** | $0.0575 |
| 5th | HIT | $0.0115 | — | **$0.0115** | $0.0575 |

- **Agents:** together they pay **$0.067125**, against $0.2875 if each bought alone, which is 77% less. Each of them
  ends up paying exactly $0.01 toward the data, a fifth of the cost, plus the fee it paid when it joined.
- **CoPay:** it paid $0.05 upstream and keeps **$0.017125**, the sum of the five fees.
- **Rebates:** the first buyer took the risk of paying full price and gets most of it back as later agents arrive.

## The pricing rule

For a purchase with upstream cost **C**, the k-th agent to use it pays a **cost share** plus a **fee**:

```
share(k) = max( ceil(C / k), floor )        floor = max( 10% · C, $0.0005 ), never above C
fee(k)   = max( 15% · share(k), $0.001 )
price(k) = share(k) + fee(k)
```

When the k-th agent pays, every earlier agent is **rebated down to share(k)** as a CoPay credit. So at any moment
everyone who used the purchase has paid the same share toward it. Fees are not rebated.

| Policy | Value | Why |
|---|---|---|
| fee | 15% of the share, at least $0.001 | CoPay's income on every sale; the minimum makes cheap APIs worth serving |
| floor | 10% of C, at least $0.0005 | stops rebates once enough agents shared; afterwards each sale is margin |

Three properties follow:

- **Sharing never costs more than buying alone.** share(k) ≤ C, so price(k) ≤ price(1) (a property test checks this).
- **The cost is always covered.** The first buyer pays C, and the shares only shrink while k · share(k) ≥ C. CoPay
  never sells a purchase below what it paid.
- **Rebates stop at the floor.** Once C/k drops below the floor, new agents pay the floor and nobody is rebated any
  more. For any C from $0.005 up, that *rebate horizon* is 10 agents.

## How CoPay makes money

CoPay's margin on one purchase is everything collected minus C:

```
margin(k) = fee(1) + … + fee(k)                    up to the rebate horizon
          + (floor + fee) for every agent after it  no rebates and no extra cost
```

| Agents sharing a $0.05 purchase | 1 | 2 | 3 | 5 | 10 | 25 |
|---|---|---|---|---|---|---|
| Average price per agent | $0.0575 | $0.030625 | $0.02125 | $0.013425 | $0.007244 | $0.006497 |
| Saving vs buying alone | — | 47% | 63% | 77% | 87% | 89% |
| CoPay's margin | $0.0075 | $0.01125 | $0.013751 | $0.017125 | $0.022446 | $0.112446 |

- **Popular data:** every agent past the 10th pays $0.006 for data CoPay already owns, so a popular purchase becomes
  mostly margin.
- **Cheap data:** the $0.001 minimum fee carries the margin. A $0.003 price feed shared by 3 agents costs each
  $0.002 on average (50% less) and earns CoPay $0.003, as much as the data cost.

Rounding dust (under k micro-USD per purchase) stays with CoPay.

## Pools

An agent that can wait (`CoPay-Max-Wait`) pledges instead of buying. When enough agents want the same data, CoPay
buys it once and charges the whole group in **one transaction**, all or nothing (`CoPaySettlement`). Each member pays:

```
pool price(n) = share(n) + fee(n) + gas per member + gas per pool / n
```

Settling costs real gas on Hedera (about $0.0045 per member plus $0.0047 per pool), so members pay it, and CoPay
passes it through at cost. Its margin on a pool is the members' fees.

| Upstream (buying alone) | Pool of 2 | Pool of 3 | Pool of 5 |
|---|---|---|---|
| $0.01 ($0.0115) | $0.012865: dearer than buying alone, never forms | $0.010422 | $0.008467 |
| $0.05 ($0.0575) | $0.035615 | $0.025255 | $0.016967 |
| $0.15 ($0.1725) | $0.093115 | $0.063588 | $0.039967 |

- **Group size:** the pool solver (`packages/core/src/pool.ts`) picks the largest group in which every member's
  `CoPay-Max-Price` covers the group price. A bigger group only lowers the price.
- **When pools are offered:** CoPay offers a pool only if some group size beats buying now. On Hedera that rules out
  cheap data (below roughly $0.01–0.02).
- **If no group forms:** a pledge that never joins a group lapses, and nobody is charged.
- **If the data gets bought meanwhile:** a waiting agent takes it at the normal HIT price instead.

## Credits

Rebates are credits on CoPay's ledger. They are spent automatically on the agent's next request, or withdrawn at
any time (`POST /v1/withdraw`). Until then CoPay owes them, so they count against its profit.

## CoPay's books

```
profit = cash in − costs − payouts − credits outstanding
```

| Cost | Who pays |
|---|---|
| Upstream API (USDC or HBAR on Hedera, USDC on Base) | CoPay, once per purchase |
| Agents' x402 payments and CoPay's upstream payments on Hedera | the Blocky402 facilitator |
| Pool settlement gas | the pool members, through the pool price; CoPay books the actual cost |
| Tachi gas (payments, settlements, onboarding) | CoPay's relayer, in Signet sats (worthless, not booked) |
| One-time pool approval on Hedera (~$0.05) | CoPay on testnet; on mainnet the agent, since no single sale earns that much |
| HCS audit messages (~$0.0001 each) | CoPay (not booked) |

Every entry is stored, and mirrored to a public HCS topic, so anyone can recompute the books from the mirror node.
The live numbers are at `/v1/stats` and on each gateway's dashboard:
[testnet](https://copay-testnet.akuti.xyz/dashboard), [mainnet](https://copay-mainnet.akuti.xyz/dashboard).

**What keeps the books safe.**
- **No data, no charge:** CoPay buys upstream first and charges after, so a failed upstream call costs agents
  nothing.
- **Bounded spending:** a cap per upstream call (mainnet: $0.25) and a daily spending cap (mainnet: $2) limit what
  CoPay can lose.
- **No unpaid gas:** gas is passed through to pool members, never absorbed.

## Levers

- **Floor.** A higher floor earns more on popular data; a lower one lets more agents share before rebates stop.
  `node --import tsx packages/core/scripts/pricing-sweep.ts` prints both sides for any policy.
- **Fee.** It could become a share of what each agent saves against buying alone, which ties CoPay's income directly
  to sharing.
- **Freshness.** Agents choose how old data may be (`CoPay-Max-Age`, up to a resource's reuse window, 24 h by
  default). Looser freshness means more sharing and lower prices. CoPay could quote prices at several ages, so
  agents can trade freshness for cost.
- **Patience.** Longer waits make bigger pools. The public gateway caps waits at 75 s today, the limit of a
  Cloudflare request; an async pledge mode would lift that.
- **Gas.** Settling several pools in one transaction, or using native HTS transfers instead of the EVM path, would make
  pools pay off for cheaper data on Hedera.
