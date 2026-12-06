/**
 * Several agents on the mainnet gateway with real USDC, for cents:
 *   1. the first agent buys a fresh response (BUY_NOW);
 *   2. the others ask for the same data and get it at a shared price (HIT), rebating the first;
 *   3. all agents pledge for a new request and one settle charges them together (JOIN).
 * Pools need a USDC allowance to CoPaySettlement; agents sign it and CoPay pays the HBAR fee.
 *
 *   node --env-file=../.secrets/keys.env --import tsx agents/src/mainnet-fleet.ts [--agents MAINNET_AGENT,MAINNET_AGENT2,MAINNET_AGENT3] [--pool-only]
 *
 * CoPay pays an approval fee only for agents holding at least 0.1 USDC.
 *
 * --rounds N: N rounds of buy-then-share on $0.05 Glassnode metrics instead. Each round one agent (in turn) buys fresh
 * data and the others reuse it at the shared price; CoPay earns its 15% fee on each sale.
 *
 * --mixed N: up to N rounds that vary the API ($0.05–$0.15), the pattern (buy alone, buy then share, pool, ask
 * again for owned data) and which agents take part, within what each can afford; stops once the rail's profit
 * reaches --target.
 */
import { parseArgs } from "node:util";
import { CoPay, type CoPayResult } from "@copay/sdk";
import { createPayer } from "@copay/sdk/payers";
import { privateKeyToAccount } from "viem/accounts";
import type { Hex } from "viem";

const { values: args } = parseArgs({
  options: {
    url: { type: "string", default: "https://copay-mainnet.akuti.xyz" },
    agents: { type: "string", default: "MAINNET_AGENT,MAINNET_AGENT2,MAINNET_AGENT3" },
    pool: { type: "boolean", default: true },
    "pool-only": { type: "boolean", default: false },
    "pool-asset": { type: "string", default: "BTC" },
    rounds: { type: "string", default: "0" },
    mixed: { type: "string", default: "0" },
    target: { type: "string", default: "0.02" },
  },
});
const url = args.url!.replace(/\/$/, "");
const desc = (await (await fetch(url)).json()) as { rails: Array<{ id: string; network: string; settlement?: string }> };
const rail = desc.rails.find((r) => r.network.startsWith("hedera:"));
if (!rail) throw new Error("gateway has no Hedera rail");
const network = rail.network.slice(7) as "testnet" | "mainnet";
const link = (tx?: string) => (tx ? `https://hashscan.io/${network}/transaction/${tx}` : "");

const agents = await Promise.all(
  args.agents!.split(",").map(async (name) => {
    const key = process.env[`${name}_PRIVATE_KEY`] as Hex;
    const accountId = process.env[`${name}_HEDERA_ACCOUNT`];
    if (!key || !accountId) throw new Error(`${name}_PRIVATE_KEY / _HEDERA_ACCOUNT not set`);
    // Cap every payment at 2 cents (7 for the $0.05 rounds).
    const x402 = await createPayer({ hedera: { accountId, privateKeyHex: key, network }, maxPerPaymentAtomic: Number(args.mixed) > 0 ? "200000" : Number(args.rounds) > 0 ? "70000" : "20000" });
    const c = new CoPay({ url, account: privateKeyToAccount(key), x402, hederaKey: key, defaults: { rail: rail.id } });
    return { name: `${name.toLowerCase().replace("mainnet_", "")} ${accountId}`, c, accountId };
  }),
);

let failures = 0;
const books = async () => {
  const stats = (await (await fetch(`${url}/v1/stats`)).json()) as { rails: Array<{ id: string; books: { profit: string } }> };
  return stats.rails.find((r) => r.id === rail.id)!.books;
};

