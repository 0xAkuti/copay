import { describe, expect, it } from "vitest";
import { GATEWAYS, GATEWAY_ENS, ensProfileUrl, ensVerifyUrl, type GatewayEnvironment } from "../src/lib/gateway-config";
import { ensMcpConfig, ensReportState, readGatewayEns } from "../src/lib/gateway-ens";
import { integrationPrompt } from "../src/lib/gateway";

const now = 1_796_565_000_000;
function response(environment: GatewayEnvironment = "mainnet") {
  const name = GATEWAY_ENS[environment];
  return {
    name, chain: "mainnet", instance: { gateway: GATEWAYS[environment] },
    selfCheck: { at: now, ok: true, checks: [{ check: "gateway", ok: true, detail: GATEWAYS[environment] }] },
    services: { parent: `services.${name}`, names: [{ resource: "coingecko-onchain-pools", name: `coingecko-onchain-pools.services.${name}` }] },
  };
}

describe("ENS gateway identity", () => {
  it.each(["mainnet", "testnet"] as const)("keeps %s discovery, prompts, reports and MCP configuration together", environment => {
    const report = readGatewayEns(response(environment), environment);
    expect(report.name).toBe(GATEWAY_ENS[environment]);
    expect(ensReportState(report, now)).toBe("passed");
    expect(ensVerifyUrl(environment)).toBe(`${GATEWAYS[environment]}/v1/verify/${GATEWAY_ENS[environment]}`);
    const mcp = JSON.parse(ensMcpConfig(environment)).mcpServers.copay;
    expect(mcp.env).toEqual({ COPAY_ENS: GATEWAY_ENS[environment], ENS_CHAIN: "mainnet", COPAY_HEDERA_NETWORK: environment });
    expect(mcp.env).not.toHaveProperty("COPAY_URL");
    expect(mcp.env).not.toHaveProperty("COPAY_AGENT_KEY");
    expect(integrationPrompt(undefined, environment)).toContain(`pool.${GATEWAY_ENS[environment]}`);
    expect(integrationPrompt(undefined, environment)).toContain(GATEWAYS[environment]);
  });

  it("rejects cross-network responses and unexpected ENS chains or gateways", () => {
    expect(() => readGatewayEns(response("mainnet"), "testnet")).toThrow(/does not match/);
    expect(() => readGatewayEns({ ...response(), chain: "sepolia" }, "mainnet")).toThrow();
    expect(() => readGatewayEns({ ...response(), instance: { gateway: "https://unrelated.example" } }, "mainnet")).toThrow();
    expect(() => readGatewayEns(null, "mainnet")).toThrow();
  });

  it("never treats empty, malformed, failed or stale checks as a current pass", () => {
    expect(ensReportState(readGatewayEns({ ...response(), selfCheck: undefined }, "mainnet"), now)).toBe("unavailable");
    expect(ensReportState(readGatewayEns({ ...response(), selfCheck: { at: now, ok: true, checks: [] } }, "mainnet"), now)).toBe("unavailable");
    expect(() => readGatewayEns({ ...response(), selfCheck: { at: now, ok: true, checks: [{ check: "gateway", ok: "true" }] } }, "mainnet")).toThrow();
    const report = readGatewayEns({ ...response(), selfCheck: { at: now, ok: true, checks: [{ check: "payee", ok: false }] } }, "mainnet");
    expect(ensReportState(report, now)).toBe("attention");
    expect(ensReportState(report, now + 600_001)).toBe("stale");
    expect(ensReportState(report, now - 60_001)).toBe("stale");
    expect(ensReportState({ ...report, checkedAt: null }, now)).toBe("unavailable");
  });

  it("uses only reported service names in the selected gateway namespace", () => {
    const data = response();
    data.services.names.push(
      { resource: "wrong-network", name: "foo.services.testnet.copayagent.eth" },
      { resource: "wrong-parent", name: "foo.services.attacker.eth" },
      { resource: "nested", name: "foo.bar.services.copayagent.eth" },
      { resource: "url", name: "https://attacker.example/.services.copayagent.eth" },
    );
    expect(readGatewayEns(data, "mainnet").services).toEqual([response().services.names[0]]);
    expect(readGatewayEns({ ...data, services: undefined }, "mainnet").services).toEqual([]);
    expect(ensProfileUrl("coingecko-onchain-pools.services.copayagent.eth")).toBe("https://app.ens.domains/coingecko-onchain-pools.services.copayagent.eth");
  });
});
