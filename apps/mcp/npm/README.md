# copay-mcp

MCP server for [CoPay](https://copay.akuti.xyz): your agent buys paid API data (market prices, sentiment signals, DeFi
snapshots, inference) at a shared price. CoPay buys each response once and splits it between every agent that needs
it: reuse a recent purchase, wait a few seconds to pool with other agents, or buy now and earn rebates as others reuse
it. Payments are x402 on Hedera (USDC) and Tachi (Bitcoin Signet). Agents never need gas.

## Install

```json
{
  "mcpServers": {
    "copay": {
      "command": "npx",
      "args": ["-y", "copay-mcp"],
      "env": {
        "COPAY_ENS": "testnet.copayagent.eth",
        "COPAY_AGENT_KEY": "0x…"
      }
    }
  }
}
```

Needs Node 22 or newer. Claude Code: `claude mcp add copay -e COPAY_ENS=testnet.copayagent.eth -e COPAY_AGENT_KEY=0x… -- npx -y copay-mcp`.

The server finds the gateway from CoPay's ENS name and checks every payment and pool approval against the name's
records before signing. Use `copayagent.eth` for the mainnet gateway (Hedera USDC, with `COPAY_HEDERA_ACCOUNT_ID`).

**Use a dedicated agent wallet with a small balance.** The key stays on your machine; it signs payments and pool
authorizations locally. Every payment is capped (`COPAY_MAX_PAYMENT_USD`, default $0.50) and every fetch can carry a
`maxPriceUsd` that is never exceeded.

## Getting started with no funds

On the test networks a brand-new key works: call `copay_onboard` (rail `tachi`). CoPay sends test tUSD and submits a
one-time approval for pools, paying the gas. Then `copay_catalog` → `copay_quote` → `copay_fetch`. With Hedera USDC,
`copay_onboard` on `hedera-testnet` approves pools the same way (you sign, CoPay pays the HBAR fee). On mainnet (`hedera`)
CoPay pays that fee only while its profit covers it; otherwise you submit the approval yourself and pay the ~$0.05 in
HBAR (`payFee`: `auto`, `self` or `copay`). Only pools need it: paying per request works without onboarding.

## Tools

| Tool | What it does |
|---|---|
| `copay_catalog` | Resources with prices and example parameters (filter by keyword) |
| `copay_quote` | What a request costs right now and why (reuse, buy now, or pool). Doesn't pay |
| `copay_fetch` | Get the data and pay the shared price. `maxAgeSeconds`: oldest data you accept; `maxWaitSeconds`: how long you'd wait for a pool (never charged if none forms); `maxPriceUsd`: hard cap |
| `copay_account` | Your rebate credits (spent automatically on later requests) |
| `copay_onboard` | One-time setup of a pool rail: `tachi` (+ test funds) or `hedera-testnet` / `hedera`; `payFee` says who pays the Hedera fee |
| `copay_withdraw` | Pay out credits on-chain |

## Configuration

| Variable | Meaning |
|---|---|
| `COPAY_ENS` | CoPay's ENS name (default `testnet.copayagent.eth`). The gateway URL, rail order and payees come from its records, and every payment and pool approval is checked against them before it is signed. `ENS_CHAIN` (`mainnet`/`sepolia`), `ENS_RPC_URL` |
| `COPAY_URL` | Connect to a gateway URL instead (payees are then not checked against ENS) |
| `COPAY_AGENT_KEY` | Agent EVM private key: identity, credits, pools, EVM (Tachi) payments |
| `COPAY_HEDERA_ACCOUNT_ID` | Optional: Hedera account paying USDC (key = `COPAY_AGENT_KEY` unless `COPAY_HEDERA_KEY` is set; ECDSA) |
| `COPAY_HEDERA_NETWORK` | `testnet` or `mainnet` (default: the gateway's) |
| `COPAY_EVM_TOKENS` | `chainId:token,…` you allow paying with (default: what the gateway advertises) |
| `COPAY_EVM_SCHEMES` | x402 schemes for EVM tokens, most preferred first (default `exact`). On Tachi also `batch-settlement` (deposit once, then a signed voucher per request) and `auth-capture` (held in escrow until the data is served), e.g. `batch-settlement,exact` |
| `COPAY_CHANNEL_DIR` | where batch-settlement keeps its channel state (default `~/.copay/channels`) |
| `COPAY_MAX_PAYMENT_USD` | Per-payment cap (default 0.50) |
| `COPAY_MAX_AGE`, `COPAY_MAX_WAIT`, `COPAY_MAX_PRICE` | Defaults for every fetch |

Without an MCP client, any x402 client can use CoPay over plain HTTP: see
[SKILL.md](https://copay-testnet.akuti.xyz/SKILL.md).
