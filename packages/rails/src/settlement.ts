import {
  decodeErrorResult,
  decodeFunctionResult,
  encodeDeployData,
  encodeFunctionData,
  parseSignature,
  recoverTypedDataAddress,
  signatureToCompactSignature,
  type Address,
  type Hex,
  type LocalAccount,
} from "viem";
import { CoPaySettlementAbi, CoPaySettlementBytecode, TestUSDAbi, TestUSDBytecode } from "./artifacts.ts";
import { TxSimulationError, type Transport, type TxReceipt } from "./transport.ts";

/** One chain's CoPay deployment. */
export interface RailConfig {
  /** Rail id used by the engine ("hedera", "tachi", ...). */
  id: string;
  chainId: number;
  settlement: Address;
  token: Address;
  tokenSymbol: string;
  decimals: number;
}

// ── What agents sign ─────────────────────────────────────────────────────────

export const AUTHORIZATION_TYPES = {
  Authorization: [
    { name: "payer", type: "address" },
    { name: "key", type: "bytes32" },
    { name: "maxAmount", type: "uint256" },
    { name: "deadline", type: "uint256" },
    { name: "nonce", type: "uint256" },
  ],
} as const;

export interface Authorization {
  payer: Address;
  key: Hex;
  maxAmount: bigint;
  /** Unix seconds. */
  deadline: bigint;
  nonce: bigint;
}

export interface SignedAuthorization extends Authorization {
  signature: Hex;
}

export function settlementDomain(rail: Pick<RailConfig, "chainId" | "settlement">) {
  return { name: "CoPaySettlement", version: "1", chainId: rail.chainId, verifyingContract: rail.settlement } as const;
}

/** Agent side: sign a spending authorization. No gas, no transaction. */
export async function signAuthorization(
  account: LocalAccount,
  rail: Pick<RailConfig, "chainId" | "settlement">,
  auth: Omit<Authorization, "payer">,
): Promise<SignedAuthorization> {
  const message = { ...auth, payer: account.address };
  const signature = await account.signTypedData({
    domain: settlementDomain(rail),
    types: AUTHORIZATION_TYPES,
    primaryType: "Authorization",
    message,
  });
  return { ...message, signature };
}

/** Off-chain check of a signed authorization (the contract re-checks everything). */
export async function verifyAuthorization(rail: Pick<RailConfig, "chainId" | "settlement">, a: SignedAuthorization): Promise<boolean> {
  const signer = await recoverTypedDataAddress({
    domain: settlementDomain(rail),
    types: AUTHORIZATION_TYPES,
    primaryType: "Authorization",
    message: { payer: a.payer, key: a.key, maxAmount: a.maxAmount, deadline: a.deadline, nonce: a.nonce },
    signature: a.signature,
  });
  return signer.toLowerCase() === a.payer.toLowerCase();
}

/** Random 256-bit unordered nonce. */
export function randomNonce(): bigint {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return BigInt("0x" + Buffer.from(b).toString("hex"));
}

export interface Charge {
  payer: Address;
  maxAmount: bigint;
  deadline: bigint;
  nonce: bigint;
  amount: bigint;
  r: Hex;
  vs: Hex;
}

export function toCharge(a: SignedAuthorization, amount: bigint): Charge {
  const { r, yParityAndS } = signatureToCompactSignature(parseSignature(a.signature));
  return { payer: a.payer, maxAmount: a.maxAmount, deadline: a.deadline, nonce: a.nonce, amount, r, vs: yParityAndS };
}

// ── Relayer side ─────────────────────────────────────────────────────────────

export const REJECT_REASONS = ["OK", "ZeroAmount", "Expired", "AmountAboveMax", "NonceUsed", "BadSignature", "DailyCapExceeded"] as const;

export interface DecodedRevert {
  error: string;
  args: readonly unknown[];
  /** For ChargeRejected: which charge (index into the sorted batch) and why. */
  charge?: { index: number; payer?: Address; reason: (typeof REJECT_REASONS)[number] };
  message: string;
}

