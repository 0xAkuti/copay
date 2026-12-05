# Agent guide (for coding agents working on this repo)

- Commits: scoped Conventional Commits `type(scope): summary`, e.g. `feat(contracts): ...`. No co-author or attribution trailers.
- Secrets never enter the repo. Keys live in `../.secrets/keys.env` (outside the repo); load them via env vars.
- Contracts (`contracts/`):
  - Must deploy under **1,000,000 gas** (Tachi per-tx cap). Check after changes with a free dry-run:
    `POST https://rpc-signet.tachibtc.com/tachi_evmCall {"data": "<initcode+args>", "gas": 1000000}` → `status` must be 1.
  - Keep `evm_version = cancun` (Tachi does not run Prague).
  - In tests, use `vm.getBlockTimestamp()` after `vm.warp` (via-IR may cache `block.timestamp`).
  - Hedera fork tests etch the HIP-719 token proxy over USDC, because mainnet now serves HTS tokens as an EIP-7702-style delegation that hedera-forking v0.1.2 doesn't emulate.
- Testing ladder: unit → Hedera fork (anvil/forge `--fork-url hedera_mainnet`) → local anvil as a Tachi stand-in (`--chain-id 1413695561`) + Signet dry-runs → funded testnets → mainnet.
