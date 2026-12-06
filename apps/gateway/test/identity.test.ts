import { describe, expect, it } from "vitest";
import { agentRegistration, base58, copayUaid, hcs14Canonical, hcs14Uaid } from "../src/identity.ts";

describe("HCS-14 UAID", () => {
  it("base58 (Bitcoin alphabet, leading zeros)", () => {
    expect(base58(new TextEncoder().encode("Hello World!"))).toBe("2NEpo7TZRRrLZSi2U");
    expect(base58(new Uint8Array([0, 0, 97, 98, 99]))).toBe("11ZiCa");
  });

  it("canonical JSON: fixed key order, normalized fields, sorted skills", () => {
    expect(hcs14Canonical({ registry: " ERC-8004 ", name: " CoPay ", version: "1.0.0", protocol: "X402", nativeId: "296:42", skills: [3, 1] })).toBe(
      '{"skills":[1,3],"name":"CoPay","nativeId":"296:42","protocol":"x402","registry":"erc-8004","version":"1.0.0"}',
    );
  });

  it("AID-form UAID matches an independent implementation (sha384 + base58)", () => {
    expect(copayUaid(296, 42n)).toBe(
      "uaid:aid:3XUEfjj1wtb6SHDNE4izVhLe5u2jRoBcTi7k5UZH7MZ4kpbzzrymrGgWp9XurdXxtk;uid=0;registry=erc-8004;proto=x402;nativeId=296:42",
    );
    expect(() => hcs14Uaid({ registry: "x", name: "n", version: "1", protocol: "bad proto", nativeId: "1", skills: [] })).toThrow();
  });
});

describe("ERC-8004 registration file", () => {
  it("lists services, registrations and the Hedera account", () => {
    const uaid = copayUaid(296, 7);
    const r = agentRegistration({
      publicUrl: "https://copay.test/",
      ensName: "copayagent.eth",
      hederaAccount: "0.0.1",
      hederaNetwork: "hedera:testnet",
      hcsTopic: "0.0.2",
      operator: "0xabc",
      erc8004: [
        {
          chainId: 296,
          agentRegistry: "eip155:296:0x8004A818BFB912233c491871b3d84c89A494BD9e",
          identityRegistry: "0x8004A818BFB912233c491871b3d84c89A494BD9e",
          agentId: "7",
          owner: "0xdef",
          agentWallet: "0xabc",
          agentURI: "https://copay.test/.well-known/agent-registration.json",
          uaid,
          txs: {},
        },
      ],
    });
    expect(r.type).toBe("https://eips.ethereum.org/EIPS/eip-8004#registration-v1");
    expect(r.registrations).toEqual([{ agentId: 7, agentRegistry: "eip155:296:0x8004A818BFB912233c491871b3d84c89A494BD9e" }]);
    expect(r.services).toEqual(
      expect.arrayContaining([
        { name: "MCP", endpoint: "https://copay.test/mcp", version: "2025-06-18" },
        { name: "ENS", endpoint: "copayagent.eth", version: "v2" },
        { name: "HCS-14", endpoint: uaid },
      ]),
    );
    expect(r.x402Support).toBe(true);
    expect(r.hedera).toMatchObject({ account: "0.0.1", auditTopic: "0.0.2", uaid });
  });
});
