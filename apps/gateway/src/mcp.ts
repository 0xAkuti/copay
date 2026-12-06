/**
 * Hosted MCP endpoint (`/mcp`, streamable HTTP, stateless): CoPay's tools without installing anything.
 *
 * The server holds no agent keys. Free tools (catalog, quote, account, stats) just read; `copay_fetch`
 * is paid with x402 over MCP (x402 MCP transport): without payment it returns the PaymentRequired as
 * an error result, the client pays and calls again with the PaymentPayload in
 * `_meta["x402/payment"]`, and the result carries the settlement in `_meta["x402/payment-response"]`.
 * Every call goes through the gateway's own HTTP routes in-process, so pricing, OWNED/HIT/BUY-NOW,
 * "upstream first, then settle" and all guards are exactly those of plain HTTP x402.
 *
 * Pools (signed pledges) and spending credits need the agent's key: the local `copay-mcp` does those.
 */
import type { Hono } from "hono";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { decodePaymentRequiredHeader, decodePaymentResponseHeader, encodePaymentSignatureHeader } from "@x402/core/http";
import type { PaymentPayload } from "@x402/core/types";
import { z } from "zod";
import type { Catalog } from "./upstream.ts";

export const MCP_PAYMENT_META_KEY = "x402/payment";
export const MCP_PAYMENT_RESPONSE_META_KEY = "x402/payment-response";
const MAX_TEXT = 20_000;

export interface HostedMcpOptions {
  catalog: Catalog;
  publicUrl: string;
  name?: string;
  version?: string;
  log?: (msg: string, extra?: Record<string, unknown>) => void;
}

