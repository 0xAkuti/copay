import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { CoPay, FetchOptions } from "@copay/sdk";

const MAX_TEXT = 20_000;

const bounds = {
  maxAgeSeconds: z.number().int().min(0).optional().describe("Oldest response you accept, in seconds. Larger = more sharing = cheaper."),
  maxWaitSeconds: z
    .number()
    .int()
    .min(0)
    .max(600)
    .optional()
    .describe("How long you can wait for other agents to split the purchase (0 = buy now). Pools cost each member a fraction of the price."),
  maxPriceUsd: z.string().optional().describe('Most you will pay in USD, e.g. "0.01". Never exceeded.'),
  rail: z.string().optional().describe("Payment rail id (hedera, hedera-testnet, tachi). Default: first one you can pay on."),
};

const text = (s: string, structured?: Record<string, unknown>) => ({
  content: [{ type: "text" as const, text: s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT)}\n…(truncated)` : s }],
  ...(structured ? { structuredContent: structured } : {}),
});

const opts = (a: { maxAgeSeconds?: number; maxWaitSeconds?: number; maxPriceUsd?: string; rail?: string }): FetchOptions => ({
  maxAgeSeconds: a.maxAgeSeconds,
  maxWaitSeconds: a.maxWaitSeconds,
  maxPriceUsd: a.maxPriceUsd,
  rail: a.rail,
});

/** Checks an agent's ENS name (ENSIP-25/26/28/31 + live 402 probe), when ENS reads are configured. */
export type VerifyName = (name: string) => Promise<{ ok: boolean; checks: Array<{ check: string; ok: boolean; detail?: string }> } & Record<string, unknown>>;

/** MCP tools over a CoPay client: discover, quote, fetch (pay/pool), account, withdraw, verify a name. */
export function createCoPayMcp(copay: CoPay, info = { name: "copay", version: "0.1.0" }, extra: { verify?: VerifyName } = {}) {
  const server = new McpServer(info, {
    instructions:
      "CoPay sells paid API data (prices, signals, DeFi snapshots, inference) to agents at a shared price. " +
      "Use copay_catalog to find a resource, then copay_fetch with how fresh the data must be (maxAgeSeconds) and how long you can wait (maxWaitSeconds). " +
      "Reusing a recent response or waiting for a pool is much cheaper than buying alone; early buyers earn rebate credits that are spent automatically. " +
      (copay.ens ? `Connected via ENS name ${copay.ens.name}: every payment is checked against that name's addresses before it is signed.` : "Connected by URL: payees are not checked against an ENS name."),
  });

  server.registerTool(
    "copay_catalog",
    {
      title: "Find CoPay resources",
      description: "List paid data resources CoPay can buy for you, with prices and example parameters. Optionally filter by keyword (e.g. 'price', 'sentiment', 'defi').",
      inputSchema: { filter: z.string().optional() },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ filter }) => {
      const items = await copay.catalog(filter);
      const lines = items.map(
        (r) => `- ${r.id}: ${r.title} — buy-now $${r.buyNowPriceUsd} (upstream $${r.upstreamPriceUsd}), default freshness ${r.defaultMaxAgeSeconds}s${r.example?.query ? `, e.g. ${JSON.stringify(r.example.query)}` : ""}`,
      );
      return text(lines.length ? lines.join("\n") : "No matching resources.", { resources: items });
    },
  );

  server.registerTool(
    "copay_quote",
    {
      title: "Quote a CoPay request",
      description: "Show what a request would cost right now and why (reuse an existing purchase, buy now, or join a pool). Does not pay.",
      inputSchema: { resource: z.string(), params: z.record(z.string(), z.string()).optional(), ...bounds },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (a) => {
      const q = await copay.quote(a.resource, a.params ?? {}, opts(a));
      return text(JSON.stringify(q, null, 2), q as Record<string, unknown>);
    },
  );

  server.registerTool(
    "copay_fetch",
    {
      title: "Get data through CoPay",
      description:
        "Fetch a CoPay resource and pay the pooled price via x402. Returns the upstream response plus a receipt (decision, price paid, data age). " +
        "With maxWaitSeconds > 0 this may block up to that long while a pool forms; if no pool forms you are not charged (and it buys now only within maxPriceUsd).",
      inputSchema: {
        resource: z.string().describe("Resource id from copay_catalog"),
        params: z.record(z.string(), z.string()).optional().describe("Query/path parameters, e.g. {\"pair\":\"HBAR-USDC\"}"),
        body: z.unknown().optional().describe("JSON body for POST resources"),
        ...bounds,
      },
      annotations: { readOnlyHint: false, openWorldHint: true, idempotentHint: false },
    },
    async (a) => {
      const r = await copay.fetch(a.resource, a.params ?? {}, { ...opts(a), body: a.body });
      const data = typeof r.data === "string" ? r.data : JSON.stringify(r.data, null, 2);
      return {
        ...text(`${r.summary}\n\n${data}`, { ok: r.ok, status: r.status, summary: r.summary, receipt: r.receipt, payment: r.payment, data: r.data }),
        isError: !r.ok,
      };
    },
  );

  server.registerTool(
    "copay_account",
    {
      title: "CoPay credits",
      description: "Your rebate credits per payment rail and recent ledger entries.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => {
      const acct = await copay.account();
      return text(`Credits: ${JSON.stringify(acct.creditsUsd)}`, acct as unknown as Record<string, unknown>);
    },
  );

  server.registerTool(
    "copay_onboard",
    {
      title: "Set up a CoPay payment rail",
      description:
        "One-time: approve CoPay's pool settlement contract on a rail (needed to join pools) and, on test networks, receive test funds. " +
        "Normally gasless: CoPay submits the transactions and pays the gas; you only sign. Use it first on 'tachi' if you have no funds there. " +
        "On Hedera ('hedera-testnet', 'hedera') it approves your USDC for pools (you need an ECDSA account whose EVM address is your key's, holding USDC). " +
        "CoPay pays the Hedera fee only while its profit covers it; otherwise (payFee 'auto') you submit the approval yourself and pay the ~$0.05 HBAR fee. " +
        "Without onboarding you can still pay per request; only pools need it.",
      inputSchema: {
        rail: z.string().default("tachi").describe("Rail id with pools: tachi, hedera-testnet or hedera"),
        faucet: z.boolean().default(true).describe("Also request test tokens (test networks only)"),
        payFee: z
          .enum(["auto", "copay", "self"])
          .default("auto")
          .describe("Hedera only: who pays the approval fee. auto: CoPay if it will, else you (~$0.05 in HBAR); self: you; copay: fail if CoPay won't"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async ({ rail, faucet, payFee }) => {
      const r = await copay.onboard(rail, { faucet, payFee });
      const links = Object.entries(r.explorer ?? r.txs).map(([k, v]) => `${k}: ${v}`);
      const who = r.feePaidBy === "agent" ? " You paid the approval fee." : r.feePaidBy === "copay" ? " CoPay paid the fee." : "";
      return text(`Onboarded on ${rail}.${who}${links.length ? `\n${links.join("\n")}` : " Nothing to do."}`, r as unknown as Record<string, unknown>);
    },
  );

  server.registerTool(
    "copay_withdraw",
    {
      title: "Withdraw CoPay credits",
      description: "Pay out your rebate credits on a rail to your wallet on-chain (otherwise they are spent automatically on future requests).",
      inputSchema: { rail: z.string().optional() },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async ({ rail }) => {
      const w = await copay.withdraw(rail);
      return text(`Withdrew $${w.paidUsd}: ${w.explorer}`, w as unknown as Record<string, unknown>);
    },
  );

  if (extra.verify) {
    const verify = extra.verify;
    server.registerTool(
      "copay_verify",
      {
        title: "Verify an agent's ENS name",
        description:
          "Before paying an agent or API, check its ENS name: what it says it does (ENSIP-26 agent-context / agent-endpoint), how and to whom it wants to be paid (ENSIP-31 + addr records), its registry links (ENSIP-25) and operated accounts (ENSIP-28 signed consent), and whether its live x402 endpoint asks to be paid to the name's address.",
        inputSchema: { name: z.string().describe("ENS name, e.g. testnet.copayagent.eth") },
        annotations: { readOnlyHint: true, openWorldHint: true },
      },
      async ({ name }) => {
        const r = await verify(name);
        const lines = r.checks.map((c) => `${c.ok ? "✓" : "✗"} ${c.check}${c.detail ? `: ${c.detail}` : ""}`);
        return text(`${name}: ${r.ok ? "all checks pass" : "some checks fail"}\n${lines.join("\n")}`, r);
      },
    );
  }

  return server;
}
