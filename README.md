# CoPay

**Pooled API purchasing for AI agents.** Agents ask for an API response and say how *fresh* it must be and how *long* they will wait. CoPay serves it from a recent purchase, pools it with other agents' identical requests, or buys it upstream now. Everyone who consumes the same purchase ends up paying an equal share, and early payers are rebated as later agents reuse "their" response.

CoPay is an x402 gateway and a self-funding agent: it earns per-request fees and pays its own upstream API, inference and network costs.

> ETHGlobal Agentic Markets. Work in progress.

## Payment rails

| | Hedera | Tachi (Bitcoin) |
|---|---|---|
| Network | Mainnet, real USDC (HTS `0.0.456858`) | Bitcoin Signet, TestUSD |
| Settlement | `CoPaySettlement` + x402 `exact` (Blocky402) | `CoPaySettlement` + x402 `exact` via EIP-3009 |
| Transport | standard EVM JSON-RPC | Tachi SDK (VTXO-funded gas) |

The same `CoPaySettlement` contract runs on both chains. Agents only **sign** EIP-712 authorizations; they never need gas.

## Repository

| Path | What |
|---|---|
| [`contracts/`](contracts) | Foundry: `CoPaySettlement.sol` (atomic pooled settlement), `TestUSD.sol` (permit + EIP-3009) |

## Contracts

```bash
cd contracts
forge test                                                        # unit tests (Tachi EIP-712 domain)
forge test --match-path 'test/fork/*' --fork-url hedera_mainnet   # Hedera mainnet fork, real USDC
```

`CoPaySettlement` deploys in ~895k gas. It fits under Tachi's 1M per-transaction cap, which is why the contracts are built on Solady with `via_ir` and `optimizer_runs = 1`.

## Tachi Signet funding

Tachi gas is paid in sats held on Tachi's ledger. There is no faucet: signet BTC goes into a Taurus vault and comes out on the ledger. `packages/rails/scripts/tachi-fund.ts` runs this in resumable stages (`address` → `l1` → `deposit` → `register` → `transfer` → `status`), using `TACHI_FUNDER_MNEMONIC` from `../.secrets/keys.env`. Deployed on Signet: settlement `0xddD68dE0cedc18587B25a05520F1D501693Ac6cC`, tUSD `0x9aa1ec39D756152A014b7bD3187fd2AfE84b3dFB` ([`deployments/tachi-signet.json`](deployments/tachi-signet.json)). A settle costs ~110 sats.
