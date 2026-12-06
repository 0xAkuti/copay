import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router";
import { GATEWAYS, isGatewayEnvironment, type GatewayEnvironment } from "./gateway-config";

const storageKey = "copay.gateway-environment.v1";
function savedEnvironment(): GatewayEnvironment {
  try {
    const saved = localStorage.getItem(storageKey);
    if (isGatewayEnvironment(saved)) return saved;
  } catch { /* The URL and in-memory selection still work without storage. */ }
  return "mainnet";
}
const GatewayContext = createContext<{
  environment: GatewayEnvironment;
  gateway: string;
  setEnvironment: (environment: GatewayEnvironment) => void;
} | null>(null);

export function GatewayEnvironmentProvider({ children }: { children: ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [preferred, setPreferred] = useState(savedEnvironment);
  const requested = new URLSearchParams(location.search).get("network");
  const environment = isGatewayEnvironment(requested) ? requested : preferred;
  useEffect(() => {
    setPreferred(environment);
    try { localStorage.setItem(storageKey, environment); } catch { /* Storage is optional. */ }
  }, [environment]);
  const setEnvironment = useCallback((next: GatewayEnvironment) => {
    setPreferred(next);
    const params = new URLSearchParams(location.search);
    params.set("network", next);
    navigate({ pathname: location.pathname, search: params.toString(), hash: location.hash }, { replace: true });
  }, [location.pathname, location.search, location.hash, navigate]);
  return <GatewayContext.Provider value={{ environment, gateway: GATEWAYS[environment], setEnvironment }}>{children}</GatewayContext.Provider>;
}

export function useGatewayEnvironment() {
  const value = useContext(GatewayContext);
  if (!value) throw new Error("GatewayEnvironmentProvider is required.");
  return value;
}
