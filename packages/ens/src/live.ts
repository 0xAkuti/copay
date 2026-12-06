import { encodeFunctionData, type Hex } from "viem";
import { permissionedResolverAbi } from "./contracts.ts";

/**
 * The records the CoPay agent keeps current itself (`copay.pricing`, `copay.stats`), built from the gateway's
 * public descriptor and books. Kept compact: every byte is stored on L1.
 */
export async function liveRecords(gatewayUrl: string, fetcher: typeof fetch = fetch): Promise<Record<"copay.pricing" | "copay.stats", string>> {
  const gw = gatewayUrl.replace(/\/$/, "");
  const [d, s] = await Promise.all([
    fetcher(`${gw}/`).then((r) => r.json() as Promise<{ pricing: { feeBps: number; feeMin: string; priceFloor: string; floorBps: number } }>),
    fetcher(`${gw}/v1/stats`).then(
      (r) => r.json() as Promise<{ purchases: number; consumers: number; savingsUsd: string; rails: Array<{ id: string; books: { cashIn: string; costs: string; profit: string } }> }>,
    ),
  ]);
  const usd = (micros: string) => (Number(micros) / 1e6).toString();
  const updatedAt = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  const pricing = {
    feeBps: d.pricing.feeBps,
    feeMinUsd: usd(d.pricing.feeMin),
    floorBps: d.pricing.floorBps,
    floorUsd: usd(d.pricing.priceFloor),
    rule: "k-th consumer pays max(C/k, floor) + fee; earlier consumers rebated to the same share",
    updatedAt,
  };
  const stats = {
    purchases: s.purchases,
    consumers: s.consumers,
    savingsUsd: s.savingsUsd,
    books: Object.fromEntries(s.rails.map((r) => [r.id, { cashIn: r.books.cashIn, costs: r.books.costs, profit: r.books.profit }])),
    source: `${gw}/v1/stats`,
    updatedAt,
  };
  return { "copay.pricing": JSON.stringify(pricing), "copay.stats": JSON.stringify(stats) };
}

/** One resolver multicall that sets the live records (the operator holds setter roles for exactly these keys). */
export function liveRecordsCall(dnsName: Hex, records: Record<string, string>): Hex {
  const calls = Object.entries(records).map(([k, v]) => encodeFunctionData({ abi: permissionedResolverAbi, functionName: "setText", args: [dnsName, k, v] }));
  return encodeFunctionData({ abi: permissionedResolverAbi, functionName: "multicall", args: [calls] });
}
