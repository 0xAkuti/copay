/**
 * Gasless onboarding for pools: agents sign an approval for the settlement contract and CoPay
 * submits it, paying the gas. On EVM tokens that is an EIP-2612 permit (plus, on test tokens, a
 * faucet top-up); on Hedera a native allowance transaction with CoPay as fee payer (see hedera.ts).
 */
import type { Hono } from "hono";
import { PERMIT_TYPES, TestUSDAbi, encodePermit, type SettlementClient } from "@copay/rails";
import { decodeFunctionResult, encodeFunctionData, getAddress, isAddress, maxUint256, parseSignature, recoverTypedDataAddress, type Address, type Hex } from "viem";

export type OnboardingRail = PermitOnboarding | NativeOnboarding;

export interface PermitOnboarding {
  kind?: "permit";
  /** EIP-712 name of the token's permit domain. */
  tokenName: string;
  /** Token has a public faucet (TestUSD on test networks). */
  faucet: boolean;
  /** Relayed onboardings per rolling hour across all agents (each costs CoPay gas). Default 30. */
  maxPerHour?: number;
}

/** An approval the agent signs as a native transaction that CoPay co-signs and pays for. */
export interface NativeOnboarding {
  kind: "hedera";
  faucet: false;
  maxPerHour?: number;
  /** What the agent must sign, with its current allowance. Throws OnboardingError for bad input. */
  prepare(owner: Address): Promise<Record<string, unknown> & { allowance: string }>;
  /** Check, co-sign and submit the agent's signed transaction; returns its id and what it cost CoPay (micro-USD). */
  submit(owner: Address, transactionBase64: string): Promise<{ id: string; cost?: bigint }>;
  explorerTx(id: string): string;
}

/** The agent's request can't be onboarded as sent (a 400, not a CoPay failure). */
export class OnboardingError extends Error {}
const badInput = (e: unknown) => e instanceof OnboardingError;

const FAUCET_AMOUNT = 50_000_000n;
const COOLDOWN_MS = 10 * 60_000;

