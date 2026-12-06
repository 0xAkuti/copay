import { describe, expect, it } from "vitest";
import { providerNetwork, providerNetworkKey, providerNetworkName } from "../src/lib/provider-network.ts";

describe("provider payment network", () => {
  it.each([
    ["eip155:8453", "base", "Base"],
    ["eip155:84532", "base", "Base"],
    ["hedera:mainnet", "hedera", "Hedera"],
    ["hedera:testnet", "hedera", "Hedera"],
    ["hedera:previewnet", "hedera", "Hedera"],
    ["eip155:295", "hedera", "Hedera"],
    ["eip155:296", "hedera", "Hedera"],
    ["eip155:297", "hedera", "Hedera"],
  ])("identifies %s from explicit provider metadata", (network, key, label) => {
    expect(providerNetwork({ source: "submitted", upstreamNetwork: network })).toEqual({ key, label, network });
  });

  it.each([
    { source: "public-feed", kind: "http" },
    { source: "curated:Base", kind: "public_json" },
  ])("does not label a public feed as an upstream payment route ($source / $kind)", resource => {
    expect(providerNetwork({ ...resource, upstreamNetwork: "eip155:8453" })).toBeNull();
    expect(providerNetworkKey(resource)).toBeNull();
    expect(providerNetworkName(resource)).toBeNull();
  });

  it.each([undefined, "eip155:999999", "__proto__"])("keeps an undisclosed or unsupported network unknown (%s)", upstreamNetwork => {
    // The discovery source is not evidence that the provider takes payment on that network.
    expect(providerNetwork({ source: "bazaar:hedera.example", upstreamNetwork })).toEqual({
      key: "unknown", label: "Unknown network", network: upstreamNetwork ?? "",
    });
  });

  it.each([
    ["eip155:295", "hedera", "Hedera"],
    ["eip155:999999", "unknown", "Unknown network"],
    ["", "unknown", "Unknown network"],
  ])("explicit metadata takes precedence over the legacy Base source (%s)", (network, key, label) => {
    expect(providerNetwork({ source: "curated:Base", upstreamNetwork: network })).toEqual({ key, label, network });
  });

  it("uses only the exact legacy curated:Base source when network metadata is absent", () => {
    expect(providerNetwork({ source: "curated:Base" })).toEqual({ key: "base", label: "Base", network: "" });
    for (const source of ["curated:base", "curated:Base mirror", "bazaar:Base"]) {
      expect(providerNetworkKey({ source })).toBe("unknown");
    }
  });

  it("gives filters and badges the same family while retaining the exact reported network", () => {
    const resource = { source: "submitted", upstreamNetwork: " eip155:84532 " };
    expect(providerNetworkKey(resource)).toBe("base");
    expect(providerNetworkName(resource)).toBe("Base");
    expect(providerNetwork(resource)?.network).toBe("eip155:84532");
  });
});
