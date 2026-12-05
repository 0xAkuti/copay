import { AccountAllowanceApproveTransaction, AccountId, Hbar, PublicKey, TokenId, Transaction, TransferTransaction, type Client } from "@hiero-ledger/sdk";
import { x402Client, type PaymentPolicy } from "@x402/core/client";
import { wrapFetchWithPayment } from "@x402/fetch";
import { PrivateKey, createClientHederaSigner } from "@x402/hedera";
import { ExactHederaScheme } from "@x402/hedera/exact/client";
import { OnboardingError, type NativeOnboarding } from "./onboard.ts";
import type { Fetcher, UpstreamPayOption, UpstreamPayments } from "./upstream.ts";

export type HederaNet = "testnet" | "mainnet";

export const HEDERA = {
  testnet: {
    caip2: "hedera:testnet" as const,
    rail: "hedera-testnet",
    usdc: "0.0.429274",
    mirror: "https://testnet.mirrornode.hedera.com",
    facilitator: "https://api.testnet.blocky402.com",
    explorer: "https://hashscan.io/testnet",
  },
  mainnet: {
    caip2: "hedera:mainnet" as const,
    rail: "hedera",
    usdc: "0.0.456858",
    mirror: "https://mainnet.mirrornode.hedera.com",
    facilitator: "https://api.blocky402.com",
    explorer: "https://hashscan.io/mainnet",
  },
} satisfies Record<HederaNet, unknown>;

/** Resolves Hedera account ids to EVM addresses via the mirror node (cached). */
export function mirrorResolver(net: HederaNet, fetcher: Fetcher = fetch) {
  const cache = new Map<string, string>();
  return async (accountId: string): Promise<string> => {
    if (/^0x[0-9a-fA-F]{40}$/.test(accountId)) return accountId.toLowerCase();
    const hit = cache.get(accountId);
    if (hit) return hit;
    const r = await fetcher(`${HEDERA[net].mirror}/api/v1/accounts/${accountId}`);
    if (!r.ok) return accountId;
    const evm = ((await r.json()) as { evm_address?: string }).evm_address?.toLowerCase() ?? accountId;
    cache.set(accountId, evm);
    return evm;
  };
}

/** Facilitator fee payer advertised in /supported (Blocky402 sponsors the HBAR fee). */
export async function facilitatorFeePayer(facilitatorUrl: string, caip2: string, fetcher: Fetcher = fetch): Promise<string> {
  const r = await fetcher(`${facilitatorUrl.replace(/\/$/, "")}/supported`);
  if (!r.ok) throw new Error(`facilitator /supported ${r.status}`);
  const s = (await r.json()) as { kinds?: Array<{ network: string; scheme: string; extra?: { feePayer?: string } }> };
  const k = s.kinds?.find((x) => x.network === caip2 && x.scheme === "exact" && x.extra?.feePayer);
  if (!k?.extra?.feePayer) throw new Error(`facilitator has no exact/${caip2} fee payer`);
  return k.extra.feePayer;
}

/**
 * CoPay's own x402 wallet for paying upstream Hedera services (the reselling side), in the assets
 * `pay` lists for this network (USDC, HBAR), preferred one first. Every payment is capped twice:
 * in USD at the current rate (policy) and in atomic units (spend controls), so a mispriced or
 * repriced upstream can never drain the treasury.
 */
export function hederaUpstreamFetch(o: { net: HederaNet; accountId: string; privateKeyHex: string; pay: UpstreamPayments; baseFetch?: Fetcher }): Fetcher {
  const key = PrivateKey.fromStringECDSA(o.privateKeyHex.replace(/^0x/, ""));
  const network = HEDERA[o.net].caip2;
  const signer = createClientHederaSigner(o.accountId, key, { network });
  const client = x402Client.fromConfig({
    schemes: [{ network, client: new ExactHederaScheme(signer) }],
    policies: [o.pay.policy as PaymentPolicy],
    spendControls: {
      allowedAssets: o.pay.options.filter((p) => p.network === network).map((p) => ({ network, asset: p.asset, maxAmountPerPayment: p.maxAtomic.toString() })),
    },
  });
  return wrapFetchWithPayment((o.baseFetch ?? fetch) as typeof fetch, client) as Fetcher;
}