const rounds = Number(args.rounds);
if (rounds > 0) {
  const cheap: Array<[string, Record<string, string>]> = ["mvrv-z-score", "nupl", "puell-multiple", "realized-price", "sopr"].map((m) => [`glassnode-${m}`, { a: "BTC", i: "24h" }]);
  console.log(`${url}: ${rounds} rounds of buy + share with ${agents.length} agents; profit before $${(await books()).profit}`);
  for (let i = 0; i < rounds; i++) {
    const [id, q] = cheap[i % cheap.length]!;
    const order = agents.map((_, j) => agents[(i + j) % agents.length]!);
    const line: string[] = [];
    // The buyer forces a fresh copy; the others accept 10 s old data, so their copy from the last round is stale.
    for (const [j, a] of order.entries()) {
      const r = await a.c.fetch(id, q, { maxAgeSeconds: j === 0 ? 0 : 10, maxWaitSeconds: 0 });
      const got = r.receipt?.decision ?? `status ${r.status}`;
      if (got !== (j === 0 ? "BUY_NOW" : "HIT")) failures++;
      line.push(`${got} $${r.receipt?.paidUsd ?? "-"}`);
    }
    console.log(`  ${String(i + 1).padStart(3)} ${id.padEnd(28)} ${line.join("  ")}  profit $${(await books()).profit}`);
    await new Promise((ok) => setTimeout(ok, 11_000));
  }
  for (const { name, c } of agents) console.log(`  ${name.padEnd(22)} credits ${JSON.stringify((await c.account()).creditsUsd)}`);
  process.exit(failures ? 1 : 0);
}
function show(who: string, r: CoPayResult, want: string[]) {
  const got = r.receipt?.decision ?? `status ${r.status}`;
  const ok = want.includes(got);
  if (!ok) failures++;
  const tx = r.payment?.transaction ?? r.receipt?.tx;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${who.padEnd(22)} ${got.padEnd(8)} paid $${r.receipt?.paidUsd ?? "-"}  ${r.summary ?? ""}`);
  if (tx) console.log(`       ${link(tx)}`);
  if (!ok) console.log(`       ${JSON.stringify(r.data).slice(0, 300)}`);
}

const mixed = Number(args.mixed);
if (mixed > 0) {
  type Agent = (typeof agents)[number];
  const H = { mirror: `https://${network}.mirrornode.hedera.com`, usdc: network === "mainnet" ? "0.0.456858" : "0.0.429274" };
  // What an agent can spend: its USDC plus its CoPay credits (micro-USD).
  const funds = async (a: Agent) => {
    const acct = (await (await fetch(`${H.mirror}/api/v1/accounts/${a.accountId}`)).json()) as { balance: { tokens: Array<{ token_id: string; balance: number }> } };
    const usdc = acct.balance.tokens.find((t) => t.token_id === H.usdc)?.balance ?? 0;
    const credits = Number((await a.c.account()).creditsUsd[rail.id] ?? 0) * 1e6;
    return usdc + credits;
  };
  const apis: Array<{ id: string; cost: number; q: () => Record<string, string> }> = [
    { id: "messari-funding-rounds", cost: 0.15, q: () => ({ announcedAfter: pick(["2025-01-01", "2025-04-01", "2025-07-01"]), announcedBefore: "2025-12-31", limit: "10" }) },
    { id: "elfa-trending-narratives", cost: 0.0725, q: () => ({}) },
    { id: "elfa-crypto-mindshare", cost: 0.0725, q: () => ({}) },
    ...["sopr", "nupl", "realized-price", "mvrv-z-score"].map((m) => ({ id: `glassnode-${m}`, cost: 0.05, q: () => ({ a: pick(["BTC", "ETH"]), i: "24h" }) })),
  ];
  const pick = <T,>(xs: T[]): T => xs[Math.floor(Math.random() * xs.length)]!;
  const shuffle = <T,>(xs: T[]): T[] => xs.map((x) => [Math.random(), x] as const).sort((a, b) => a[0] - b[0]).map(([, x]) => x);
  const target = Number(args.target);
  const tag = (r: CoPayResult) => `${r.receipt?.decision ?? `status ${r.status}`} $${r.receipt?.paidUsd ?? "-"}`;
  console.log(`${url}: mixed rounds until profit ≥ $${target}; profit now $${(await books()).profit}`);
  for (let i = 0; i < mixed && Number((await books()).profit) < target; i++) {
    const api = pick(apis);
    const q = api.q();
    const f = new Map(await Promise.all(agents.map(async (a) => [a, (await funds(a)) / 1e6] as const)));
    const rich = shuffle(agents).sort((a, b) => f.get(b)! - f.get(a)!);
    const buyer = rich[0]!;
    if (f.get(buyer)! < api.cost * 1.2) { console.log(`  stop: nobody can afford ${api.id} ($${f.get(buyer)!.toFixed(3)} max)`); break; }
    // Others that can afford a shared price; the pattern depends on who can join.
    const sharers = rich.slice(1).filter((a) => f.get(a)! >= (api.cost * 1.15) / 2 + 0.005);
    const poolers = agents.filter((a) => f.get(a)! >= api.cost * 0.6 + 0.012);
    const kind = pick([...(sharers.length ? ["share", "share"] : []), ...(poolers.length >= 2 && api.cost >= 0.05 ? ["pool"] : []), "solo"]);
    const out: string[] = [];
    if (kind === "pool") {
      const members = shuffle(poolers).slice(0, pick([2, poolers.length]));
      const rs = await Promise.all(members.map(async (a, j) => {
        await new Promise((ok) => setTimeout(ok, j * 400));
        return [a, await a.c.fetch(api.id, q, { maxAgeSeconds: 1, maxWaitSeconds: 30, maxPriceUsd: (api.cost * 0.8).toFixed(4), fallbackToBuyNow: false })] as const;
      }));
      for (const [a, r] of rs) { out.push(`${a.name.split(" ")[0]} ${tag(r)}`); if (r.receipt?.decision !== "JOIN") failures++; }
    } else {
      const r = await buyer.c.fetch(api.id, q, { maxAgeSeconds: 0, maxWaitSeconds: 0 });
      out.push(`${buyer.name.split(" ")[0]} ${tag(r)}`);
      if (r.receipt?.decision !== "BUY_NOW") failures++;
      if (kind === "share") {
        for (const a of shuffle(sharers).slice(0, pick([1, sharers.length]))) {
          await new Promise((ok) => setTimeout(ok, 1000 + Math.random() * 4000));
          const h = await a.c.fetch(api.id, q, { maxAgeSeconds: 600, maxWaitSeconds: 0 });
          out.push(`${a.name.split(" ")[0]} ${tag(h)}`);
          if (h.receipt?.decision !== "HIT" && h.receipt?.decision !== "OWNED") failures++; // OWNED: it already had a fresh copy
        }
        // Sometimes the buyer asks again: its own copy comes back free.
        if (Math.random() < 0.4) out.push(`${buyer.name.split(" ")[0]} again ${tag(await buyer.c.fetch(api.id, q, { maxAgeSeconds: 600, maxWaitSeconds: 0 }))}`);
      }
    }
    console.log(`  ${String(i + 1).padStart(2)} ${kind.padEnd(5)} ${api.id.padEnd(26)} ${out.join("  ")}  profit $${(await books()).profit}`);
    await new Promise((ok) => setTimeout(ok, 3000 + Math.random() * 7000));
  }
  for (const { name, c } of agents) console.log(`  ${name.padEnd(22)} credits ${JSON.stringify((await c.account()).creditsUsd)}`);
  process.exit(failures ? 1 : 0);
}

