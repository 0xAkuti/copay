import type { Address, Hex } from "viem";
import { TACHI_CHAIN_ID, TACHI_SIGNET_RPC, TachiTransport } from "./tachiTransport.ts";
import type { Transport } from "./transport.ts";
import { ViemTransport } from "./viemTransport.ts";

export type NetworkName = "local" | "hedera-testnet" | "hedera-mainnet" | "tachi-signet";

export interface NetworkInfo {
  name: NetworkName;
  /** Engine rail id: purchases and credits never mix across rails. */
  rail: string;
  chainId: number;
  kind: "viem" | "tachi";
  rpcUrl: string;
  /** Native USD stablecoin, if the chain has one (else CoPay deploys TestUSD). */
  usdc?: Address;
  explorerTx: (hash: Hex) => string;
  explorerAddress: (a: Address) => string;
}

export const NETWORKS: Record<NetworkName, NetworkInfo> = {
  local: {
    name: "local",
    rail: "local",
    chainId: 31337,
    kind: "viem",
    rpcUrl: "http://127.0.0.1:8545",
    explorerTx: (h) => h,
    explorerAddress: (a) => a,
  },
  "hedera-testnet": {
    name: "hedera-testnet",
    rail: "hedera-testnet",
    chainId: 296,
    kind: "viem",
    rpcUrl: "https://testnet.hashio.io/api",
    usdc: "0x0000000000000000000000000000000000068cDa", // HTS 0.0.429274
    explorerTx: (h) => `https://hashscan.io/testnet/transaction/${h}`,
    explorerAddress: (a) => `https://hashscan.io/testnet/account/${a}`,
  },
  "hedera-mainnet": {
    name: "hedera-mainnet",
    rail: "hedera",
    chainId: 295,
    kind: "viem",
    rpcUrl: "https://mainnet.hashio.io/api",
    usdc: "0x000000000000000000000000000000000006f89a", // HTS 0.0.456858
    explorerTx: (h) => `https://hashscan.io/mainnet/transaction/${h}`,
    explorerAddress: (a) => `https://hashscan.io/mainnet/account/${a}`,
  },
  "tachi-signet": {
    name: "tachi-signet",
    rail: "tachi",
    chainId: TACHI_CHAIN_ID,
    kind: "tachi",
    rpcUrl: TACHI_SIGNET_RPC,
    explorerTx: (h) => `https://signet.tachibtcscan.com/tx/${h.replace(/^0x/, "")}`,
    explorerAddress: (a) => `https://signet.tachibtcscan.com/address/${a}`,
  },
};

export function networkByName(name: string): NetworkInfo {
  const n = NETWORKS[name as NetworkName];
  if (!n) throw new Error(`unknown network ${name}; one of ${Object.keys(NETWORKS).join(", ")}`);
  return n;
}

export function transportFor(net: NetworkInfo, privateKey: Hex, rpcUrl = net.rpcUrl): Transport {
  return net.kind === "tachi"
    ? new TachiTransport({ privateKey, baseUrl: rpcUrl })
    : new ViemTransport({ name: net.name, rpcUrl, chainId: net.chainId, privateKey, explorerTx: net.explorerTx });
}

/** A deployment record, as written to deployments/<network>.json. */
export interface Deployment {
  network: NetworkName;
  rail: string;
  chainId: number;
  settlement: Address;
  token: Address;
  tokenSymbol: string;
  tokenIsTestUSD: boolean;
  owner: Address;
  relayer: Address;
  treasury: Address;
  deployedAt: string;
  txs: Record<string, Hex>;
}