/** How CoPay pays Hedera upstreams: USDC first, then HBAR valued at the network's exchange rate. */
export function hederaPayOptions(net: HederaNet, maxCost: bigint, hbar: { tinybarCost(t: bigint): bigint | undefined; usdToTinybar(usd: bigint): bigint | undefined }): UpstreamPayOption[] {
  const network = HEDERA[net].caip2;
  // HBAR's atomic backstop: 3× the USD cap at today's rate (the policy enforces the live USD cap).
  const hbarCap = hbar.usdToTinybar(maxCost * 3n);
  return [
    { network, asset: HEDERA[net].usdc, label: `USDC (${HEDERA[net].usdc})`, toUsd: (a) => a, maxAtomic: maxCost },
    ...(hbarCap ? [{ network, asset: "0.0.0", label: "HBAR", toUsd: (a: bigint) => hbar.tinybarCost(a), maxAtomic: hbarCap }] : []),
  ];
}

/**
 * Withdrawals on Hedera: a plain HTS USDC transfer from CoPay's account. Agents are identified by
 * their EVM address; the mirror node maps it back to the account id (alias or long-zero address).
 */
export function hederaUsdcPayout(o: { net: HederaNet; client: Client; from: string; fetcher?: Fetcher }) {
  const fetcher = o.fetcher ?? fetch;
  return async (agent: string, amount: bigint): Promise<string> => {
    const r = await fetcher(`${HEDERA[o.net].mirror}/api/v1/accounts/${agent}`);
    if (!r.ok) throw new Error(`no Hedera account for ${agent} (mirror ${r.status})`);
    const to = ((await r.json()) as { account?: string }).account;
    if (!to) throw new Error(`no Hedera account for ${agent}`);
    const usdc = TokenId.fromString(HEDERA[o.net].usdc);
    const tx = await new TransferTransaction()
      .addTokenTransfer(usdc, AccountId.fromString(o.from), -Number(amount))
      .addTokenTransfer(usdc, AccountId.fromString(to), Number(amount))
      .setTransactionMemo("CoPay credit withdrawal")
      .execute(o.client);
    const receipt = await tx.getReceipt(o.client);
    if (receipt.status.toString() !== "SUCCESS") throw new Error(`transfer ${receipt.status.toString()}`);
    return tx.transactionId.toString();
  };
}

/**
 * Gasless pool onboarding on Hedera. USDC has no permit, so the agent signs a native allowance
 * (AccountAllowanceApproveTransaction: its USDC, spender = the settlement contract) whose
 * transaction id names CoPay as fee payer; CoPay checks it, co-signs and submits, paying the HBAR.
 * The agent needs an ECDSA account whose EVM address is its key's address (the pledge signer).
 */