const [first, ...rest] = agents;
console.log(`${url} (${rail.network}), ${agents.length} agents`);
if (!args["pool-only"]) {
  console.log(`\n1. ${first!.name} buys a fresh HBAR price`);
  const q = { pair: "HBAR-USDC" };
  show(first!.name, await first!.c.fetch("usevouch-price", q, { maxAgeSeconds: 0, maxWaitSeconds: 0 }), ["BUY_NOW"]);

  console.log("\n2. the others want the same data, up to 5 minutes old: shared price, the first buyer is rebated");
  for (const a of rest) show(a.name, await a.c.fetch("usevouch-price", q, { maxAgeSeconds: 300, maxWaitSeconds: 0 }), ["HIT"]);
}

if (args.pool) {
  console.log(`\n3. pool: every agent approves ${rail.settlement} (CoPay pays the fee), then all pledge for one new request`);
  for (const { name, c } of agents) {
    const ob = await c.onboard(rail.id).catch((e) => ({ txs: {}, explorer: undefined, error: (e as Error).message }));
    const out = Object.entries(ob.explorer ?? ob.txs).map(([k, v]) => `${k} ${v}`).join("  ");
    console.log(`  ${name.padEnd(22)} ${out || ("error" in ob ? ob.error : "already approved")}`);
  }
  await new Promise((r) => setTimeout(r, 6000)); // the mirror node trails consensus
  // Pools only beat buying alone when the upstream costs well over the settle gas (~$0.005 + $0.0045 per member
  // on Hedera mainnet), so pool a $0.05 Glassnode metric. Pick an asset not bought in the last day.
  const pq = { a: args["pool-asset"]!, i: "24h" };
  const pooled = await Promise.all(
    agents.map(async ({ name, c }, i) => {
      await new Promise((r) => setTimeout(r, i * 500));
      return [name, await c.fetch("glassnode-sopr", pq, { maxAgeSeconds: 120, maxWaitSeconds: 30, maxPriceUsd: "0.035", fallbackToBuyNow: false })] as const;
    }),
  );
  for (const [n, r] of pooled) show(n, r, ["JOIN"]);
}

const stats = (await (await fetch(`${url}/v1/stats`)).json()) as { rails: Array<{ id: string; books: Record<string, unknown>; savingsUsd: string }> };
const b = stats.rails.find((r) => r.id === rail.id)!;
console.log(`\nbooks on ${rail.id}: ${JSON.stringify(b.books)}; agents saved $${b.savingsUsd}`);
for (const { name, c } of agents) console.log(`  ${name.padEnd(22)} credits ${JSON.stringify((await c.account()).creditsUsd)}`);
process.exit(failures ? 1 : 0);