type ToolResult = {
  content: Array<{ type: "text"; text: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
  _meta?: Record<string, unknown>;
};

const clip = (s: string) => (s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT)}\n…(truncated)` : s);
const result = (text: string, structured?: Record<string, unknown>, isError = false): ToolResult => ({
  content: [{ type: "text", text: clip(text) }],
  ...(structured ? { structuredContent: structured } : {}),
  ...(isError ? { isError: true } : {}),
});

async function bodyOf(res: Response): Promise<{ text: string; json?: unknown }> {
  const text = await res.text();
  try {
    return { text, json: JSON.parse(text) };
  } catch {
    return { text };
  }
}

export function mountHostedMcp(app: Hono, o: HostedMcpOptions): void {
  const base = o.publicUrl.replace(/\/$/, "");
  // In-process requests to the gateway's own routes (no network hop, same guards).
  const call = (path: string, init?: RequestInit) => app.request(`${base}${path}`, init);

  function server(): McpServer {
    const s = new McpServer(
      { name: o.name ?? "copay", version: o.version ?? "hosted" },
      {
        instructions:
          "CoPay sells paid API data (prices, on-chain analytics, signals, search) to agents at a shared price. " +
          "Use copay_catalog to find a resource, copay_quote to see the price, then copay_fetch with how old the data may be (maxAgeSeconds): " +
          "reusing a response another agent bought costs an equal share instead of the full price. copay_fetch is paid via x402 over MCP " +
          "(an x402-capable MCP client pays automatically; otherwise the result is the x402 PaymentRequired). " +
          "For pools (wait for other agents and split one purchase) and rebate credits, run the local server: npx -y copay-mcp.",
      },
    );

    s.registerTool(
      "copay_catalog",
      {
        title: "Find CoPay resources",
        description: "List paid data resources CoPay can buy for you, with prices and example parameters. Optional keyword filter (e.g. 'price', 'nansen', 'search').",
        inputSchema: { filter: z.string().optional() },
        annotations: { readOnlyHint: true, openWorldHint: true },
      },
      async ({ filter }) => {
        const j = (await (await call("/v1/catalog")).json()) as { resources: Array<Record<string, unknown>> };
        const f = filter?.toLowerCase();
        const items = j.resources.filter((r) => !f || JSON.stringify([r.id, r.title, r.description, r.tags]).toLowerCase().includes(f));
        const lines = items.map(
          (r) =>
            `- ${r.id} (${r.method}): ${r.title} — buy-now $${r.buyNowPriceUsd} (upstream $${r.upstreamPriceUsd}), reusable up to ${r.ttlSeconds}s` +
            (r.example && (r.example as { query?: unknown }).query ? `, e.g. ${JSON.stringify((r.example as { query?: unknown }).query)}` : ""),
        );
        return result(lines.length ? lines.join("\n") : "No matching resources.", { resources: items });
      },
    );

    const request = {
      resource: z.string().describe("Resource id from copay_catalog"),
      params: z.record(z.string(), z.string()).optional().describe('Query/path parameters, e.g. {"asset":"BTC"}'),
      maxAgeSeconds: z.number().int().min(0).optional().describe("Oldest response you accept, in seconds. Larger = more reuse = cheaper."),
      maxPriceUsd: z.string().optional().describe('Most you will pay in USD, e.g. "0.05".'),
      rail: z.string().optional().describe("Payment rail id or CAIP-2 network (default: any CoPay accepts)."),
    };
    type Req = { resource: string; params?: Record<string, string>; maxAgeSeconds?: number; maxPriceUsd?: string; rail?: string };
    const target = (a: Req, kind: "r" | "quote") => `/v1/${kind}/${encodeURIComponent(a.resource)}${a.params && Object.keys(a.params).length ? `?${new URLSearchParams(a.params)}` : ""}`;
    const headers = (a: Req): Record<string, string> => ({
      "copay-max-wait": "0",
      ...(a.maxAgeSeconds !== undefined ? { "copay-max-age": String(a.maxAgeSeconds) } : {}),
      ...(a.maxPriceUsd ? { "copay-max-price": a.maxPriceUsd } : {}),
      ...(a.rail ? { "copay-rail": a.rail } : {}),
    });

    s.registerTool(
      "copay_quote",
      {
        title: "Quote a CoPay request",
        description: "What a request costs right now and why (reuse a recent purchase = HIT, or BUY_NOW), per payment rail. Does not pay.",
        inputSchema: request,
        annotations: { readOnlyHint: true, openWorldHint: true },
      },
      async (a) => {
        const res = await call(target(a, "quote"), { headers: headers(a) });
        const b = await bodyOf(res);
        return result(b.text, b.json as Record<string, unknown> | undefined, !res.ok);
      },
    );

    s.registerTool(
      "copay_fetch",
      {
        title: "Get data through CoPay (paid, x402)",
        description:
          "Fetch a CoPay resource and pay its shared price with x402 over MCP. Called without payment it returns the x402 PaymentRequired " +
          '(isError, structuredContent = {x402Version, accepts, ...}); pay one "exact" option and call again with the PaymentPayload in ' +
          '_meta["x402/payment"]. x402 MCP clients (@x402/mcp) do this automatically. If you already paid for this response, it is served ' +
          "free and the payment is not settled. If the upstream fails, you are not charged.",
        inputSchema: { ...request, body: z.unknown().optional().describe("JSON body for POST resources") },
        annotations: { readOnlyHint: false, openWorldHint: true, idempotentHint: false },
      },
      async (a, extra) => {
        const r = o.catalog.get(a.resource);
        if (!r) return result(`Unknown resource "${a.resource}". Use copay_catalog.`, { error: "unknown_resource" }, true);
        const h = headers(a);
        const payment = extra._meta?.[MCP_PAYMENT_META_KEY] as PaymentPayload | undefined;
        if (payment) h["payment-signature"] = encodePaymentSignatureHeader(payment);
        const init: RequestInit = { method: r.method, headers: h };
        if (r.method === "POST") {
          h["content-type"] = "application/json";
          init.body = JSON.stringify(a.body ?? {});
        }
        const res = await call(target(a, "r"), init);

        const required = res.headers.get("payment-required");
        if (res.status === 402 && required) {
          // Only "exact" can be paid over MCP; pool pledges need the local copay-mcp.
          const pr = decodePaymentRequiredHeader(required);
          const payable = { ...pr, accepts: pr.accepts.filter((x) => x.scheme === "exact") };
          return { ...result(JSON.stringify(payable), payable as unknown as Record<string, unknown>), isError: true };
        }
        const b = await bodyOf(res);
        if (!res.ok) {
          o.log?.("mcp_fetch_failed", { resource: a.resource, status: res.status });
          return result(`CoPay answered ${res.status}: ${b.text}`, { status: res.status, ...(typeof b.json === "object" && b.json ? (b.json as object) : {}) }, true);
        }
        const receipt = JSON.parse(res.headers.get("copay-receipt") ?? "{}") as Record<string, unknown>;
        const settled = res.headers.get("payment-response");
        const summary =
          `${receipt.decision ?? "OK"}${receipt.paidUsd ? `: paid $${receipt.paidUsd}` : ""}` +
          `${receipt.ageSeconds !== undefined ? `, data age ${receipt.ageSeconds}s` : ""}${receipt.consumers ? `, shared by ${receipt.consumers}` : ""}`;
        o.log?.("mcp_fetch", { resource: a.resource, decision: receipt.decision, paid: receipt.paidUsd });
        return {
          ...result(`${summary}\n\n${b.text}`, { status: res.status, receipt, data: b.json ?? b.text }),
          ...(settled ? { _meta: { [MCP_PAYMENT_RESPONSE_META_KEY]: decodePaymentResponseHeader(settled) } } : {}),
        };
      },
    );

    s.registerTool(
      "copay_account",
      {
        title: "CoPay credits of an address",
        description: "Rebate credits per payment rail and recent ledger entries of an agent address (public).",
        inputSchema: { address: z.string().describe("Agent EVM address (0x…)") },
        annotations: { readOnlyHint: true },
      },
      async ({ address }) => {
        const res = await call(`/v1/account/${encodeURIComponent(address)}`);
        const b = await bodyOf(res);
        return result(b.text, b.json as Record<string, unknown> | undefined, !res.ok);
      },
    );

    s.registerTool(
      "copay_stats",
      {
        title: "CoPay's books",
        description: "CoPay's public books per rail (cash in, upstream and gas costs, profit), agent savings and recent purchases.",
        inputSchema: {},
        annotations: { readOnlyHint: true },
      },
      async () => {
        const res = await call("/v1/stats");
        const j = (await res.json()) as Record<string, unknown>;
        const { recent: _recent, ...summary } = j;
        return result(JSON.stringify(summary, null, 2), summary);
      },
    );

    return s;
  }

  // Stateless: a fresh server + transport per request (no sessions to keep behind a proxy).
  app.all("/mcp", async (c) => {
    if (c.req.method !== "POST") {
      return c.json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed: POST JSON-RPC to this endpoint (stateless streamable HTTP)." }, id: null }, 405, { allow: "POST" });
    }
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    const s = server();
    await s.connect(transport);
    try {
      return await transport.handleRequest(c.req.raw);
    } finally {
      void s.close();
    }
  });
}