export function hederaOnboarding(o: {
  net: HederaNet;
  client: Client;
  feePayer: string;
  settlement: string;
  fetcher?: Fetcher;
  nodes?: string[];
  maxFeeHbar?: number;
  maxPerHour?: number;
  /** USDC an agent must hold before CoPay pays for its approval (micro-USDC, default 0.10). */
  minUsdc?: bigint;
  /** Converts the fee CoPay paid (tinybar) to micro-USD, to book it. */
  tinybarCost?: (tinybar: bigint) => bigint | undefined;
}): NativeOnboarding {
  const minUsdc = o.minUsdc ?? 100_000n;
  const fetcher = o.fetcher ?? fetch;
  const mirror = HEDERA[o.net].mirror;
  const usdc = HEDERA[o.net].usdc;
  const nodes = o.nodes ?? ["0.0.3", "0.0.4", "0.0.5"];
  const maxFee = new Hbar(o.maxFeeHbar ?? 2);
  const get = async <T>(path: string): Promise<T | undefined> => {
    const r = await fetcher(`${mirror}${path}`);
    return r.ok ? ((await r.json()) as T) : undefined;
  };
  let spender: string | undefined;
  const spenderId = async () => {
    spender ??= (await get<{ contract_id?: string }>(`/api/v1/contracts/${o.settlement}`))?.contract_id;
    if (!spender) throw new Error(`settlement ${o.settlement} not found on the mirror node`);
    return spender;
  };
  const accountOf = async (evm: string) => {
    const a = await get<{ account?: string; evm_address?: string; key?: { _type?: string; key?: string }; balance?: { tokens?: Array<{ token_id: string; balance: number }> } }>(`/api/v1/accounts/${evm}`);
    if (!a?.account) throw new OnboardingError(`no Hedera account has EVM address ${evm}; create one with this ECDSA key (e.g. send it HBAR) first`);
    if (a.evm_address?.toLowerCase() !== evm.toLowerCase() || a.key?._type !== "ECDSA_SECP256K1" || !a.key.key)
      throw new OnboardingError(`${a.account} must be an ECDSA account whose EVM address is ${evm} (pools charge the address that signs pledges)`);
    return { id: a.account, key: a.key.key, usdc: a.balance?.tokens?.find((t) => t.token_id === usdc) };
  };

  return {
    kind: "hedera",
    faucet: false,
    maxPerHour: o.maxPerHour,
    explorerTx: (id: string) => `${HEDERA[o.net].explorer}/transaction/${id}`,
    async prepare(owner: string) {
      const [acct, sp] = await Promise.all([accountOf(owner), spenderId()]);
      const al = await get<{ allowances?: Array<{ amount?: number }> }>(`/api/v1/accounts/${acct.id}/allowances/tokens?spender.id=${sp}&token.id=${usdc}`);
      return {
        kind: "hedera-allowance",
        account: acct.id,
        token: usdc,
        spender: sp,
        spenderEvm: o.settlement,
        amount: "1000000000",
        feePayer: o.feePayer,
        nodeAccountIds: nodes,
        maxTransactionFeeHbar: maxFee.toBigNumber().toNumber(),
        associated: !!acct.usdc,
        balance: String(acct.usdc?.balance ?? 0),
        allowance: String(al?.allowances?.[0]?.amount ?? 0),
        faucet: false,
        instructions:
          `Build an AccountAllowanceApproveTransaction: approveTokenAllowance(${usdc}, ${acct.id}, ${sp}, amount), transaction id generated for fee payer ${o.feePayer}, ` +
          `node ids ${nodes.join(",")}, max fee ${maxFee.toString()}; freeze, sign with your key, and POST {address, transaction: base64(bytes)} here within 2 minutes. CoPay pays the HBAR fee. ` +
          `USDC itself comes from your wallet (testnet: faucet.circle.com).`,
      };
    },
    async submit(owner: string, transactionBase64: string) {
      const [acct, sp] = await Promise.all([accountOf(owner), spenderId()]);
      let tx: Transaction;
      try {
        tx = Transaction.fromBytes(Buffer.from(transactionBase64, "base64"));
      } catch (e) {
        throw new OnboardingError(`transaction does not decode: ${(e as Error).message}`);
      }
      // Only an allowance of the agent's own USDC to the settlement contract, nothing else, at a bounded fee.
      if (!(tx instanceof AccountAllowanceApproveTransaction)) throw new OnboardingError("expected an AccountAllowanceApproveTransaction");
      if (tx.transactionId?.accountId?.toString() !== o.feePayer) throw new OnboardingError(`the transaction id must name fee payer ${o.feePayer}`);
      if (tx.hbarApprovals.length || tx.tokenNftApprovals.length || tx.tokenApprovals.length !== 1) throw new OnboardingError("exactly one token allowance expected");
      const a = tx.tokenApprovals[0]!;
      if (a.tokenId.toString() !== usdc) throw new OnboardingError(`token must be USDC ${usdc}`);
      if (a.ownerAccountId?.toString() !== acct.id) throw new OnboardingError(`owner must be your account ${acct.id}`);
      if (a.spenderAccountId?.toString() !== sp) throw new OnboardingError(`spender must be the settlement contract ${sp}`);
      if (tx.maxTransactionFee && tx.maxTransactionFee.toTinybars().greaterThan(maxFee.toTinybars())) throw new OnboardingError(`max fee above ${maxFee.toString()}`);
      if (!PublicKey.fromStringECDSA(acct.key).verifyTransaction(tx)) throw new OnboardingError(`not signed by ${acct.id}'s key`);
      // Each approval costs CoPay about $0.05 in HBAR: only for agents that can actually pay into pools.
      if (BigInt(acct.usdc?.balance ?? 0) < minUsdc) throw new OnboardingError(`hold at least ${Number(minUsdc) / 1e6} USDC (${usdc}) first`);
      await tx.signWithOperator(o.client);
      const res = await tx.execute(o.client);
      const receipt = await res.getReceipt(o.client);
      if (receipt.status.toString() !== "SUCCESS") throw new Error(`allowance ${receipt.status.toString()}`);
      const id = res.transactionId.toString();
      const fee = await res
        .getRecord(o.client)
        .then((r) => o.tinybarCost?.(BigInt(r.transactionFee.toTinybars().toString())))
        .catch(() => undefined);
      return { id, cost: fee };
    },
  };
}

