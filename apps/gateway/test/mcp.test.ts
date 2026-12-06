import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { x402Client } from "@x402/core/client";
import { ExactEvmScheme } from "@x402/evm/exact/client";
import { wrapMCPClientWithPayment } from "@x402/mcp";
import type { PrivateKeyAccount } from "viem/accounts";
import { TACHI_CHAIN_ID } from "@copay/rails";
import { BASE, startHarness, type Harness } from "./harness.ts";

let h: Harness;

async function connect() {
  const client = new Client({ name: "test-agent", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), { fetch: h.appFetch }));
  return client;
}

/** A standard x402 MCP client (@x402/mcp) paying tUSD on the Tachi stand-in. */
async function paying(a: PrivateKeyAccount) {
  const pay = x402Client.fromConfig({
    schemes: [{ network: "eip155:*", client: new ExactEvmScheme(a) }],
    spendControls: { allowedAssets: [{ network: `eip155:${TACHI_CHAIN_ID}`, asset: h.rail.token, maxAmountPerPayment: "1000000" }] },
  });
  return wrapMCPClientWithPayment(await connect(), pay, { autoPayment: true });
}

const structured = (r: unknown) => (r as { structuredContent: Record<string, unknown> }).structuredContent;

beforeAll(async () => {
  h = await startHarness(["alice", "bob"]);
}, 90_000);

afterAll(() => h?.stop());

describe("hosted MCP (/mcp, x402 over MCP)", () => {
  it("lists tools and the catalog without keys", async () => {
    const c = await connect();
    const tools = (await c.listTools()).tools.map((t) => t.name);
    expect(tools).toEqual(expect.arrayContaining(["copay_catalog", "copay_quote", "copay_fetch", "copay_account", "copay_stats"]));
    const cat = await c.callTool({ name: "copay_catalog", arguments: { filter: "risk" } });
    expect((structured(cat).resources as Array<{ id: string }>)[0]!.id).toBe("btc-risk");
    const q = await c.callTool({ name: "copay_quote", arguments: { resource: "btc-risk", params: { asset: "BTC" } } });
    expect(JSON.stringify(structured(q))).toContain("BUY_NOW");
  });

  it("unpaid copay_fetch returns the x402 PaymentRequired (exact only) and buys nothing", async () => {
    const c = await connect();
    const r = await c.callTool({ name: "copay_fetch", arguments: { resource: "btc-risk", params: { asset: "BTC" } } });
    expect(r.isError).toBe(true);
    const pr = structured(r) as { x402Version: number; accepts: Array<{ scheme: string; amount: string }> };
    expect(pr.x402Version).toBe(2);
    expect(pr.accepts.every((a) => a.scheme === "exact")).toBe(true);
    expect(pr.accepts[0]!.amount).toBe("57500");
    expect(h.up.calls).toBe(0);
  });

  it("an x402 MCP client pays automatically: BUY-NOW, then a HIT for half price", async () => {
    const before = await h.bal(h.A.alice!);
    const alice = await paying(h.A.alice!);
    const r = await alice.callTool("copay_fetch", { resource: "btc-risk", params: { asset: "BTC" } });
    expect(r.isError).toBeFalsy();
    expect(r.paymentMade).toBe(true);
    expect(r.paymentResponse?.success).toBe(true);
    expect(structured(r)).toMatchObject({ status: 200, receipt: { decision: "BUY_NOW", paidUsd: "0.0575" }, data: { risk: 0.42 } });
    expect(before - (await h.bal(h.A.alice!))).toBe(57_500n);

    h.clock.t += 10_000;
    const bob = await paying(h.A.bob!);
    const hit = await bob.callTool("copay_fetch", { resource: "btc-risk", params: { asset: "BTC" }, maxAgeSeconds: 60 });
    expect(structured(hit)).toMatchObject({ receipt: { decision: "HIT", position: 2, paidUsd: "0.02875" } });
    expect(h.up.calls).toBe(1);

    const acct = await (await connect()).callTool({ name: "copay_account", arguments: { address: h.A.alice!.address } });
    expect(structured(acct)).toMatchObject({ creditsUsd: { tachi: "0.025" } });
  });

  it("asking again after paying is OWNED: served free, the new payment is not settled", async () => {
    const before = await h.bal(h.A.alice!);
    const alice = await paying(h.A.alice!);
    const r = await alice.callTool("copay_fetch", { resource: "btc-risk", params: { asset: "BTC" }, maxAgeSeconds: 60 });
    expect(structured(r)).toMatchObject({ receipt: { decision: "OWNED" } });
    expect(await h.bal(h.A.alice!)).toBe(before);
  });

  it("upstream failure: an error result and no charge", async () => {
    h.up.fail = true;
    const before = await h.bal(h.A.bob!);
    const bob = await paying(h.A.bob!);
    const r = await bob.callTool("copay_fetch", { resource: "btc-risk", params: { asset: "SOL" } }).finally(() => (h.up.fail = false));
    expect(r.isError).toBe(true);
    expect(structured(r)).toMatchObject({ status: 503, charged: false });
    expect(await h.bal(h.A.bob!)).toBe(before);
  });

  it("is advertised in the descriptor and llms.txt; GET is refused", async () => {
    const d = (await (await h.gw.app.request(`${BASE}/`)).json()) as { endpoints: { mcp: string } };
    expect(d.endpoints.mcp).toBe(`${BASE}/mcp`);
    expect(await (await h.gw.app.request(`${BASE}/llms.txt`)).text()).toContain(`${BASE}/mcp`);
    expect((await h.gw.app.request(`${BASE}/mcp`)).status).toBe(405);
  });
});

describe("agent identity routes", () => {
  it("serves the ERC-8004 registration file and icon", async () => {
    const r = await h.gw.app.request(`${BASE}/.well-known/agent-registration.json`);
    expect(r.status).toBe(200);
    const j = (await r.json()) as { type: string; services: Array<{ name: string }>; x402Support: boolean };
    expect(j.type).toContain("eip-8004#registration-v1");
    expect(j.services.map((s) => s.name)).toContain("MCP");
    expect((await h.gw.app.request(`${BASE}/icon.svg`)).headers.get("content-type")).toBe("image/svg+xml");
  });
});
