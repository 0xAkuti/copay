export const GATEWAYS = {
  mainnet: "https://copay-mainnet.akuti.xyz",
  testnet: "https://copay-testnet.akuti.xyz",
} as const;

export type GatewayEnvironment = keyof typeof GATEWAYS;
// Both gateway identities are registered on Ethereum mainnet.
export const GATEWAY_ENS = {
  mainnet: "copayagent.eth",
  testnet: "testnet.copayagent.eth",
} as const;
export const ensProfileUrl = (name: string) => `https://app.ens.domains/${encodeURIComponent(name)}`;
export const ensVerifyUrl = (environment: GatewayEnvironment, name = GATEWAY_ENS[environment] as string) => `${GATEWAYS[environment]}/v1/verify/${encodeURIComponent(name)}`;
export const environmentLabel = (environment: GatewayEnvironment) => environment === "mainnet" ? "Mainnet" : "Testnet";
export function isGatewayEnvironment(value: unknown): value is GatewayEnvironment {
  return value === "mainnet" || value === "testnet";
}
export function gatewayProxy(environment: GatewayEnvironment) {
  return `/api/gateway/${environment}`;
}
export function environmentPath(path: string, environment: GatewayEnvironment) {
  const url = new URL(path, "https://copay.akuti.xyz");
  url.searchParams.set("network", environment);
  return `${url.pathname}${url.search}${url.hash}`;
}