/**
 * What Hedera gas costs CoPay in USD, for booking settlements and pricing pools. HBAR fees are
 * fixed in USD by the fee schedule and converted at the network's exchange rate, which the mirror
 * node publishes; the gas price comes from JSON-RPC. Both are refreshed hourly.
 *
 * Settlement gas, measured on testnet: ~55k per transaction + ~53.5k per member (HTS transferFrom,
 * nonce and daily-spend writes); a pool of 3 used 215,640 gas = 0.412 HBAR.
 */
export function hederaGas(o: { net: HederaNet; rpcUrl: string; fetcher?: Fetcher; now?: () => number; units?: { base: bigint; perMember: bigint } }) {
  const fetcher = o.fetcher ?? fetch;
  const now = o.now ?? Date.now;
  const units = o.units ?? { base: 55_000n, perMember: 53_500n };
  let usdPerHbarE8: bigint | undefined; // USD per HBAR × 1e8
  let gasPrice: bigint | undefined; // weibar per gas
  let at = 0;
  const refresh = async () => {
    const [rate, price] = await Promise.all([
      fetcher(`${HEDERA[o.net].mirror}/api/v1/network/exchangerate`).then((r) => r.json() as Promise<{ current_rate: { cent_equivalent: number; hbar_equivalent: number } }>),
      fetcher(o.rpcUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_gasPrice", params: [] }) }).then(
        (r) => r.json() as Promise<{ result: string }>,
      ),
    ]);
    usdPerHbarE8 = (BigInt(rate.current_rate.cent_equivalent) * 1_000_000n) / BigInt(rate.current_rate.hbar_equivalent);
    gasPrice = BigInt(price.result);
    at = now();
  };
  const fresh = () => {
    if (now() - at > 3_600_000) refresh().catch(() => undefined);
  };
  /** micro-USD for `gas` units at `price` weibar (1 HBAR = 1e18 weibar). */
  const usd = (gas: bigint, price: bigint) => (gas * price * usdPerHbarE8!) / 10n ** 20n;
  return {
    refresh,
    /** Gas a pool settlement costs, for pricing (undefined until the first refresh). */
    settleGas(): { base: bigint; perMember: bigint } | undefined {
      fresh();
      if (!usdPerHbarE8 || !gasPrice) return undefined;
      return { base: usd(units.base, gasPrice), perMember: usd(units.perMember, gasPrice) };
    },
    /** What a mined transaction cost, in micro-USD. */
    receiptCost(r: { gasUsed: bigint; effectiveGasPrice?: bigint }): bigint | undefined {
      fresh();
      const price = r.effectiveGasPrice ?? gasPrice;
      return usdPerHbarE8 && price ? usd(r.gasUsed, price) : undefined;
    },
    /** Tinybar amount in micro-USD (HAPI fees). */
    tinybarCost(tinybar: bigint): bigint | undefined {
      fresh();
      return usdPerHbarE8 ? (tinybar * usdPerHbarE8) / 10n ** 10n : undefined;
    },
    /** micro-USD in tinybar at the current rate. */
    usdToTinybar(micros: bigint): bigint | undefined {
      fresh();
      return usdPerHbarE8 ? (micros * 10n ** 10n) / usdPerHbarE8 : undefined;
    },
  };
}