export class SettlementRejected extends Error {
  constructor(readonly revert: DecodedRevert) {
    super(revert.message);
    this.name = "SettlementRejected";
  }
}

export function decodeRevert(data: Hex, sorted?: Charge[]): DecodedRevert {
  for (const abi of [CoPaySettlementAbi, TestUSDAbi]) {
    try {
      const d = decodeErrorResult({ abi, data });
      const args = (d.args ?? []) as readonly unknown[];
      if (d.errorName === "ChargeRejected") {
        const index = Number(args[0]);
        const reason = REJECT_REASONS[Number(args[1])] ?? "OK";
        const payer = sorted?.[index]?.payer;
        return { error: d.errorName, args, charge: { index, payer, reason }, message: `charge ${index}${payer ? ` (${payer})` : ""} rejected: ${reason}` };
      }
      return { error: d.errorName, args, message: `${d.errorName}(${args.map(String).join(", ")})` };
    } catch {
      /* try next */
    }
  }
  return { error: "Unknown", args: [], message: `reverted: ${data}` };
}

/** Relayer client for one chain's CoPaySettlement. */
export class SettlementClient {
  constructor(
    readonly rail: RailConfig,
    readonly transport: Transport,
  ) {}

  /** Charges must be sorted by strictly ascending payer address. */
  static sort(charges: Charge[]): Charge[] {
    return [...charges].sort((a, b) => (BigInt(a.payer) < BigInt(b.payer) ? -1 : 1));
  }

  private settleData(purchaseId: Hex, key: Hex, cost: bigint, charges: Charge[]): Hex {
    return encodeFunctionData({ abi: CoPaySettlementAbi, functionName: "settle", args: [purchaseId, key, cost, charges] });
  }

  /** Dry-run settle from the relayer address. */
  async simulate(purchaseId: Hex, key: Hex, cost: bigint, charges: Charge[]): Promise<{ ok: true; gasUsed?: bigint } | { ok: false; revert: DecodedRevert }> {
    const sorted = SettlementClient.sort(charges);
    const r = await this.transport.call({ to: this.rail.settlement, data: this.settleData(purchaseId, key, cost, sorted) });
    return r.ok ? { ok: true, gasUsed: r.gasUsed } : { ok: false, revert: decodeRevert(r.data, sorted) };
  }

  /** Settle a purchase atomically; throws SettlementRejected (nobody charged) on any invalid charge. */
  async settle(purchaseId: Hex, key: Hex, cost: bigint, charges: Charge[]): Promise<TxReceipt> {
    const sorted = SettlementClient.sort(charges);
    const sim = await this.simulate(purchaseId, key, cost, sorted);
    if (!sim.ok) throw new SettlementRejected(sim.revert);
    return this.sendChecked(this.rail.settlement, this.settleData(purchaseId, key, cost, sorted), sorted);
  }

  /** Pay credits out to an agent from the relayer/treasury wallet. */
  payout(to: Address, amount: bigint): Promise<TxReceipt> {
    return this.sendChecked(this.rail.token, encodeFunctionData({ abi: TestUSDAbi, functionName: "transfer", args: [to, amount] }));
  }

  async tokenBalance(who: Address): Promise<bigint> {
    return this.readToken("balanceOf", [who]);
  }

  async allowance(owner: Address): Promise<bigint> {
    return this.readToken("allowance", [owner, this.rail.settlement]);
  }

  async isSettled(purchaseId: Hex): Promise<boolean> {
    return this.read("settled", [purchaseId]) as Promise<boolean>;
  }

  async isNonceUsed(payer: Address, nonce: bigint): Promise<boolean> {
    return this.read("isNonceUsed", [payer, nonce]) as Promise<boolean>;
  }

  async limits(payer: Address): Promise<{ dailyCap: bigint; day: bigint; spentToday: bigint }> {
    const [dailyCap, day, spentToday] = (await this.read("limits", [payer])) as [bigint, bigint, bigint];
    return { dailyCap, day, spentToday };
  }

