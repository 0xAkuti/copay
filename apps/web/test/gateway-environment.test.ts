import { afterEach, describe, expect, it, vi } from "vitest";
import { GATEWAYS, environmentPath, isGatewayEnvironment } from "../src/lib/gateway-config";
import { gatewayJson, integrationPrompt, resourceUrl, type CatalogResource } from "../src/lib/gateway";
import { readGatewayPreference, saveGatewayPreference } from "../src/lib/gateway-preference";

const resource: CatalogResource = {
  id: "shared-report",
  title: "Shared report",
  description: "A report for matching requests",
  method: "GET",
  endpoint: "https://copay-testnet.akuti.xyz/v1/r/shared-report",
  upstream: "https://provider.example/report",
  upstreamPriceUsd: "0.01",
  buyNowPriceUsd: "0.0115",
  defaultMaxAgeSeconds: 60,
  ttlSeconds: 3600,
  example: { query: { symbol: "BTC/USD", label: "one & two" } },
  tags: [],
  source: "submitted",
};

afterEach(() => vi.unstubAllGlobals());

describe("gateway environment isolation", () => {
  it("shares entry and site preferences while giving explicit URLs priority", () => {
    const storage = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    });
    expect(readGatewayPreference()).toBe("mainnet");
    saveGatewayPreference("testnet");
    expect(readGatewayPreference()).toBe("testnet");
    expect(readGatewayPreference("?network=mainnet&view=activity")).toBe("mainnet");
    expect(readGatewayPreference("?network=invalid")).toBe("testnet");
  });

  it("works with blocked browser storage and rejects invalid stored environments", () => {
    vi.stubGlobal("localStorage", { getItem: () => "dev" });
    expect(readGatewayPreference()).toBe("mainnet");
    vi.stubGlobal("localStorage", {
      getItem: () => { throw new Error("Storage blocked"); },
      setItem: () => { throw new Error("Storage blocked"); },
    });
    expect(readGatewayPreference()).toBe("mainnet");
    expect(readGatewayPreference("?network=testnet")).toBe("testnet");
    expect(() => saveGatewayPreference("testnet")).not.toThrow();
  });

  it("accepts only the two configured environment names", () => {
    expect(isGatewayEnvironment("mainnet")).toBe(true);
    expect(isGatewayEnvironment("testnet")).toBe(true);
    for (const value of [undefined, null, "", "Mainnet", "dev", "../testnet", "https://other.example"])
      expect(isGatewayEnvironment(value)).toBe(false);
  });

  it("replaces the environment without dropping the route, query or fragment", () => {
    const path = environmentPath("/catalog/activity?view=activity&network=mainnet&note=a%26b#recent-purchases", "testnet");
    const url = new URL(path, "https://copay.akuti.xyz");
    expect(url.pathname).toBe("/catalog/activity");
    expect(url.hash).toBe("#recent-purchases");
    expect(url.searchParams.getAll("network")).toEqual(["testnet"]);
    expect(url.searchParams.get("view")).toBe("activity");
    expect(url.searchParams.get("note")).toBe("a&b");
  });

  it.each(["mainnet", "testnet"] as const)("routes read and submission requests only through the selected %s proxy", async environment => {
    const fetcher = vi.fn(async () => Response.json({ ok: true }));
    vi.stubGlobal("fetch", fetcher);
    const controller = new AbortController();
    await gatewayJson("/v1/quote/shared-report?symbol=BTC%2FUSD", { signal: controller.signal }, environment);
    const payload = JSON.stringify({ url: "https://provider.example/report", ens: "provider.eth", dryRun: true });
    await gatewayJson("/v1/upstreams", { method: "POST", body: payload, headers: { "Content-Type": "application/json" } }, environment);
    expect(fetcher).toHaveBeenNthCalledWith(1, `/api/gateway/${environment}/v1/quote/shared-report?symbol=BTC%2FUSD`, expect.objectContaining({
      credentials: "omit", cache: "no-store", signal: expect.any(AbortSignal),
    }));
    expect(fetcher).toHaveBeenNthCalledWith(2, `/api/gateway/${environment}/v1/upstreams`, expect.objectContaining({
      method: "POST", body: payload, credentials: "omit",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
    }));
  });

  it("defaults requests to mainnet when no environment is supplied", async () => {
    const fetcher = vi.fn(async () => Response.json({ resources: [] }));
    vi.stubGlobal("fetch", fetcher);
    await gatewayJson("/v1/catalog");
    expect(fetcher).toHaveBeenCalledWith("/api/gateway/mainnet/v1/catalog", expect.anything());
  });

  it.each(["mainnet", "testnet"] as const)("keeps copied resource and skill URLs on %s", environment => {
    const url = new URL(resourceUrl(resource, resource.example.query, environment));
    expect(url.origin).toBe(GATEWAYS[environment]);
    expect(url.pathname).toBe("/v1/r/shared-report");
    expect(url.searchParams.get("symbol")).toBe("BTC/USD");
    expect(url.searchParams.get("label")).toBe("one & two");
    const prompt = integrationPrompt(resource, environment);
    expect(prompt).toContain(`${GATEWAYS[environment]}/SKILL.md`);
    expect(prompt).toContain(`Request: GET ${url}`);
    expect(prompt).not.toContain(GATEWAYS[environment === "mainnet" ? "testnet" : "mainnet"]);
  });
});
