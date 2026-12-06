# CoPay × Hedera: Most Profitable Agent

CoPay is an agent with its own Hedera account. It **earns** a fee on every API response it sells to other agents and
**spends** on the upstream APIs, gas and onboarding fees it needs to serve them. Each ledger entry is mirrored to an
HCS topic, so anyone can audit its profit and loss.

## Checklist

| Requirement | Where |
|---|---|
| Own Hedera account that earns and spends | mainnet [`0.0.10979237`](https://hashscan.io/mainnet/account/0.0.10979237) · testnet [`0.0.11744463`](https://hashscan.io/testnet/account/0.0.11744463) |
| Revenue and cost ledger on HashScan | HCS topics: mainnet [`0.0.10979240`](https://hashscan.io/mainnet/topic/0.0.10979240) · testnet [`0.0.11745828`](https://hashscan.io/testnet/topic/0.0.11745828); totals at [`/v1/stats`](https://copay-mainnet.akuti.xyz/v1/stats) |
| Revenue from other agents | open to any x402 client (plain HTTP, hosted MCP, `copay-mcp`, SDK); listed on the Blocky402 bazaar, the MCP registry and ERC-8004 |
| Mainnet, real revenue | [copay-mainnet.akuti.xyz](https://copay-mainnet.akuti.xyz): Hedera USDC, live since 2026-12-06 |
| Ledger on HCS | every payment, rebate, cost and payout ([`apps/gateway/src/hcs.ts`](../apps/gateway/src/hcs.ts)) |
| Discoverable | Blocky402 bazaar (10 CoPay listings), [MCP registry](https://registry.modelcontextprotocol.io/v0.1/servers?search=xyz.akuti.copay/copay-mcp), [`agent-registration.json`](https://copay-testnet.akuti.xyz/.well-known/agent-registration.json), ENS `copayagent.eth` |
| ERC-8004 / HCS-14 identity | agent **#493** in the IdentityRegistry on Hedera testnet ([record](../deployments/erc8004-hedera-testnet.json)) with HCS-14 UAID as on-chain metadata ([`identity.ts`](../apps/gateway/src/identity.ts)) |
| README: setup, architecture, economics | [README](../README.md), [ECONOMICS.md](../ECONOMICS.md) |

## How it makes money

- **Revenue.** Each response sells for the agents' equal share of the upstream cost plus a fixed fee. Agents pay
  with x402 `exact` in USDC, through the Blocky402 facilitator
  ([`HederaExactRail`](../apps/gateway/src/payments.ts)).
  - Pools of agents settle in one `CoPaySettlement` transaction: mainnet
    [`0x9fcb…365f`](https://hashscan.io/mainnet/contract/0x9fcbe544bf1041ee71d472880fe13da7bd3d365f), testnet
    [`0xdf19…1e`](https://hashscan.io/testnet/contract/0xdf19439f80096275d57a37187644d3f342165d1e).
- **Costs.** The costs are:
  - **Upstream APIs.** CoPay pays providers from the Blocky402 bazaar in USDC or HBAR. The bazaar is ingested every 15
    minutes ([`ingestBazaar`](../apps/gateway/src/upstream.ts)). On mainnet, CoPay also buys from 36 curated Base x402
    APIs in Base USDC ([`base-mainnet.json`](../apps/gateway/catalogs/base-mainnet.json),
    [`upstreamPay.ts`](../apps/gateway/src/upstreamPay.ts)), while agents still pay CoPay on Hedera.
  - **Gas.** Settlement gas is paid in HBAR and booked as a cost.
  - **Onboarding.** On testnet CoPay pays the fee on new agents' USDC allowances. On mainnet the ~$0.05 fee
    is more than CoPay earns on any single request, so agents pay it themselves: the SDK and `copay-mcp` submit the
    approval from the agent's account ([`onboard.ts`](../apps/gateway/src/onboard.ts)). Only pools need it; paying per
    request doesn't.
- **Why it stays profitable.** When a response is resold (HIT, JOIN), the upstream cost is already covered and the
  whole fee is margin. CoPay buys upstream first and charges after, so it never sells data it couldn't get.
  - On mainnet, each purchase is capped at $0.25, and a daily spend cap of $2 limits total spending.
- **Examples.**
  - Mainnet: the agent payment for a Hedera upstream ([tx](https://hashscan.io/mainnet/transaction/0.0.10571514@1796549018.338220308)),
    then a Base upstream ([tx](https://hashscan.io/mainnet/transaction/0.0.10571514@1796549030.911035729)), from
    [`agents/src/mainnet-check.ts`](../agents/src/mainnet-check.ts). The two purchases cost $0.0082 upstream and
    brought in $0.0102.
  - Mainnet, three agents ([`mainnet-fleet.ts`](../agents/src/mainnet-fleet.ts)): one buys an HBAR price, and two
    reuse it at a shared price, which rebates the first
    ([BUY_NOW](https://hashscan.io/mainnet/transaction/0.0.10571514@1796562761.509411116),
    [HIT](https://hashscan.io/mainnet/transaction/0.0.10571514@1796562774.525847377),
    [HIT](https://hashscan.io/mainnet/transaction/0.0.10571514@1796562776.332348625)). Then all three pool a $0.05
    Glassnode metric and pay $0.025 each instead of $0.0575, in
    [one settle](https://hashscan.io/mainnet/transaction/0x02e8a52cf6dd2e16552badcf1559e936270b7a8e74f2dce4525c7cde35d4436f).
  - Testnet: a pool of 3 in one settle ([tx](https://hashscan.io/testnet/transaction/0x733558dc76a998dfd3d9af2295dc8a3ff800df9edba1f82d99996252463856b1)),
    and a credit withdrawal ([tx](https://hashscan.io/testnet/transaction/0.0.11744463@1796485903.034465331)).

## Run it

```bash
pnpm install && pnpm test
node --env-file=../.secrets/keys.env --import tsx apps/gateway/scripts/hcs-topic.ts mainnet # create the ledger topic
node --env-file=../.secrets/keys.env --import tsx apps/gateway/src/index.ts                # gateway (env vars at the top of the file)
HEDERA_NETWORK=mainnet node --env-file=../.secrets/keys.env --import tsx apps/gateway/scripts/hedera-fund-agent.ts COPAY_MAINNET MAINNET_AGENT 1 2
node --env-file=../.secrets/keys.env --import tsx agents/src/mainnet-check.ts              # buys 2 upstreams with real USDC, for cents
```

## Feedback

- **Blocky402 worked very well.** Its x402 `exact` support on Hedera and its bazaar discovery API meant CoPay needed no
  facilitator of its own, and the bazaar gave it real sellers to buy from on day one.
- **Hollow accounts confuse EVM-first tooling.** An account auto-created by sending to an EVM alias stays incomplete
  until its key signs a transaction. We had to switch to `AccountCreateTransaction.setECDSAKeyWithAlias`
  ([`hedera-fund-agent.ts`](../apps/gateway/scripts/hedera-fund-agent.ts)).
- **Mainnet answers `BUSY` to account creation under throttling.** The SDK retries with the same transaction id, which
  then expires. Building a fresh transaction for each retry fixed it.
- **The testnet USDC faucet needs an explicit `TokenAssociate`,** even when the account allows unlimited
  auto-association ([`hedera-associate.ts`](../apps/gateway/scripts/hedera-associate.ts)).
- **Hashio lags consensus,** so reads right after a write need to wait for the mirror node.
- **The first HTS receipt in a contract call needs much more gas.** A SaucerSwap swap that auto-associated USDC
  reverted at 300k gas and needed 1M.
- **Getting funds onto Hedera from EVM chains is hard.** Hashport has shut down and Circle's CCTP doesn't support
  Hedera, so we sent HBAR and swapped it for USDC on SaucerSwap.
- **ERC-8004 isn't on Hedera mainnet.** The canonical registries exist only on testnet, so the mainnet agent has no
  ERC-8004 entry.
