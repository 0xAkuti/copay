import { describe, expect, it, vi } from "vitest";
import { CoPayEngine, usd } from "@copay/core";
import { createGateway } from "../src/app.ts";
import { PUBLIC_FEEDS } from "../src/feeds.ts";
import { Rails } from "../src/payments.ts";
import { Catalog, Upstream, type Resource } from "../src/upstream.ts";

const BASE = "https://copay.test";

function paidResource(overrides: Partial<Resource> = {}): Resource {
  return {
    id: "provider-report",
    title: "Provider report",
    description: "A shared market report",
    method: "GET",
    url: "https://provider.example/report",
    kind: "x402",
    cost: usd("0.01"),
    ttlMs: 86_400_000,
    defaultMaxAgeMs: 60_000,
    source: "submitted",
    ...overrides,
  };
}

async function readCatalog(resources: Resource[]) {
  const noFetch = vi.fn(async () => { throw new Error("Catalog reads must not call or pay upstreams"); });
  const gw = createGateway({
    engine: new CoPayEngine(),
    rails: new Rails([]),
    catalog: new Catalog(resources),
    upstream: new Upstream(noFetch, noFetch),
    settlements: new Map(),
    publicUrl: BASE,
    hostedMcp: false,
  });
  const response = await gw.app.request(`${BASE}/v1/catalog`);
  expect(response.status).toBe(200);
  const body = await response.json() as { resources: Record<string, unknown>[] };
  expect(noFetch).not.toHaveBeenCalled();
  return body.resources;
}

describe("catalog upstream payment metadata", () => {
  it.each([
    ["eip155:8453", "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"],
    ["hedera:mainnet", "0.0.456858"],
  ])("exposes the recorded x402 network %s and asset", async (upstreamNetwork, upstreamAsset) => {
    const [resource] = await readCatalog([paidResource({ upstreamNetwork, upstreamAsset })]);
    expect(resource).toMatchObject({
      id: "provider-report",
      endpoint: `${BASE}/v1/r/provider-report`,
      kind: "x402",
      upstreamNetwork,
      upstreamAsset,
      upstreamPriceUsd: "0.01",
      buyNowPriceUsd: "0.0115",
    });
  });

  it("identifies public HTTP feeds without inventing an upstream payment network", async () => {
    const resources = await readCatalog(PUBLIC_FEEDS);
    expect(resources).toHaveLength(PUBLIC_FEEDS.length);
    for (const resource of resources) {
      expect(resource).toMatchObject({ kind: "http", source: "public-feed" });
      expect(resource).not.toHaveProperty("upstreamNetwork");
      expect(resource).not.toHaveProperty("upstreamAsset");
    }
  });

  it("omits missing x402 payment metadata instead of inferring it from the source", async () => {
    const [resource] = await readCatalog([paidResource({ source: "curated:Base" })]);
    expect(resource).toMatchObject({ kind: "x402", source: "curated:Base" });
    expect(resource).not.toHaveProperty("upstreamNetwork");
    expect(resource).not.toHaveProperty("upstreamAsset");
  });
});
