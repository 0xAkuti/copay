# CoPay × ENS: AI Agents with ENSv2

In CoPay, ENS decides **who gets paid**. CoPay's name holds the gateway endpoint, the payee on each payment rail
and the pool spender. Agents check every payment against the name before they sign. CoPay checks its upstream
providers' names before it pays them. If a server or DNS record is compromised, it can't redirect a payment.

## Live names (Ethereum mainnet, ENSv2)

| Name | What |
|---|---|
| [`copayagent.eth`](https://app.ens.domains/copayagent.eth) | the mainnet gateway, https://copay-mainnet.akuti.xyz (Hedera USDC) |
| [`testnet.copayagent.eth`](https://app.ens.domains/testnet.copayagent.eth) | the testnet gateway, https://copay-testnet.akuti.xyz (Hedera testnet, Tachi) |
| `pool.<instance>` | the spender agents approve for pools |
| `<id>.providers.<instance>` | issued per upstream provider: the `payTo` CoPay pinned on first use |
| `<id>.services.<instance>` | one name per catalog listing, served via CCIP-Read (46 on mainnet), e.g. `usevouch-price.services.copayagent.eth` |

Addresses and setup transactions are in [`deployments/ens-mainnet.json`](../deployments/ens-mainnet.json). The CCIP
resolver for mainnet `services.` is
[`0x9ebf…3b20`](https://etherscan.io/address/0x9ebf13db957862477f328384282b5a46058f3b20).

**Live demo.**
- [`/v1/ens`](https://copay-mainnet.akuti.xyz/v1/ens) is the gateway's self-check against its own name, re-run every
  5 minutes ([testnet](https://copay-testnet.akuti.xyz/v1/ens)).
- [`/v1/verify/copayagent.eth`](https://copay-mainnet.akuti.xyz/v1/verify/copayagent.eth) checks any agent's name.
  It also runs as the MCP tool `copay_verify`.
- The [dashboard](https://copay-testnet.akuti.xyz/dashboard) has an ENS panel.

## How ENS improves identity and discovery

- **Agents → CoPay.** `CoPay.fromEns("copayagent.eth")` (and `copay-mcp` by default) discovers the gateway URL and its
  rails from the name. Before signing, it checks each x402 `payTo` against the name's `addr` for that network
  (Hedera: coin type 3030). It checks each pool approval against `pool.<name>`. On a mismatch it signs nothing
  ([`packages/ens/src/verify.ts`](../packages/ens/src/verify.ts), [`packages/sdk`](../packages/sdk)).
- **CoPay → providers.** A provider that lists its endpoint with its own name is paid only to that name's `addr`,
  resolved live and failing closed. In return, CoPay raises its per-call cap for that provider from $2 to $20.
  Providers without a name get a `providers.` subname that pins the `payTo` CoPay saw first
  ([`apps/gateway/src/ens.ts`](../apps/gateway/src/ens.ts)).
- **Discovery.** Every catalog listing resolves as a name pointing to its endpoint, with a description and a link back
  to the instance. [`CoPayOffchainResolver`](../contracts/src/CoPayOffchainResolver.sol) is a wildcard CCIP-Read
  resolver (ENSIP-10, ERC-3668). It forwards lookups to the gateway's `/v1/ens/ccip` and accepts only answers signed
  by the operator key. So names follow the live catalog with no gas per listing. Listing names carry no payees.
- **Identity links.**
  - ENSIP-25 links the name to ERC-8004 agent #493 on Hedera, and the registration file names the ENS name back.
  - ENSIP-28 lists CoPay's operating accounts with their signed consent.

## Standards and ENSv2 features

| | |
|---|---|
| ENSIP-26 | `agent-context`, `agent-endpoint[x402\|mcp\|web]` |
| ENSIP-31 | `payment-preference`: the order of rails (ERC-7930 chain and asset) |
| ENSIP-25 | `agent-registration[eip155:296:0x8004…][493]` |
| ENSIP-28 | operating accounts with signed consent ([`ensip28.ts`](../packages/ens/src/ensip28.ts)) |
| ENSIP-9/11 | `addr` per network: Hedera account ids (3030), EVM payees |
| ENSv2 | each instance has its own `PermissionedResolver` and `UserRegistry` (subtree for its fleet of names), paid in USDC |
| Enhanced Access Control | the human key owns endpoints and payees. The gateway's operator key has **no roles** on them, only registrar roles under `providers.` |

There are no hard-coded values. The gateway reads its name from `COPAY_ENS`, and records come from the live
descriptor ([`setup.ts`](../packages/ens/scripts/setup.ts), [`records.ts`](../packages/ens/src/records.ts)). Clients
resolve with standard viem `getEnsText` and `getEnsAddress` through the Universal Resolver.

Rehearse on a fork with `node --env-file=../.secrets/keys.env --import tsx packages/ens/scripts/setup.ts --chain sepolia --fork --instance testnet=<gateway url>`. For the Sepolia-fork end-to-end
tests, set `ENS_E2E=1` and run `pnpm test`. These tests cover:
- refusing to pay when the owner repoints a payee;
- denying the operator access to endpoints and payees;
- CCIP-Read listing names;
- provider pins;
- verify.

## Feedback

- **ENSv2 and Enhanced Access Control fit agents well.** A human-held name and an agent key with narrowly scoped
  roles give exactly the split an autonomous agent needs.
- **Paying for registration in USDC was a nice touch.** It cost about $1.25 for 57 days.
- **Setup gas adds up.** Two instances with their own resolver, registry and subnames took about 3.8M gas. For a fleet,
  per-name gas is the limit, which is why listing names moved to CCIP-Read. A ready-made signed offchain resolver for
  ENSv2 subtrees would help.
- **Payees with code can't hold ERC-1155 names.** On Sepolia, anvil key 0 has an EIP-7702 delegation, so it can't
  receive ERC-1155 names. We give such payees operator-held names instead.
- **The agent ENSIPs are young.** A reference verifier for ENSIP-25, 26, 28 and 31 would help agents converge on the
  same checks. [`verify.ts`](../packages/ens/src/verify.ts) is our attempt at one.
