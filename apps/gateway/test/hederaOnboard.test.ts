import { describe, expect, it } from "vitest";
import { AccountAllowanceApproveTransaction, AccountId, Client, Hbar, PrivateKey, TransactionId } from "@hiero-ledger/sdk";
import { hederaOnboarding } from "../src/hedera.ts";
import { OnboardingError } from "../src/onboard.ts";

const agentKey = PrivateKey.generateECDSA();
const agentEvm = `0x${agentKey.publicKey.toEvmAddress()}`;
const AGENT = "0.0.5001";
const FEE_PAYER = "0.0.7000";
const SPENDER = "0.0.9000";
const SETTLEMENT = "0x00000000000000000000000000000000000c0fee";
const USDC = "0.0.429274";

/** Mirror node answers for the agent's account, the settlement contract and the allowance. */
let usdcBalance = 5_000_000;
const mirror = (async (url: string) => {
  const u = new URL(url);
  if (u.pathname === `/api/v1/accounts/${agentEvm}`)
    return Response.json({ account: AGENT, evm_address: agentEvm, key: { _type: "ECDSA_SECP256K1", key: agentKey.publicKey.toStringRaw() }, balance: { tokens: [{ token_id: USDC, balance: usdcBalance }] } });
  if (u.pathname === `/api/v1/contracts/${SETTLEMENT}`) return Response.json({ contract_id: SPENDER });
  if (u.pathname === `/api/v1/accounts/${AGENT}/allowances/tokens`) return Response.json({ allowances: [] });
  return new Response("not found", { status: 404 });
}) as never;

const onboarding = () =>
  hederaOnboarding({ net: "testnet", client: Client.forTestnet().setOperator(FEE_PAYER, PrivateKey.generateECDSA()), feePayer: FEE_PAYER, settlement: SETTLEMENT, fetcher: mirror });

async function signed(o: { owner?: string; spender?: string; payer?: string; token?: string; hbar?: boolean; key?: PrivateKey; fee?: number } = {}) {
  const tx = new AccountAllowanceApproveTransaction().approveTokenAllowance(o.token ?? USDC, o.owner ?? AGENT, o.spender ?? SPENDER, 1_000_000_000n);
  if (o.hbar) tx.approveHbarAllowance(AGENT, SPENDER, new Hbar(1));
  tx.setTransactionId(TransactionId.generate(o.payer ?? FEE_PAYER))
    .setNodeAccountIds([AccountId.fromString("0.0.3")])
    .setMaxTransactionFee(new Hbar(o.fee ?? 2))
    .freeze();
  await tx.sign(o.key ?? agentKey);
  return Buffer.from(tx.toBytes()).toString("base64");
}

describe("gasless Hedera onboarding", () => {
  it("tells the agent exactly what to sign", async () => {
    const p = await onboarding().prepare(agentEvm as never);
    expect(p).toMatchObject({ kind: "hedera-allowance", account: AGENT, token: USDC, spender: SPENDER, feePayer: FEE_PAYER, allowance: "0", balance: "5000000", associated: true });
  });

  it("refuses anything but the agent's own USDC allowance to the settlement contract, signed by the agent", async () => {
    const cases: Array<[Parameters<typeof signed>[0], RegExp]> = [
      [{ payer: "0.0.1234" }, /fee payer/],
      [{ owner: FEE_PAYER }, /owner must be your account/],
      [{ spender: "0.0.666" }, /spender must be the settlement contract/],
      [{ token: "0.0.1" }, /token must be USDC/],
      [{ hbar: true }, /exactly one token allowance/],
      [{ fee: 50 }, /max fee/],
      [{ key: PrivateKey.generateECDSA() }, /not signed/],
    ];
    for (const [o, reason] of cases) {
      const err = await onboarding().submit(agentEvm as never, await signed(o)).catch((e: Error) => e);
      expect(err).toBeInstanceOf(OnboardingError);
      expect((err as Error).message).toMatch(reason);
    }
    await expect(onboarding().submit(agentEvm as never, "bm90IGEgdHg=")).rejects.toBeInstanceOf(OnboardingError);
    usdcBalance = 0;
    await expect(onboarding().submit(agentEvm as never, await signed())).rejects.toThrow(/hold at least 0.1 USDC/);
    usdcBalance = 5_000_000;
  });
});
