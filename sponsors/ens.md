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
| `<id>.providers.<instance>` | pins a provider's `payTo`: issued when an upstream provider is first verified, within a daily gas budget |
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
- **CoPay → providers.** In x402 the payee (`payTo`) arrives in an unauthenticated HTTP 402. Whoever controls a
  provider's server, DNS or CDN can change it, and CoPay pays many providers from pooled money. So CoPay pays an
  upstream only to the address an ENS name publishes:
  - **The provider has a name.** It submits `POST /v1/upstreams {"url": …, "ens": "provider.eth"}`. CoPay probes the
    endpoint and requires the name's `agent-endpoint[x402]` to cover the URL and its `addr` for the payment network to
    equal the 402's `payTo`. Verified providers get a $20 per-call cap instead of $2.
  - **The provider has no name**, like most x402 APIs today. CoPay registers `<id>.providers.<instance>` holding the
    `payTo` it saw at the first probe, so the payee is pinned in public. An EOA payee owns that name and can change its
    payee with its own key. Contract and Hedera payees stay held by CoPay. This is trust on first use: it stops a
    later swap, not one already in place when the provider is listed.
  - **Every payment** checks the name again (cached for 10 min). Payment options with another `payTo` are dropped
    before signing. On a mismatch nothing is paid, the buyer gets `503 payee_mismatch` with `charged: false`, and the
    listing is suspended for 6 h. Code: [`ens.ts`](../apps/gateway/src/ens.ts),
    [`upstream.ts`](../apps/gateway/src/upstream.ts), [`submit.ts`](../apps/gateway/src/submit.ts). Test:
    [`ensPayee.test.ts`](../apps/gateway/test/ensPayee.test.ts).
- **Discovery.** Every catalog listing resolves as a name pointing to its endpoint, with a description and a link back
  to the instance. [`CoPayOffchainResolver`](../contracts/src/CoPayOffchainResolver.sol) is a wildcard CCIP-Read
  resolver (ENSIP-10, ERC-3668). It forwards lookups to the gateway's `/v1/ens/ccip` and accepts only answers signed
  by the operator key. So names follow the live catalog with no gas per listing. Listing names carry no payees.
- **Identity links.**
  - ENSIP-25 links `testnet.copayagent.eth` to ERC-8004 agent #493 on Hedera testnet, and the registration file names
    the ENS name back. `copayagent.eth` has no ENSIP-25 link, because the ERC-8004 IdentityRegistry isn't deployed on
    Hedera mainnet.
  - ENSIP-28 lists CoPay's operating accounts with their signed consent.

## Standards and ENSv2 features

| | |
|---|---|
| ENSIP-26 | `agent-context`, `agent-endpoint[x402\|mcp\|web]` |
| ENSIP-31 | `payment-preference`: the order of rails (ERC-7930 chain and asset) |
| ENSIP-25 | `agent-registration[eip155:296:0x8004…][493]` (testnet instance) |
| ENSIP-28 | operating accounts with signed consent ([`ensip28.ts`](../packages/ens/src/ensip28.ts)) |
| ENSIP-9/11 | `addr` per network: Hedera account ids (3030), EVM payees |
| ENSv2 | each instance has its own `PermissionedResolver` and `UserRegistry` (subtree for its fleet of names), paid in USDC |
| Enhanced Access Control | the human key owns endpoints and payees. The gateway's operator key has **no roles** on them, only registrar and record roles under `providers.` (a separate resolver) |

There are no hard-coded values. The gateway reads its name from `COPAY_ENS`, and records come from the live
descriptor ([`setup.ts`](../packages/ens/scripts/setup.ts), [`records.ts`](../packages/ens/src/records.ts)). Clients
resolve with standard viem `getEnsText` and `getEnsAddress` through the Universal Resolver.

Rehearse on a fork with `node --env-file=../.secrets/keys.env --import tsx packages/ens/scripts/setup.ts --chain mainnet --fork --instance testnet=<gateway url>`.
For the Sepolia-fork end-to-end tests, set `ENS_E2E=1` and run `pnpm test`. These tests cover:
- refusing to pay when the owner repoints a payee;
- denying the operator access to endpoints and payees;
- CCIP-Read listing names;
- provider pins;
- verify.

## Feedback

- **Enhanced Access Control gives the right split.** On a `PermissionedResolver`, the human key holds the endpoint and
  payee records, and the agent's operator key has zero roles there. Our tests check that the operator is denied.
  VerifiableFactory proxies with deterministic salts made setup idempotent and resumable.
- **The Universal Resolver v2 just works.** With stock viem `getEnsText` and `getEnsAddress`, it resolved every name,
  including our CCIP-Read wildcard names, with no ENS-specific client code. We call `resolveWithGateways` with the
  local batch gateway (`x-batch-gateway:true`), so we don't depend on a third-party batch gateway.
- **The v2 ETHRegistrar accepts only USDC and DAI.** ETH, WETH and USDT revert with `PaymentTokenNotSupported`.
  - USDC is great for agents: registration cost about $1.25 for 57 days.
  - But a wallet holding only ETH has to go through the v1 controller and gets a v1 name.
  - Accepting ETH, or a clear error or docs hint, would help.
- **Records are where the gas goes.** The root's ~20 records cost 1.5M gas in one multicall.
  - An on-chain name per listing was ~645k gas, so 31 listings would have cost ~20M. That's why listing names moved to
    CCIP-Read.
  - A stock signed offchain or wildcard resolver for v2 subtrees (deploy, set URL and signers) would save every agent
    project from writing one. Ours follows the reference signature format.
- **EAC needs typed helpers.** We had to read role bitmaps and resource ids out of the contract source. Typed helpers
  (viem actions or an SDK) to grant, revoke and check roles on `PermissionedResolver` and `UserRegistry` would make it
  much easier.
- **ERC-1155 names can't go to accounts with code that lack `onERC1155Received`.** That includes EIP-7702-delegated
  EOAs: anvil key 0 on Sepolia has one, and the transfer fails with `ERC1155InvalidReceiver`.
  - Agent wallets are increasingly smart or 7702 accounts, so a receiver-free ownership path, or a clear note in the
    docs, would help.
  - We fall back to operator-held names.
- **Unregistering a subname doesn't stop it resolving.** It kept resolving until we unlinked its records
  (`linkToRecord(name, 0)`). That ordering is easy to miss.
- **A reference verifier would help.** One for ENSIP-25, 26, 28 and 31 would help agents converge; ours is
  [`verify.ts`](../packages/ens/src/verify.ts). ENSIP-28 consent and the ENSIP-31 ERC-7930 encodings in particular
  leave room for subtle mismatches between implementations.
