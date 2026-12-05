import { describe, expect, it } from "vitest";
import { agentRegistrationKey, dnsEncode, erc7930, parsePaymentPreference, paymentPreference } from "../src/encoding.ts";

describe("ENS encodings", () => {
  it("matches the ENSIP-31 example (USDC Ethereum, USDC Base, native ETH)", () => {
    const v = paymentPreference([
      { chainId: 1, token: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48" },
      { chainId: 8453, token: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" },
      { chainId: 1 },
    ]);
    expect(v).toBe("0x00010000010114a0b86991c6218b36c1d19d4a2e9eb0ce3606eb480001000002210514833589fcd6edb6e08f4c7c32d4f71b54bda0291300010000010100");
    expect(parsePaymentPreference(v)).toEqual([
      { chainId: 1n, token: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48" },
      { chainId: 8453n, token: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" },
      { chainId: 1n, token: undefined },
    ]);
  });

  it("matches the ENSIP-25 ERC-8004 example key", () => {
    expect(agentRegistrationKey(1, "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432", 167)).toBe(
      "agent-registration[0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432][167]",
    );
  });

  it("encodes Tachi and Hedera chain references and DNS names", () => {
    expect(erc7930(1413695561).slice(0, 20)).toBe("0x000100000454434849");
    expect(erc7930(295)).toBe("0x0001000002012700");
    expect(dnsEncode("copayagent.eth")).toBe("0x0a636f7061796167656e740365746800");
  });
});