  async sendChecked(to: Address, data: Hex, sorted?: Charge[]): Promise<TxReceipt> {
    try {
      const r = await this.transport.send({ to, data });
      if (r.status !== "success") throw new SettlementRejected(decodeRevert(r.revertData ?? "0x", sorted));
      return r;
    } catch (e) {
      if (e instanceof TxSimulationError) throw new SettlementRejected(decodeRevert(e.revertData, sorted));
      throw e;
    }
  }

  private async read(functionName: string, args: readonly unknown[]): Promise<unknown> {
    const data = encodeFunctionData({ abi: CoPaySettlementAbi, functionName: functionName as never, args: args as never });
    const r = await this.transport.call({ to: this.rail.settlement, data });
    if (!r.ok) throw new Error(`${functionName} reverted: ${decodeRevert(r.data).message}`);
    return decodeFunctionResult({ abi: CoPaySettlementAbi, functionName: functionName as never, data: r.data });
  }

  private async readToken(functionName: "balanceOf" | "allowance", args: readonly unknown[]): Promise<bigint> {
    const data = encodeFunctionData({ abi: TestUSDAbi, functionName, args: args as never });
    const r = await this.transport.call({ to: this.rail.token, data });
    if (!r.ok) throw new Error(`${functionName} reverted`);
    return decodeFunctionResult({ abi: TestUSDAbi, functionName, data: r.data }) as bigint;
  }
}

// ── TestUSD helpers (Tachi / tests) ──────────────────────────────────────────

export const PERMIT_TYPES = {
  Permit: [
    { name: "owner", type: "address" },
    { name: "spender", type: "address" },
    { name: "value", type: "uint256" },
    { name: "nonce", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

/** Agent signs an EIP-2612 permit so the relayer can approve the settlement contract gaslessly. */
export async function signPermit(
  account: LocalAccount,
  token: { address: Address; chainId: number; name: string; nonce: bigint },
  spender: Address,
  value: bigint,
  deadline: bigint,
): Promise<{ v: number; r: Hex; s: Hex; deadline: bigint; value: bigint }> {
  const sig = await account.signTypedData({
    domain: { name: token.name, version: "1", chainId: token.chainId, verifyingContract: token.address },
    types: PERMIT_TYPES,
    primaryType: "Permit",
    message: { owner: account.address, spender, value, nonce: token.nonce, deadline },
  });
  const p = parseSignature(sig);
  return { v: Number(p.v ?? BigInt(27 + (p.yParity ?? 0))), r: p.r, s: p.s, deadline, value };
}

export function encodePermit(owner: Address, spender: Address, p: { v: number; r: Hex; s: Hex; deadline: bigint; value: bigint }): Hex {
  return encodeFunctionData({ abi: TestUSDAbi, functionName: "permit", args: [owner, spender, p.value, p.deadline, p.v, p.r, p.s] });
}

// ── Deployment ───────────────────────────────────────────────────────────────

async function deploy(transport: Transport, data: Hex, label: string): Promise<{ address: Address; receipt: TxReceipt }> {
  const receipt = await transport.send({ data });
  if (receipt.status !== "success" || !receipt.contractAddress) throw new Error(`${label} deploy failed (${receipt.hash})`);
  return { address: receipt.contractAddress, receipt };
}

export function deployTestUSD(transport: Transport, minter: Address) {
  return deploy(transport, encodeDeployData({ abi: TestUSDAbi, bytecode: TestUSDBytecode, args: [minter] }), "TestUSD");
}

export function deploySettlement(transport: Transport, a: { token: Address; treasury: Address; relayer: Address; owner: Address }) {
  return deploy(
    transport,
    encodeDeployData({ abi: CoPaySettlementAbi, bytecode: CoPaySettlementBytecode, args: [a.token, a.treasury, a.relayer, a.owner] }),
    "CoPaySettlement",
  );
}
