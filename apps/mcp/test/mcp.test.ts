import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { CoPay } from "@copay/sdk";
import { createPayer } from "@copay/sdk/payers";
import { TACHI_CHAIN_ID } from "@copay/rails";
import { BASE, startHarness, type Harness } from "../../gateway/test/harness.ts";
import { createCoPayMcp } from "../src/server.ts";

let h: Harness;
let client: Client;

type ToolResult = { content: Array<{ type: string; text: string }>; structuredContent?: Record<string, unknown>; isError?: boolean };
const call = async (name: string, args: Record<string, unknown> = {}) => (await client.callTool({ name, arguments: args })) as ToolResult;

beforeAll(async () => {
  h = await startHarness(["alice"]);
  const a = h.A.alice!;
  const x402 = await createPayer({ evm: { account: a, tokens: [{ chainId: TACHI_CHAIN_ID, token: h.rail.token }] } });
  const server = createCoPayMcp(new CoPay({ url: BASE, account: a, x402, fetch: h.appFetch }));
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await server.connect(st);
  client = new Client({ name: "test-agent", version: "0.0.0" });
  await client.connect(ct);
}, 90_000);

afterAll(() => h?.stop());

describe("CoPay MCP server", () => {
  it("exposes the agent tools", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["copay_account", "copay_catalog", "copay_fetch", "copay_onboard", "copay_quote", "copay_withdraw"]);
    expect(client.getInstructions()).toMatch(/maxAgeSeconds/);
  });

  it("catalog → quote → fetch → account", async () => {
    expect((await call("copay_catalog", { filter: "risk" })).content[0]!.text).toMatch(/btc-risk: .*buy-now \$0.0575/);
    const q = await call("copay_quote", { resource: "btc-risk", params: { asset: "BTC" } });
    expect(q.content[0]!.text).toContain("BUY_NOW");
    const f = await call("copay_fetch", { resource: "btc-risk", params: { asset: "BTC" }, maxAgeSeconds: 60 });
    expect(f.isError).toBeFalsy();
    expect(f.content[0]!.text).toMatch(/^bought fresh; paid \$0.0575/);
    expect(f.structuredContent).toMatchObject({ ok: true, receipt: { decision: "BUY_NOW" }, data: { risk: 0.42 } });
    const again = await call("copay_fetch", { resource: "btc-risk", params: { asset: "BTC" }, maxAgeSeconds: 60 });
    expect(again.content[0]!.text).toMatch(/^already yours/);
    expect((await call("copay_account")).content[0]!.text).toContain('"tachi":"0"');
  });

  it("onboards gaslessly on a pool rail", async () => {
    const r = await call("copay_onboard", { rail: "tachi" });
    expect(r.isError).toBeFalsy();
    expect(r.content[0]!.text).toMatch(/^Onboarded on tachi\.\n(faucet: 0x[0-9a-f]+\n)?permit: 0x[0-9a-f]{64}$/);
  });

  it("reports a price cap it cannot meet as a tool error, without paying", async () => {
    const r = await call("copay_fetch", { resource: "btc-risk", params: { asset: "XRP" }, maxPriceUsd: "0.01" });
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toMatch(/no offer within max price/);
  });
});
