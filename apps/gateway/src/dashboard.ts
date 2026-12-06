/** Live operator dashboard (served at /dashboard). Polls /v1/stats; all text set via textContent. */
export function dashboardHtml(name: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(name)} · dashboard</title>
<style>
.viz-root {
  color-scheme: light;
  --page: #f9f9f9; --surface-1: #ffffff; --text-primary: #191919; --text-secondary: #666666;
  --grid: #e7e7e7; --border: rgba(11,11,11,0.10); --good: #006c10; --accent: #257de0;
}
@media (prefers-color-scheme: dark) {
  :root:where(:not([data-theme="light"])) .viz-root {
    color-scheme: dark;
    --page: #0b0b0b; --surface-1: #191919; --text-primary: #efefef; --text-secondary: #9c9c9c;
    --grid: #303030; --border: rgba(255,255,255,0.10); --good: #53c556; --accent: #338ced;
  }
}
:root[data-theme="dark"] .viz-root {
  color-scheme: dark;
  --page: #0b0b0b; --surface-1: #191919; --text-primary: #efefef; --text-secondary: #9c9c9c;
  --grid: #303030; --border: rgba(255,255,255,0.10); --good: #53c556; --accent: #338ced;
}
* { box-sizing: border-box; }
body { margin: 0; }
.viz-root { font-family: system-ui, -apple-system, "Segoe UI", sans-serif; background: var(--page); color: var(--text-primary); min-height: 100vh; padding: 24px; }
header { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; margin-bottom: 20px; }
h1 { font-size: 20px; font-weight: 600; margin: 0; }
h2 { font-size: 14px; font-weight: 600; margin: 0 0 10px; }
.muted { color: var(--text-secondary); font-size: 13px; }
a { color: var(--accent); text-decoration: none; }
a:hover { text-decoration: underline; }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; margin-bottom: 20px; }
.tile, .panel { background: var(--surface-1); border: 1px solid var(--border); border-radius: 8px; padding: 14px 16px; }
.tile .label { font-size: 13px; color: var(--text-secondary); }
.tile .value { font-size: 26px; font-weight: 600; margin-top: 4px; }
.tile .sub { font-size: 12px; color: var(--text-secondary); margin-top: 2px; }
.grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(420px, 1fr)); gap: 12px; margin-bottom: 12px; align-items: start; }
table { width: 100%; border-collapse: collapse; font-size: 13px; }
th { text-align: left; font-weight: 500; color: var(--text-secondary); padding: 6px 8px; border-bottom: 1px solid var(--grid); }
td { padding: 6px 8px; border-bottom: 1px solid var(--grid); }
td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
.pill { display: inline-block; font-size: 11px; padding: 1px 7px; border-radius: 999px; border: 1px solid var(--border); color: var(--text-secondary); }
.good { color: var(--good); }
[hidden] { display: none !important; }
.mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
.empty { color: var(--text-secondary); font-size: 13px; padding: 8px; }
</style>
</head>
<body>
<div class="viz-root">
  <header>
    <h1>${escapeHtml(name)}</h1>
    <span class="muted">pooled API purchasing for agents</span>
    <span class="muted" id="audit"></span>
    <span class="muted" id="updated"></span>
  </header>
  <section class="tiles" id="tiles" aria-label="Key figures"></section>
  <div class="grid2">
    <section class="panel"><h2>Recent purchases</h2><div id="purchases"></div></section>
    <section class="panel"><h2>Books per rail</h2><div id="books"></div></section>
  </div>
  <div class="grid2">
    <section class="panel"><h2>Open pools</h2><div id="pools"></div></section>
    <section class="panel"><h2>Ledger</h2><div id="ledger"></div></section>
  </div>
  <div class="grid2" id="ens-row" hidden>
    <section class="panel"><h2>ENS: who gets paid</h2><div id="ens-name" class="muted"></div><div id="ens-checks"></div></section>
    <section class="panel"><h2>ENS names</h2><div id="ens-services" class="muted"></div><div id="ens-names"></div><div id="ens-gas" class="muted"></div></section>
  </div>
</div>
<script>
const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
const usd = (s) => { const n = Number(s); return n === 0 ? "$0" : n < 1 ? "$" + n.toFixed(4) : "$" + n.toLocaleString(undefined, { maximumFractionDigits: 2 }); };
const short = (s) => s && s.length > 14 ? s.slice(0, 8) + "…" + s.slice(-4) : s;

function tile(label, value, sub, cls) {
  const t = el("div", undefined, "tile");
  t.append(el("div", label, "label"), el("div", value, "value" + (cls ? " " + cls : "")));
  if (sub) t.append(el("div", sub, "sub"));
  return t;
}

function table(cols, rows) {
  if (!rows.length) return el("div", "Nothing yet.", "empty");
  const t = el("table"), head = el("tr");
  for (const c of cols) head.append(el("th", c.label, c.num ? "num" : ""));
  t.append(head);
  for (const r of rows) {
    const tr = el("tr");
    for (const c of cols) {
      const td = el("td", undefined, c.num ? "num" : (c.mono ? "mono" : ""));
      const v = c.value(r);
      if (v instanceof Node) td.append(v); else td.textContent = v ?? "";
      tr.append(td);
    }
    t.append(tr);
  }
  return t;
}

