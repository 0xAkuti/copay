/**
 * x402 `batch-settlement` and `auth-capture` contracts on chains with a per-transaction gas cap
 * (Tachi: 1M, deploys included). Each upstream contract is split into facets behind an immutable
 * selector router (contracts/script/x402/gen.py), so every piece deploys in its own transaction.
 */
import { encodeDeployData, getAddress, getContractAddress, zeroAddress, type Address, type Hex } from "viem";
import type { Transport, TxReceipt } from "./transport.ts";
import { X402Artifacts, type X402ArtifactName } from "./x402Artifacts.ts";

/** Addresses the @x402/evm schemes need, as written to deployments/<network>-x402.json. */
export interface X402Deployment {
  network: string;
  chainId: number;
  token: Address;
  batchSettlement: {
    /** The address clients sign vouchers for and the facilitator calls. */
    router: Address;
    erc3009DepositCollector: Address;
    facets: Record<string, Address>;
  };
  authCapture: {
    /** AuthCaptureEscrow: the router. */
    escrow: Address;
    tokenStoreImplementation: Address;
    eip3009Collector: Address;
    operatorRefundCollector: Address;
    facets: Record<string, Address>;
  };
  deployer: Address;
  deployedAt: string;
  /** Per piece: tx hash and gas used. */
  txs: Record<string, { hash: Hex; gasUsed: string }>;
}

const BATCH_FACETS = ["BatchDepositFacet", "BatchWithdrawFacet", "BatchClaimFacet", "BatchClaimSigFacet", "BatchRefundFacet", "BatchViewFacet"] as const;
const ESCROW_FACETS = ["EscrowAuthFacet", "EscrowRefundFacet", "EscrowCaptureFacet"] as const;

type Partial402 = Omit<X402Deployment, "batchSettlement" | "authCapture"> & {
  batchSettlement: Partial<X402Deployment["batchSettlement"]> & { facets: Record<string, Address> };
  authCapture: Partial<X402Deployment["authCapture"]> & { facets: Record<string, Address> };
};

export interface DeployX402Options {
  network: string;
  token: Address;
  /** Multicall3, used only for ERC-6492 (counterfactual smart wallet) signatures. Tachi has none. */
  multicall3?: Address;
  /** A previous partial run to resume (pieces already deployed are kept). */
  resume?: Partial402;
  /** Called after every deployed piece, e.g. to save progress. */
  onProgress?: (d: Partial402) => void;
  log?: (line: string) => void;
}

async function create(t: Transport, name: X402ArtifactName, args: readonly unknown[]): Promise<{ address: Address; receipt: TxReceipt }> {
  const a = X402Artifacts[name];
  const data = encodeDeployData({ abi: a.abi, bytecode: a.bytecode as Hex, args } as unknown as Parameters<typeof encodeDeployData>[0]);
  const receipt = await t.send({ data });
  if (receipt.status !== "success" || !receipt.contractAddress) throw new Error(`${name} deploy failed (${receipt.hash})`);
  return { address: getAddress(receipt.contractAddress), receipt };
}

/** Deploy (or finish deploying) both contracts and their EIP-3009 collectors: 15 transactions. */
export async function deployX402(t: Transport, o: DeployX402Options): Promise<X402Deployment> {
  const log = o.log ?? (() => {});
  const d: Partial402 = o.resume ?? {
    network: o.network,
    chainId: t.chainId,
    token: o.token,
    batchSettlement: { facets: {} },
    authCapture: { facets: {} },
    deployer: t.address,
    deployedAt: new Date().toISOString(),
    txs: {},
  };
  const step = async (name: X402ArtifactName, args: readonly unknown[]) => {
    const r = await create(t, name, args);
    d.txs[name] = { hash: r.receipt.hash, gasUsed: r.receipt.gasUsed.toString() };
    log(`${name.padEnd(24)} ${r.address}  gas ${r.receipt.gasUsed}  ${t.explorerTx?.(r.receipt.hash) ?? r.receipt.hash}`);
    o.onProgress?.(d);
    return r.address;
  };

  // batch-settlement: facets in any order, then the router, then the collector bound to it.
  const bs = d.batchSettlement;
  for (const f of BATCH_FACETS) bs.facets[f] ??= await step(f, []);
  bs.router ??= await step("BatchSettlementRouter", BATCH_FACETS.map((f) => bs.facets[f]!));
  bs.erc3009DepositCollector ??= await step("ERC3009DepositCollector", [bs.router]);

  // auth-capture: the TokenStore names the router as its escrow, so the router's address is
  // predicted from the deployer nonce: TokenStore (n), 3 facets (n+1..n+3), router (n+4).
  // A partial escrow group from an earlier run is abandoned and redeployed in one go.
  const ac = d.authCapture;
  if (!ac.escrow) {
    if (!t.nonce) throw new Error("transport can't report its nonce");
    const n = await t.nonce();
    const predicted = getContractAddress({ from: t.address, nonce: BigInt(n + 4) });
    ac.facets = {};
    ac.tokenStoreImplementation = await step("TokenStore", [predicted]);
    for (const f of ESCROW_FACETS) ac.facets[f] = await step(f, [ac.tokenStoreImplementation]);
    const router = await step("AuthCaptureEscrowRouter", ESCROW_FACETS.map((f) => ac.facets[f]!));
    if (router !== predicted) throw new Error(`escrow router at ${router}, TokenStore expects ${predicted}: redeploy the escrow group`);
    ac.escrow = router;
    o.onProgress?.(d);
  }
  ac.eip3009Collector ??= await step("ERC3009PaymentCollector", [ac.escrow, o.multicall3 ?? zeroAddress]);
  ac.operatorRefundCollector ??= await step("OperatorRefundCollector", [ac.escrow]);
  return d as X402Deployment;
}
