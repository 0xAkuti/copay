import type { Address, Hex } from "viem";

export interface TxLog {
  address: Address;
  topics: Hex[];
  data: Hex;
}

export interface TxReceipt {
  hash: Hex;
  status: "success" | "reverted";
  gasUsed: bigint;
  /** Price actually paid per gas, in the chain's smallest native unit (wei / weibar), if known. */
  effectiveGasPrice?: bigint;
  contractAddress?: Address;
  logs: TxLog[];
  /** Revert payload when status is "reverted" (if the chain reports it). */
  revertData?: Hex;
}

export interface CallResult {
  ok: boolean;
  /** Return data, or the revert payload when !ok. */
  data: Hex;
  gasUsed?: bigint;
}

/**
 * How CoPay reads and writes one EVM chain. Hedera (and anvil) use standard JSON-RPC through viem;
 * Tachi uses its own SDK transaction format. Everything above this interface is chain-agnostic.
 */
export interface Transport {
  readonly name: string;
  readonly chainId: number;
  /** `msg.sender` of transactions this transport sends. */
  readonly address: Address;
  /** Read-only call (eth_call / tachi_evmCall). Omit `to` to simulate a deploy. */
  call(req: { to?: Address; data: Hex; from?: Address }): Promise<CallResult>;
  /** Send a transaction (omit `to` to deploy) and wait for its receipt. */
  send(req: { to?: Address; data: Hex; gas?: bigint }): Promise<TxReceipt>;
  /** Next nonce of `address` (CREATE addresses follow it). */
  nonce?(): Promise<number>;
  /** Explorer link for a transaction hash. */
  explorerTx?(hash: Hex): string;
}

export class TxSimulationError extends Error {
  constructor(
    message: string,
    readonly revertData: Hex,
  ) {
    super(message);
    this.name = "TxSimulationError";
  }
}
