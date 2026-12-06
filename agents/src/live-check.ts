/**
 * Live check of a deployed gateway on Hedera: buy-now, HIT and OWNED over real testnet USDC; an
 * HBAR-paid upstream reused past its old 2 min window; and (with --restart) the same responses
 * served again after the container restarts, from SQLite.
 *
 *   node --env-file=../.secrets/keys.env --import tsx agents/src/live-check.ts [--url https://copay-testnet.akuti.xyz] [--restart]
 */
import { execSync } from "node:child_process";
import { parseArgs } from "node:util";
import { CoPay, type CoPayResult } from "@copay/sdk";
import { createPayer } from "@copay/sdk/payers";
import { privateKeyToAccount } from "viem/accounts";
import type { Hex } from "viem";

const { values: args } = parseArgs({ options: { url: { type: "string", default: "https://copay-testnet.akuti.xyz" }, restart: { type: "boolean", default: false } } });
const url = args.url!;
const desc = (await (await fetch(url)).json()) as { rails: Array<{ id: string; network: string }> };
const rail = desc.rails.find((r) => r.network.startsWith("hedera:"))!;
const network = rail.network.slice(7) as "testnet" | "mainnet";

async function agent(name: string) {
  const key = process.env[`${name}_PRIVATE_KEY`] as Hex;
  const accountId = process.env[`${name}_HEDERA_ACCOUNT`]!;
  const x402 = await createPayer({ hedera: { accountId, privateKeyHex: key, network }, maxPerPaymentAtomic: "200000" });
  return new CoPay({ url, account: privateKeyToAccount(key), x402, defaults: { rail: rail.id } });
}
const [alice, bob, carol] = (await Promise.all(["ALICE", "BOB", "CAROL"].map(agent))) as [CoPay, CoPay, CoPay];

let failures = 0;
const sha = (d: unknown) => JSON.stringify(d).length + ":" + JSON.stringify(d).slice(0, 40);
function check(label: string, r: CoPayResult, want: string[], sameAs?: CoPayResult) {
  const got = r.receipt?.decision ?? `status ${r.status}`;
  const okDecision = want.includes(got);
  const okBody = !sameAs || JSON.stringify(r.data) === JSON.stringify(sameAs.data);
  if (!okDecision || !okBody) failures++;
  const tx = r.payment?.transaction ? ` pay ${r.payment.transaction}` : "";
  console.log(`${okDecision && okBody ? "ok  " : "FAIL"} ${label.padEnd(46)} ${got.padEnd(8)} paid $${r.receipt?.paidUsd ?? "-"} age ${r.receipt?.ageSeconds ?? "-"}s${sameAs ? (okBody ? " same body" : " BODY DIFFERS") : ""}${tx}`);
  if (!okDecision) console.log(`     ${r.summary} ${JSON.stringify(r.data).slice(0, 200)}`);
}

const vq = { pair: "HBAR-USDC" };
console.log(`gateway ${url}, rail ${rail.id}\n`);
const down = (r: CoPayResult) => r.status === 503 && (r.data as { charged?: boolean })?.charged === false;
const skip = (label: string, r: CoPayResult) => console.log(`skip ${label}: provider down (${(r.data as { reason?: string }).reason}); not charged`);
const a1 = await alice.fetch("usevouch-price", vq, { maxAgeSeconds: 1 });
const vouchDown = down(a1);
if (vouchDown) skip("usevouch-price", a1);
else {
  check("alice usevouch-price, max-age 1s", a1, ["BUY_NOW", "HIT"]);
  // Bob gets Alice's purchase as a HIT, or an older one he already owns (free).
  const b1 = await bob.fetch("usevouch-price", vq, { maxAgeSeconds: 86_400 });
  check("bob same, max-age 24h", b1, ["HIT", "OWNED"], b1.receipt?.decision === "HIT" ? a1 : undefined);
  const a2 = await alice.fetch("usevouch-price", vq, { maxAgeSeconds: 86_400 });
  check("alice again (already paid)", a2, ["OWNED"], a1);
}

const s1 = await alice.fetch("spread-agent-signal-divergence", {}, { maxAgeSeconds: 1 });
// A provider outage is not a CoPay failure: CoPay must answer JSON with charged: false (not a proxy's HTML page).
const spreadDown = down(s1);
if (spreadDown) skip("spread divergence", s1);
else check("alice spread divergence (CoPay pays HBAR)", s1, ["BUY_NOW", "HIT"]);
const boughtAt = Date.now();

if (args.restart) {
  console.log("\nrestarting copay-app …");
  execSync("docker restart copay-app", { stdio: "ignore" });
  for (let i = 0; i < 60; i++) {
    if ((await fetch(`${url}/`).catch(() => undefined))?.ok) break;
    await new Promise((r) => setTimeout(r, 2000));
  }
  console.log("back up\n");
}
const wait = 125_000 - (Date.now() - boughtAt);
if (wait > 0) {
  console.log(`waiting ${Math.ceil(wait / 1000)}s so the spread response is older than its old 120s window …`);
  await new Promise((r) => setTimeout(r, wait));
}

if (!vouchDown) {
  const c1 = await carol.fetch("usevouch-price", vq, { maxAgeSeconds: 86_400 });
  check(`carol usevouch-price${args.restart ? " after restart" : ""}`, c1, ["HIT", "OWNED"], c1.receipt?.decision === "HIT" ? a1 : undefined);
  const a3 = await alice.fetch("usevouch-price", vq, { maxAgeSeconds: 86_400 });
  check(`alice again${args.restart ? " after restart" : ""}`, a3, ["OWNED"], a1);
}
if (!spreadDown) {
  const s2 = await bob.fetch("spread-agent-signal-divergence", {}, { maxAgeSeconds: 3600 });
  check("bob spread, response > 120s old, max-age 1h", s2, ["HIT", "OWNED"], s2.receipt?.decision === "HIT" ? s1 : undefined);
  const s3 = await carol.fetch("spread-agent-signal-divergence", {}, { maxAgeSeconds: 60 });
  check("carol spread, max-age 60s (too old → buy)", s3, ["BUY_NOW"]);
}

const st = (await (await fetch(`${url}/v1/stats`)).json()) as { purchases: number; consumers: number; rails: Array<{ id: string; books: unknown; savingsUsd: string }> };
const h = st.rails.find((r) => r.id === rail.id)!;
console.log(`\nstats: ${st.purchases} purchases, ${st.consumers} consumers (lifetime); ${rail.id} savings $${h.savingsUsd}\nbooks ${JSON.stringify(h.books)}`);
console.log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
process.exit(failures ? 1 : 0);
