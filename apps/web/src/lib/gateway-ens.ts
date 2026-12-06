import { GATEWAYS, GATEWAY_ENS, type GatewayEnvironment } from "./gateway-config";
import { isRecord } from "./gateway";

export type EnsCheck = { check: string; ok: boolean; detail?: string };
export type GatewayEns = {
  name: string;
  checkedAt: number | null;
  checks: EnsCheck[];
  ok: boolean;
  services: { name: string; resource: string }[];
};

// Never turn a response for the other environment or an empty report into a passing identity.
export function readGatewayEns(value: unknown, environment: GatewayEnvironment): GatewayEns {
  if (!isRecord(value) || value.name !== GATEWAY_ENS[environment] || value.chain !== "mainnet" ||
    (isRecord(value.instance) && value.instance.gateway !== GATEWAYS[environment])) {
    throw new Error("The ENS identity does not match the selected gateway.");
  }
  const self = isRecord(value.selfCheck) ? value.selfCheck : undefined;
  const checks: EnsCheck[] = [];
  if (self) {
    if (!Array.isArray(self.checks) || !self.checks.every(c => isRecord(c) && typeof c.check === "string" && typeof c.ok === "boolean" && (c.detail === undefined || typeof c.detail === "string"))) {
      throw new Error("The gateway returned an unreadable ENS report.");
    }
    checks.push(...self.checks as EnsCheck[]);
  }
  const checkedAt = typeof self?.at === "number" && Number.isSafeInteger(self.at) && self.at > 0 && Number.isFinite(new Date(self.at).getTime()) ? self.at : null;
  const parent = `services.${value.name}`;
  const services = isRecord(value.services) && value.services.parent === parent && Array.isArray(value.services.names)
    ? value.services.names.filter((s): s is { name: string; resource: string } => isRecord(s) && typeof s.resource === "string" && typeof s.name === "string" && s.name.endsWith(`.${parent}`) && /^[a-z0-9-]+$/.test(s.name.slice(0, -parent.length - 1)))
    : [];
  return { name: GATEWAY_ENS[environment], checkedAt, checks, ok: self?.ok === true && checks.length > 0 && checks.every(c => c.ok), services };
}

export function ensReportState(report: GatewayEns | null, now = Date.now()): "unavailable" | "stale" | "passed" | "attention" {
  if (!report || report.checkedAt === null || report.checks.length === 0) return "unavailable";
  if (now - report.checkedAt > 10 * 60_000 || report.checkedAt > now + 60_000) return "stale";
  return report.ok ? "passed" : "attention";
}

export function ensMcpConfig(environment: GatewayEnvironment) {
  return JSON.stringify({ mcpServers: { copay: {
    command: "npx", args: ["-y", "copay-mcp"],
    env: { COPAY_ENS: GATEWAY_ENS[environment], ENS_CHAIN: "mainnet", COPAY_HEDERA_NETWORK: environment },
  } } }, null, 2);
}
