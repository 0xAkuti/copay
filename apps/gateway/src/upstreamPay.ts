/**
 * CoPay's own x402 wallet for buying upstream data (the reselling side). Agents pay CoPay on its
 * rails (Hedera USDC, Tachi); CoPay pays upstreams on whichever network they sell on: Hedera
 * (USDC, HBAR) and Base (USDC). One x402 client holds every network's scheme, and `pay` decides
 * which requirement it takes: only assets CoPay pays with, preferred first, within the USD cap
 * (and the request's own cap). The spend controls repeat the cap in atomic units as a backstop.
 */
import { x402Client, type PaymentPolicy, type SchemeRegistration } from "@x402/core/client";
import { wrapFetchWithPayment } from "@x402/fetch";
import type { LocalAccount } from "viem";
import type { Fetcher, UpstreamPayOption, UpstreamPayments } from "./upstream.ts";

export type UpstreamScheme = SchemeRegistration;

export function paidUpstreamFetch(o: { schemes: UpstreamScheme[]; pay: UpstreamPayments; baseFetch?: Fetcher }): Fetcher {
  const client = x402Client.fromConfig({
    schemes: o.schemes,
    policies: [o.pay.policy as PaymentPolicy],
    spendControls: {
      allowedAssets: o.pay.options.map((p) => ({ network: p.network as `${string}:${string}`, asset: p.asset, maxAmountPerPayment: p.maxAtomic.toString() })),
    },
  });
  return wrapFetchWithPayment((o.baseFetch ?? fetch) as typeof fetch, client) as Fetcher;
}

/** Base networks CoPay can buy on, with Circle's USDC. */
export const BASE = {
  mainnet: { caip2: "eip155:8453" as const, usdc: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", name: "Base" },
  sepolia: { caip2: "eip155:84532" as const, usdc: "0x036CbD53842c5426634e7929541eC2318f3dCF7e", name: "Base Sepolia" },
};
export type BaseNet = keyof typeof BASE;

/** Paying Base upstreams in USDC (EIP-3009 `exact`: CoPay signs, the upstream's facilitator pays gas). */
export async function baseUpstreamScheme(net: BaseNet, account: LocalAccount): Promise<UpstreamScheme> {
  const { ExactEvmScheme } = await import("@x402/evm/exact/client");
  return { network: BASE[net].caip2, client: new ExactEvmScheme(account as never) as never };
}

export function basePayOptions(net: BaseNet, maxCost: bigint): UpstreamPayOption[] {
  return [{ network: BASE[net].caip2, asset: BASE[net].usdc, label: `USDC on ${BASE[net].name}`, toUsd: (a) => a, maxAtomic: maxCost }];
}
