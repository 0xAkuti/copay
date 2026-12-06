# CoPay × Tachi: Best Agentic App on Bitcoin

Tachi (Bitcoin Signet) is CoPay's second payment rail. Agents pay for API data in tUSD with x402, using three
schemes: `exact`, `batch-settlement` (usage billing) and `auth-capture` (hold, then capture). Pools of agents settle
all-or-nothing in a single transaction. CoPay facilitates every payment itself and pays all Tachi gas from its own
sats, so agents never need gas.

## On Signet

| Contract | Address |
|---|---|
| `CoPaySettlement` (pools, spending limits) | [`0xceEb…82F3`](https://signet.tachibtcscan.com/address/0xceEb1A82F152B6a6bB9FB55787a7C4ED1DFc82F3) |
| `TestUSD` (tUSD: permit + EIP-3009) | [`0x2703…08a2`](https://signet.tachibtcscan.com/address/0x27033584c40F32666E2578457Ad8ce47c67308a2) |
| x402 `batch-settlement` router (6 facets) | [`0x7A27…a0F2`](https://signet.tachibtcscan.com/address/0x7A27F8A718D1C4cbb9b77B69824B0b0B9805a0F2) |
| x402 `auth-capture` escrow router (3 facets) | [`0x1593…0d37`](https://signet.tachibtcscan.com/address/0x159318b17D5a8221aaF861A4793873057EC70d37) |

All addresses are in [`deployments/tachi-signet.json`](../deployments/tachi-signet.json) and
[`tachi-signet-x402.json`](../deployments/tachi-signet-x402.json).

These transactions came from live runs through the public gateway:

| Flow | Tx |
|---|---|
| x402 `exact`, buy now | [df79…9fc4](https://signet.tachibtcscan.com/tx/df79feac1e67942cb132ba95663b76abd59db83a975980e8c9b3d07d37cc9fc4) |
| HIT at a shared price | [0466…dfe8](https://signet.tachibtcscan.com/tx/0466d426a707612d685f0a5abee19a4574b0430d35810ccdeb3187dc54e6dfe8) |
| Pool settled in one tx, one unfunded member dropped | [761e…c2f5](https://signet.tachibtcscan.com/tx/761efbf47c77cde100660c92d2f17dfe9f1272245c5a467b921b5141dbe9c2f5) |
| Gasless onboarding: faucet, relayed permit | [fc0c…c836](https://signet.tachibtcscan.com/tx/fc0cefc9e3e797439531567b5a84214af67e6bbba2d0ed6603cf84bbf3fdc836), [b696…5f9c](https://signet.tachibtcscan.com/tx/b6969497baa8460fa01cd1db3d31c59294ecfdb7f3c3446521c0a35c9d5f5f9c) |
| `batch-settlement`: deposit, claim (2 channels), settle | [18d3…2988](https://signet.tachibtcscan.com/tx/18d305ca8701a23dc5b608de9c5c26d194ac96ecd4bbfd07380327ecc8f82988), [a976…1d71](https://signet.tachibtcscan.com/tx/a976a5272682fa33f3b7b71d54ea07d3526386e7b165ee9521fd944191ed1d71), [b68a…a27c](https://signet.tachibtcscan.com/tx/b68a44d7a136f228c49497cdfcdc7848bd42d9068441f8b3083252b989f5a27c) |
| `auth-capture`: authorize and capture | [9d5b…0ecd](https://signet.tachibtcscan.com/tx/9d5b52c95ae6afa3f05f8404646754f3d98985c13953306e968199c5634b0ecd) |

Reproduce them with `node --import tsx agents/src/tachi-e2e.ts` and `agents/src/tachi-x402.ts`. Both use fresh agents
onboarded through the faucet.

## Where Tachi is used

- **x402 on Bitcoin.** The gateway's 402 offers all three schemes, and CoPay verifies and settles them in-process with
  its relayer key ([`payments.ts`](../apps/gateway/src/payments.ts),
  [`x402Schemes.ts`](../apps/gateway/src/x402Schemes.ts)).
  - **`batch-settlement`.** The agent deposits once, then pays each request with a signed voucher, which needs no
    transaction. CoPay claims and settles the vouchers in batches every 10 minutes.
  - **`auth-capture`.** The agent's payment is held before CoPay calls the upstream. It is captured once the data is
    served, or voided if the upstream fails.
- **Spending limits.** Pool pledges are EIP-712 authorizations bound to one request key, a maximum amount and a
  deadline. Daily caps live in [`CoPaySettlement.sol`](../contracts/src/CoPaySettlement.sol).
- **Receipts.** Every response carries a receipt with the decision, the price paid and the Tachi tx.
- **Transport.** Transactions go through the Tachi SDK ([`tachiTransport.ts`](../packages/rails/src/tachiTransport.ts)).
- **Agents** choose a scheme with `createPayer({ evm: { prefer: ["batch-settlement", "exact"] } })`, or with
  `COPAY_EVM_SCHEMES` in `copay-mcp` ([`payers.ts`](../packages/sdk/src/payers.ts)).

## What's autonomous, mocked and offchain

- **Autonomous.** No human is involved in any of these:
  - quoting and deciding each request;
  - verifying and settling payments;
  - claiming batch vouchers;
  - firing pools and dropping members who can't pay;
  - relaying onboarding permits;
  - paying Tachi gas from CoPay's own sats.
- **Mocked.** Tachi Signet has no stablecoin, so tUSD is CoPay's own `TestUSD`, with a test faucet. Signet sats are
  worthless, so Tachi gas isn't booked as a cost (on Hedera it is).
- **Offchain.**
  - The engine, ledger, rebate credits and response cache live in the gateway.
  - Pledges and batch vouchers stay signed messages until they are settled.
  - The data itself is bought on Hedera, on Base or from public feeds, because Tachi has no x402 APIs to buy from.
  - CoPay's sats came from a one-time vault deposit ([`tachi-fund.ts`](../packages/rails/scripts/tachi-fund.ts)).
- **Security.** [SECURITY.md](../SECURITY.md) covers key custody, what an agent can lose, the services CoPay trusts
  and known limitations. In short:
  - An agent can lose at most what it signed for.
  - Agents' keys never leave the agent.
  - CoPay's relayer key lives only on the server.
  - The SDK pins CoPay's Tachi contract addresses instead of trusting the ones in a 402.

## Fitting x402 into 1M gas

Tachi caps every transaction at 1M gas, deploys included, which limits one contract to about 4.7 KB. x402's
`BatchSettlement` (11.2 KB) and `AuthCaptureEscrow` (11.0 KB) are too big, so each is split diamond-style into facets
behind an immutable selector router ([`contracts/script/x402/gen.py`](../contracts/script/x402/gen.py)).

- Each facet is the unmodified upstream source with the functions it doesn't serve made internal. All facets share
  one storage layout.
- The upstream Foundry tests run unchanged against the routers (`contracts/test/x402/`).
- The 15 deploy transactions each stay under the cap; the largest uses 936k gas.
- [`deploy-x402.ts`](../packages/rails/scripts/deploy-x402.ts) deploys them and can resume a partial run.
- `@x402/evm` accepts only its canonical addresses, so the repo [patches](../patches) it to register other
  deployments.

`CoPaySettlement` itself deploys in ~895k gas (Solady, `via_ir`, `optimizer_runs = 1`).

## Feedback

- **The 1M gas cap shaped everything.** It forced the facet split and a size-optimized `CoPaySettlement`. Publishing
  the cap next to the code-size math, or raising it for deploys, would save builders a day.
- **There's no Multicall3, CREATE2 deployer or `eth_*` RPC.** Stock x402 clients can't read chain state, and contracts
  can't sit at their canonical addresses. CoPay works around this by facilitating payments itself and pinning
  addresses in the SDK. Some x402 recovery paths, such as resyncing a `batch-settlement` channel, need
  `readContract`, so we persist channel state on the client instead.
- **`msg.sender` can differ from the EVM address.** For some keys (odd Y), the sender Tachi derives isn't the address
  viem computes from the same key. Documenting this would prevent confusing signature failures.
- **Funding gas takes several steps.** There's no gas faucet: signet BTC goes into a Taurus vault, then gets
  registered, then transferred to the Tachi ledger. Our resumable script for this is
  [`tachi-fund.ts`](../packages/rails/scripts/tachi-fund.ts). A faucet would help builders a lot.
- **Most of the EVM worked as expected.** TSTORE, MCOPY and PUSH0 work, EIP-712 and EIP-3009 work unchanged, and
  settles cost about 110 sats.
