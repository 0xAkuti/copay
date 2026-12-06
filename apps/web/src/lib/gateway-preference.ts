import { isGatewayEnvironment, type GatewayEnvironment } from "./gateway-config";

const storageKey = "copay.gateway-environment.v1";

// Shared by the static entry screen and the React site, without loading React.
export function readGatewayPreference(search = ""): GatewayEnvironment {
  const requested = new URLSearchParams(search).get("network");
  if (isGatewayEnvironment(requested)) return requested;
  try {
    const saved = localStorage.getItem(storageKey);
    if (isGatewayEnvironment(saved)) return saved;
  } catch { /* The URL still works when browser storage is unavailable. */ }
  return "mainnet";
}

export function saveGatewayPreference(environment: GatewayEnvironment) {
  try { localStorage.setItem(storageKey, environment); } catch { /* Storage is optional. */ }
}
