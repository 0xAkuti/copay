import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { gatewayJson } from "@/lib/gateway";
import { useGatewayEnvironment } from "@/lib/gateway-environment";
import { readGatewayEns, type GatewayEns } from "@/lib/gateway-ens";

const EnsContext = createContext<{
  report: GatewayEns | null; loading: boolean; error: string; refresh: () => void;
} | null>(null);

export function GatewayEnsProvider({ children }: { children: ReactNode }) {
  const { environment } = useGatewayEnvironment();
  const [report, setReport] = useState<GatewayEns | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let disposed = false;
    let request: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function refresh() {
      if (disposed || request || document.hidden) return;
      request = new AbortController();
      setLoading(true);
      try {
        const data = readGatewayEns(await gatewayJson("/v1/ens", { signal: request.signal }, environment), environment);
        if (!disposed) { setReport(data); setError(""); }
      } catch (cause) {
        if (!disposed) { setReport(null); setError(cause instanceof Error ? cause.message : "ENS status is unavailable."); }
      } finally {
        request = null;
        if (!disposed) {
          setLoading(false);
          if (!document.hidden) timer = setTimeout(refresh, 60_000);
        }
      }
    }
    function visible() { clearTimeout(timer); if (!document.hidden) void refresh(); }
    document.addEventListener("visibilitychange", visible);
    void refresh();
    return () => { disposed = true; clearTimeout(timer); request?.abort(); document.removeEventListener("visibilitychange", visible); };
  }, [environment, revision]);
  return <EnsContext.Provider value={{ report, loading, error, refresh: () => setRevision(r => r + 1) }}>{children}</EnsContext.Provider>;
}

export function useGatewayEns() {
  const context = useContext(EnsContext);
  if (!context) throw new Error("GatewayEnsProvider is required.");
  return context;
}