export function mountOnboarding(
  app: Hono,
  o: {
    settlements: Map<string, SettlementClient>;
    rails: Map<string, OnboardingRail>;
    now: () => number;
    log: (m: string, e?: Record<string, unknown>) => void;
    /** Book gas CoPay paid (micro-USD). */
    bookCost?: (rail: string, amount: bigint, ref: string, tx: string) => void;
    /**
     * Who pays native (Hedera) onboarding fees. always (default): CoPay. never: the agent submits the
     * allowance itself. profit: CoPay, while `sponsorFrom` (the rail's profit, micro-USD) covers the expected
     * fee (the last one paid, or `sponsorEstimate`).
     */
    sponsor?: "always" | "profit" | "never";
    sponsorFrom?: (rail: string) => bigint;
    /** Expected fee of one native onboarding before any was paid (micro-USD). Default $0.05. */
    sponsorEstimate?: bigint;
  },
) {
  const lastCost = new Map<string, bigint>();
  const recent = new Map<string, number>();
  const window = new Map<string, number[]>();

  const ctx = (railId: string) => {
    const s = o.settlements.get(railId);
    const r = o.rails.get(railId);
    return s && r ? { s, r } : undefined;
  };
  const read = async (s: SettlementClient, functionName: "nonces" | "balanceOf" | "allowance", args: readonly unknown[]) => {
    const res = await s.transport.call({ to: s.rail.token, data: encodeFunctionData({ abi: TestUSDAbi, functionName, args: args as never }) });
    if (!res.ok) throw new Error(`${functionName} reverted`);
    return decodeFunctionResult({ abi: TestUSDAbi, functionName, data: res.data }) as bigint;
  };
  const typedData = (s: SettlementClient, r: PermitOnboarding, owner: Address, nonce: bigint, deadline: bigint) => ({
    domain: { name: r.tokenName, version: "1", chainId: s.rail.chainId, verifyingContract: s.rail.token },
    types: PERMIT_TYPES,
    primaryType: "Permit" as const,
    message: { owner, spender: s.rail.settlement, value: maxUint256, nonce, deadline },
  });

  app.get("/v1/onboard/:rail", async (c) => {
    const x = ctx(c.req.param("rail"));
    if (!x) return c.json({ error: "onboarding_not_supported_on_rail", rails: [...o.rails.keys()] }, 400);
    const address = c.req.query("address");
    if (!address || !isAddress(address)) return c.json({ error: "address query parameter required" }, 400);
    const owner = getAddress(address);
    if (x.r.kind === "hedera") {
      try {
        return c.json({ rail: c.req.param("rail"), ...(await x.r.prepare(owner)) });
      } catch (e) {
        return c.json({ error: badInput(e) ? "cannot_onboard" : "onboarding_unavailable", reason: (e as Error).message }, badInput(e) ? 400 : 503);
      }
    }
    const [nonce, balance, allowance] = await Promise.all([read(x.s, "nonces", [owner]), read(x.s, "balanceOf", [owner]), read(x.s, "allowance", [owner, x.s.rail.settlement])]);
    const deadline = BigInt(Math.floor(o.now() / 1000) + 3600);
    const td = typedData(x.s, x.r, owner, nonce, deadline);
    return c.json(
      JSON.parse(
        JSON.stringify(
          {
            rail: c.req.param("rail"),
            token: x.s.rail.token,
            spender: x.s.rail.settlement,
            balance,
            allowance,
            faucet: x.r.faucet,
            instructions: "Sign typedData (EIP-712) and POST {address, signature, deadline} here; CoPay pays the gas.",
            typedData: td,
          },
          (_k, v) => (typeof v === "bigint" ? v.toString() : v),
        ),
      ),
    );
  });

  app.post("/v1/onboard/:rail", async (c) => {
    const railId = c.req.param("rail");
    const x = ctx(railId);
    if (!x) return c.json({ error: "onboarding_not_supported_on_rail" }, 400);
    const body = (await c.req.json().catch(() => ({}))) as { address?: string; signature?: Hex; deadline?: string; faucet?: boolean; transaction?: string };
    const r = x.r;
    if (r.kind === "hedera" ? !body.transaction : !body.signature || !body.deadline)
      return c.json({ error: r.kind === "hedera" ? "address, transaction required" : "address, signature, deadline required" }, 400);
    if (!body.address || !isAddress(body.address)) return c.json({ error: "address required" }, 400);
    const owner = getAddress(body.address);
    const last = recent.get(`${railId}:${owner}`) ?? 0;
    if (o.now() - last < COOLDOWN_MS) return c.json({ error: "rate_limited", retryAfterSeconds: Math.ceil((last + COOLDOWN_MS - o.now()) / 1000) }, 429);
    const hourAgo = o.now() - 3_600_000;
    const used = (window.get(railId) ?? []).filter((t) => t > hourAgo);
    window.set(railId, used);
    if (used.length >= (r.maxPerHour ?? 30)) return c.json({ error: "onboarding_budget_exhausted", retryAfterSeconds: Math.ceil((used[0]! + 3_600_000 - o.now()) / 1000) }, 429);
    const t = x.s.transport;
    if (r.kind === "hedera") {
      const fee = lastCost.get(railId) ?? o.sponsorEstimate ?? 50_000n;
      const mode = o.sponsor ?? (o.sponsorFrom ? "profit" : "always");
      if (mode === "never" || (mode === "profit" && (o.sponsorFrom?.(railId) ?? 0n) < fee))
        return c.json(
          {
            error: "onboarding_not_sponsored",
            reason:
              (mode === "never"
                ? `CoPay doesn't pay approval fees on ${railId} (~$${Number(fee) / 1e6}).`
                : `CoPay pays approval fees only out of profit, and its profit on ${railId} is below the ~$${Number(fee) / 1e6} fee right now.`) +
              " Submit the allowance yourself from your account (the SDK and copay-mcp do this with payFee auto), or pay per request with x402: only pools need the approval.",
          },
          402,
        );
      recent.set(`${railId}:${owner}`, o.now());
      used.push(o.now());
      try {
        const { id, cost } = await r.submit(owner, body.transaction!);
        if (cost) {
          o.bookCost?.(railId, cost, `onboard:${owner}`, id);
          lastCost.set(railId, cost);
        }
        o.log("onboarded", { rail: railId, agent: owner, allowance: id });
        return c.json({ ok: true, txs: { allowance: id }, explorer: { allowance: r.explorerTx(id) } });
      } catch (e) {
        recent.delete(`${railId}:${owner}`);
        used.splice(used.lastIndexOf(o.now()), 1);
        if (badInput(e)) return c.json({ error: "invalid_transaction", reason: (e as Error).message }, 400);
        return c.json({ error: "onboarding_failed", reason: (e as Error).message }, 503);
      }
    }
    const deadline = BigInt(body.deadline!);
    const nonce = await read(x.s, "nonces", [owner]);
    const td = typedData(x.s, r, owner, nonce, deadline);
    const signer = await recoverTypedDataAddress({ ...td, signature: body.signature! }).catch(() => undefined);
    if (signer !== owner) return c.json({ error: "invalid_permit_signature" }, 400);
    recent.set(`${railId}:${owner}`, o.now());
    used.push(o.now());

    const txs: Record<string, string> = {};
    try {
      if (body.faucet && r.faucet && (await read(x.s, "balanceOf", [owner])) < 10_000_000n) {
        const f = await x.s.transport.send({ to: x.s.rail.token, data: encodeFunctionData({ abi: TestUSDAbi, functionName: "faucet", args: [owner, FAUCET_AMOUNT] }) });
        txs.faucet = f.hash;
      }
      const sig = parseSignature(body.signature!);
      const v = Number(sig.v ?? BigInt(27 + (sig.yParity ?? 0)));
      const p = await x.s.transport.send({ to: x.s.rail.token, data: encodePermit(owner, x.s.rail.settlement, { v, r: sig.r, s: sig.s, deadline, value: maxUint256 }) });
      if (p.status !== "success") throw new Error(`permit reverted (${p.hash})`);
      txs.permit = p.hash;
    } catch (e) {
      recent.delete(`${railId}:${owner}`);
      used.splice(used.lastIndexOf(o.now()), 1);
      return c.json({ error: "onboarding_failed", reason: (e as Error).message, txs }, 503);
    }
    o.log("onboarded", { rail: railId, agent: owner, ...txs });
    return c.json({ ok: true, txs, explorer: t.explorerTx ? Object.fromEntries(Object.entries(txs).map(([k, h]) => [k, t.explorerTx!(h as Hex)])) : undefined });
  });
}