function link(text, href) {
  if (!href || !/^https?:\\/\\//.test(href)) return el("span", text);
  const a = el("a", text); a.href = href; a.target = "_blank"; a.rel = "noopener"; return a;
}

async function refresh() {
  const s = await (await fetch("/v1/stats")).json();
  const sum = (k) => s.rails.reduce((a, r) => a + Number(r.books[k]), 0);
  const reuse = s.purchases ? (s.consumers / s.purchases).toFixed(1) + "×" : "–";
  const profit = sum("profit");
  $("tiles").replaceChildren(
    tile("Revenue", usd(sum("cashIn")), "cash received from agents"),
    tile("Upstream cost", usd(sum("costs")), "paid to API providers"),
    tile("Profit", usd(profit), "after rebate liabilities", profit > 0 ? "good" : ""),
    tile("Agents saved", usd(s.savingsUsd), "vs. each buying alone"),
    tile("Purchases", String(s.purchases), reuse + " consumers per purchase"),
    tile("Open pools", String(s.openPools.length), s.openPools.reduce((a, p) => a + p.pledges, 0) + " pledges waiting"),
  );
  $("purchases").replaceChildren(table([
    { label: "Resource", value: (p) => p.resource ?? short(p.id) },
    { label: "Rail", value: (p) => el("span", p.rail, "pill") },
    { label: "Age", num: true, value: (p) => p.ageSeconds + "s" },
    { label: "Agents", num: true, value: (p) => String(p.consumers) },
    { label: "Cost", num: true, value: (p) => usd(p.costUsd) },
    { label: "Collected", num: true, value: (p) => usd(p.collectedUsd) },
    { label: "Margin", num: true, value: (p) => usd(p.marginUsd) },
  ], s.recentPurchases ?? []));
  $("books").replaceChildren(table([
    { label: "Rail", value: (r) => el("span", r.id, "pill") },
    { label: "Cash in", num: true, value: (r) => usd(r.books.cashIn) },
    { label: "Costs", num: true, value: (r) => usd(r.books.costs) },
    { label: "Owed credits", num: true, value: (r) => usd(r.books.liabilities) },
    { label: "Payouts", num: true, value: (r) => usd(r.books.payouts) },
    { label: "Profit", num: true, value: (r) => usd(r.books.profit) },
  ], s.rails));
  $("pools").replaceChildren(table([
    { label: "Rail", value: (p) => el("span", p.rail, "pill") },
    { label: "Request key", mono: true, value: (p) => short(p.key) },
    { label: "Pledges", num: true, value: (p) => String(p.pledges) },
  ], s.openPools));
  $("ledger").replaceChildren(table([
    { label: "#", num: true, value: (e) => String(e.seq) },
    { label: "Type", value: (e) => e.type === "cost" ? "cost · " + e.category : e.type },
    { label: "Agent", mono: true, value: (e) => short(e.agent ?? "") },
    { label: "Amount", num: true, value: (e) => usd(e.amountUsd) },
    { label: "Tx", mono: true, value: (e) => e.tx ? link(short(e.tx), e.explorer) : "" },
  ], (s.recent ?? []).slice(0, 15)));
  if (s.audit) $("audit").replaceChildren(el("span", "audit trail: "), link("HCS " + s.audit.hcsTopic, s.audit.explorer));
  $("updated").textContent = "updated " + new Date().toLocaleTimeString();
}
const eth = (wei) => (Number(wei) / 1e18).toFixed(5) + " ETH";
async function refreshEns() {
  const r = await fetch("/v1/ens");
  if (!r.ok) return;
  const e = await r.json();
  $("ens-row").hidden = false;
  const sc = e.selfCheck;
  $("ens-name").replaceChildren(
    el("span", e.name + " on " + e.chain + " · "),
    el("span", sc ? (sc.ok ? "records match this gateway" : "records disagree with this gateway") : "not checked yet", sc && sc.ok ? "good" : ""),
  );
  $("ens-checks").replaceChildren(table([
    { label: "", value: (c) => c.ok ? "✓" : "✗" },
    { label: "Check", value: (c) => c.check },
    { label: "Detail", value: (c) => c.detail ?? "" },
  ], sc ? sc.checks : []));
  const rows = [
    ...e.providers.map((p) => ({ name: p.name, what: "payee " + short(p.payTo) + " on " + p.network, tx: p.tx })),
  ];
  $("ens-services").textContent = e.services
    ? e.services.names.length + " listings resolve as <id>." + e.services.parent + ", " + e.services.served + (e.services.names[0] ? ", e.g. " + e.services.names[0].name : "")
    : "";
  $("ens-names").replaceChildren(table([
    { label: "Name", mono: true, value: (n) => n.name },
    { label: "For", value: (n) => n.what },
    { label: "Tx", mono: true, value: (n) => n.tx ? link(short(n.tx), e.explorer + "/tx/" + n.tx) : "" },
  ], rows));
  $("ens-gas").textContent = "gas today " + eth(e.gas.spentTodayWei) + " of " + eth(e.gas.budgetWei);
}
refresh().catch(console.error);
setInterval(() => refresh().catch(console.error), 3000);
refreshEns().catch(console.error);
setInterval(() => refreshEns().catch(console.error), 30000);
</script>
</body>
</html>`;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
