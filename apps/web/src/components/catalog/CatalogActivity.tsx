import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/icons/Icon";
import "@/styles/catalog-activity.css";

type Books = { cashIn: bigint; costs: bigint; payouts: bigint; liabilities: bigint; profit: bigint };
type Rail = { id: string; token: string; books: Books };
type Purchase = { id: string; resource?: string; rail: string; ageSeconds: number; consumers: number; cost: bigint; collected: bigint };
type Entry = { seq: number; ts: number; type: string; category?: string; rail: string; agent?: string; amount: bigint; ref?: string; tx?: string; explorer?: string };
type Stats = {
  rails: Rail[];
  purchases: number;
  consumers: number;
  savings: bigint;
  pools: { rail: string; key: string; pledges: number }[];
  purchasesRecent: Purchase[];
  entries: Entry[];
  audit?: { topic: string; explorer?: string };
};

const POLL_MS = 30_000;
const MILLION = 1_000_000n;
const dateTime = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Unexpected gateway response.");
  return value as Record<string, unknown>;
}

function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error("Unexpected gateway response.");
  return value;
}

function string(value: unknown): string {
  if (typeof value !== "string") throw new Error("Unexpected gateway response.");
  return value;
}

function optionalString(value: unknown): string | undefined {
  return value === undefined || value === null ? undefined : string(value);
}

function count(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new Error("Unexpected gateway response.");
  return value;
}

// Parse the gateway's decimal USD strings as integer micro-USD, without float rounding.
function micros(value: unknown): bigint {
  const text = string(value);
  if (!/^-?\d{1,24}(?:\.\d{1,6})?$/.test(text)) throw new Error("Unexpected gateway amount.");
  const [whole, fraction = ""] = text.replace(/^-/, "").split(".");
  const amount = BigInt(whole) * MILLION + BigInt(fraction.padEnd(6, "0"));
  return text.startsWith("-") ? -amount : amount;
}

function usd(value: bigint): string {
  const amount = value < 0n ? -value : value;
  const fraction = (amount % MILLION).toString().padStart(6, "0").replace(/0+$/, "");
  return `${value < 0n ? "−" : ""}$${(amount / MILLION).toLocaleString("en-US")}${fraction ? `.${fraction}` : ""}`;
}

function safeExplorer(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return undefined;
    const allowed = url.hostname === "hashscan.io"
      ? /^\/(?:testnet|mainnet)\/(?:transaction|topic)\//.test(url.pathname)
      : url.hostname === "signet.tachibtcscan.com" && url.pathname.startsWith("/tx/");
    return allowed ? url.href : undefined;
  } catch { return undefined; }
}

function parseStats(value: unknown): Stats {
  const data = object(value);
  const rails = list(data.rails).map((item): Rail => {
    const rail = object(item), b = object(rail.books);
    return { id: string(rail.id), token: string(rail.token), books: {
      cashIn: micros(b.cashIn), costs: micros(b.costs), payouts: micros(b.payouts),
      liabilities: micros(b.liabilities), profit: micros(b.profit),
    } };
  });
  const purchasesRecent = list(data.recentPurchases).map((item): Purchase => {
    const p = object(item);
    return { id: string(p.id), resource: optionalString(p.resource), rail: string(p.rail),
      ageSeconds: count(p.ageSeconds), consumers: count(p.consumers), cost: micros(p.costUsd), collected: micros(p.collectedUsd) };
  });
  const entries = list(data.recent).map((item): Entry => {
    const e = object(item), ts = count(e.ts);
    if (!Number.isFinite(new Date(ts).getTime())) throw new Error("Unexpected gateway timestamp.");
    return { seq: count(e.seq), ts, type: string(e.type), category: optionalString(e.category), rail: string(e.rail),
      agent: optionalString(e.agent), amount: micros(e.amountUsd), ref: optionalString(e.ref), tx: optionalString(e.tx), explorer: safeExplorer(e.explorer) };
  });
  const pools = list(data.openPools).map((item) => {
    const p = object(item);
    return { rail: string(p.rail), key: string(p.key), pledges: count(p.pledges) };
  });
  const audit = data.audit ? object(data.audit) : undefined;
  return { rails, purchases: count(data.purchases), consumers: count(data.consumers), savings: micros(data.savingsUsd),
    pools, purchasesRecent, entries, audit: audit ? { topic: string(audit.hcsTopic), explorer: safeExplorer(audit.explorer) } : undefined };
}

function railMark(id: string): { name: string; logo?: string } {
  if (/^hedera(?:$|[-:])/i.test(id)) return { name: "Hedera", logo: "/images/brands/hedera.svg" };
  if (/^tachi(?:$|[-:])/i.test(id)) return { name: "Tachi", logo: "/images/brands/tachi.svg" };
  return { name: "Other rail" };
}

function RailLabel({ id }: { id: string }) {
  const rail = railMark(id);
  return <span className="catalog-activity-rail">{rail.logo && <img src={rail.logo} alt="" width="20" height="20" />}{rail.name}</span>;
}

function purchaseExplorer(id: string, entries: Entry[]): string | undefined {
  const related = entries.filter((entry) => entry.ref === id && entry.explorer);
  return (related.find((entry) => entry.type === "cost" && entry.category === "upstream") ?? related.find((entry) => entry.type === "payment") ?? related[0])?.explorer;
}

function short(value: string): string {
  return value.length > 23 ? `${value.slice(0, 10)}…${value.slice(-7)}` : value;
}

function age(seconds: number): string {
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h ${Math.floor(seconds % 3600 / 60)}m ago`;
  return `${Math.floor(seconds / 86_400)}d ago`;
}

function eventName(entry: Entry): string {
  const events: Record<string, string> = { payment: "Payment", credit_spend: "Credit used", rebate: "Rebate credit", adjustment: "Credit adjustment", payout: "Credit withdrawal" };
  const costs: Record<string, string> = { upstream: "API acquisition", inference: "Inference cost", gas: "Network fees", hcs: "HCS cost", other: "Other cost" };
  return entry.type === "cost" ? costs[entry.category ?? "other"] ?? "Operating cost" : events[entry.type] ?? "Ledger entry";
}

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} target="_blank" rel="noopener noreferrer" className="catalog-activity-link">{children}<Icon name="external" /><span className="sr-only"> (opens in a new tab)</span></a>;
}

function TableRegion({ label, children }: { label: string; children: ReactNode }) {
  return <div className="catalog-activity-table-region" role="region" aria-label={label} tabIndex={0}>{children}</div>;
}

export function CatalogActivity() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let disposed = false;
    let controller: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function schedule() {
      clearTimeout(timer);
      if (!disposed && !document.hidden) timer = setTimeout(refresh, POLL_MS);
    }

    async function refresh() {
      if (disposed || controller || document.hidden) return;
      const request = new AbortController();
      controller = request;
      setLoading(true);
      const timeout = setTimeout(() => request.abort(), 15_000);
      try {
        const response = await fetch("/api/gateway/v1/stats", { signal: request.signal, headers: { Accept: "application/json" }, cache: "no-store" });
        if (!response.ok) throw new Error(`The gateway returned HTTP ${response.status}. Please try again.`);
        const next = parseStats(await response.json());
        if (!disposed) { setStats(next); setUpdatedAt(Date.now()); setError(null); }
      } catch (cause) {
        if (!disposed) {
          const message = request.signal.aborted ? "The gateway took too long to respond. Please try again."
            : cause instanceof Error && cause.message.startsWith("The gateway returned") ? cause.message
            : "We couldn’t load valid activity data from the gateway. Please try again.";
          setError(message);
        }
      } finally {
        clearTimeout(timeout);
        controller = null;
        if (!disposed) { setLoading(false); schedule(); }
      }
    }

    function visibilityChanged() {
      clearTimeout(timer);
      if (!document.hidden) void refresh();
    }

    document.addEventListener("visibilitychange", visibilityChanged);
    void refresh();
    return () => {
      disposed = true;
      clearTimeout(timer);
      controller?.abort();
      document.removeEventListener("visibilitychange", visibilityChanged);
    };
  }, [attempt]);

  const sum = (key: keyof Books) => stats?.rails.reduce((total, rail) => total + rail.books[key], 0n) ?? 0n;
  const metrics = stats ? [
    ["Revenue", usd(sum("cashIn")), "Cash received from agents."],
    ["Operating costs", usd(sum("costs")), "All recorded costs, including API purchases and gas."],
    ["Profit after liabilities", usd(sum("profit")), "After costs, payouts, and outstanding credits."],
    ["Agents saved", usd(stats.savings), "Compared with buying alone through CoPay."],
  ] : [];

  return (
    <section className="catalog-activity" aria-labelledby="catalog-activity-heading">
      <div className="catalog-activity-heading">
        <div><p className="type-small text-ink-muted">Activity / Gateway records</p><h2 id="catalog-activity-heading" className="type-heading">The shared purchases behind the numbers.</h2></div>
        <Button variant="secondary" onClick={() => setAttempt((current) => current + 1)} disabled={loading}>{loading ? "Refreshing…" : error ? "Retry activity" : "Refresh activity"}</Button>
      </div>
      <p className="catalog-activity-updated type-small text-ink-muted">
        {updatedAt ? <>Last refreshed <time dateTime={new Date(updatedAt).toISOString()}>{dateTime.format(updatedAt)}</time> / </> : null}
        Refreshes every 30 seconds while this page is visible.
      </p>
      {error && <div className="catalog-activity-error" role="alert"><Icon name="alert" /><div><p className="type-ui">{error}</p>{stats && <p className="type-small">Showing the last successfully loaded figures.</p>}</div></div>}
      {!stats && loading && <p className="catalog-activity-empty type-body" role="status">Loading activity from the gateway…</p>}
      {stats && <>
        <dl className="catalog-activity-metrics">{metrics.map(([label, value, detail]) => <div key={label} className={label === "Agents saved" ? "catalog-activity-saved" : undefined}><dt>{label}</dt><dd><strong>{value}</strong><span>{detail}</span></dd></div>)}</dl>
        <dl className="catalog-activity-counts">
          <div><dt>Purchases</dt><dd>{stats.purchases.toLocaleString()}<span>Lifetime acquisitions</span></dd></div>
          <div><dt>Consumer participations</dt><dd>{stats.consumers.toLocaleString()}<span>Purchases joined / Not unique agents</span></dd></div>
          <div><dt>Open pools</dt><dd>{stats.pools.length.toLocaleString()}<span>{stats.pools.reduce((total, pool) => total + pool.pledges, 0).toLocaleString()} pledges waiting</span></dd></div>
        </dl>
        <section className="catalog-activity-section" aria-labelledby="activity-books-heading">
          <div className="catalog-activity-section-title"><h3 id="activity-books-heading" className="type-heading">Books by payment rail</h3><p className="type-small text-ink-muted">Revenue − costs − payouts − owed credits = profit</p></div>
          {stats.rails.length ? <TableRegion label="Books by payment rail"><table><thead><tr><th scope="col">Rail / Asset</th><th scope="col" className="catalog-activity-number">Revenue</th><th scope="col" className="catalog-activity-number">Operating costs</th><th scope="col" className="catalog-activity-number">Credits owed</th><th scope="col" className="catalog-activity-number">Paid out</th><th scope="col" className="catalog-activity-number">Profit</th></tr></thead><tbody>{stats.rails.map((rail) => <tr key={rail.id}><th scope="row"><span className="catalog-activity-rail">{railMark(rail.id).logo && <img src={railMark(rail.id).logo} alt="" width="20" height="20" />}<span>{railMark(rail.id).name} / {rail.token}</span></span></th><td className="catalog-activity-number">{usd(rail.books.cashIn)}</td><td className="catalog-activity-number">{usd(rail.books.costs)}</td><td className="catalog-activity-number">{usd(rail.books.liabilities)}</td><td className="catalog-activity-number">{usd(rail.books.payouts)}</td><td className="catalog-activity-number">{usd(rail.books.profit)}</td></tr>)}</tbody></table></TableRegion> : <p className="catalog-activity-empty type-body">No payment-rail records yet.</p>}
        </section>
        <section className="catalog-activity-section" aria-labelledby="activity-purchases-heading">
          <div className="catalog-activity-section-title"><h3 id="activity-purchases-heading" className="type-heading">Recent purchases</h3><p className="type-small text-ink-muted">Retained responses / Lifetime totals shown above</p></div>
          {stats.purchasesRecent.length ? <TableRegion label="Recent shared purchases"><table><thead><tr><th scope="col">Resource</th><th scope="col">Rail</th><th scope="col">Transaction</th><th scope="col">Acquired</th><th scope="col" className="catalog-activity-number">Consumers</th><th scope="col" className="catalog-activity-number">API cost</th><th scope="col" className="catalog-activity-number">Net collected</th></tr></thead><tbody>{stats.purchasesRecent.map((purchase) => <tr key={purchase.id}><th scope="row" className="catalog-activity-resource"><span title={purchase.resource ?? purchase.id}>{purchase.resource ?? short(purchase.id)}</span></th><td><RailLabel id={purchase.rail} /></td><td>{(() => { const href = purchaseExplorer(purchase.id, stats.entries); return href ? <ExternalLink href={href}>View transaction</ExternalLink> : <span className="text-ink-muted">Ledger only</span>; })()}</td><td className="catalog-activity-nowrap">{age(purchase.ageSeconds)}</td><td className="catalog-activity-number">{purchase.consumers}</td><td className="catalog-activity-number">{usd(purchase.cost)}</td><td className="catalog-activity-number">{usd(purchase.collected)}</td></tr>)}</tbody></table></TableRegion> : <p className="catalog-activity-empty type-body">No retained purchases to show yet.</p>}
        </section>
        <section className="catalog-activity-section" aria-labelledby="activity-ledger-heading">
          <div className="catalog-activity-section-title"><h3 id="activity-ledger-heading" className="type-heading">Recent ledger activity</h3><p className="type-small text-ink-muted">Payments, costs, and credits / Latest {stats.entries.length} records</p></div>
          {stats.entries.length ? <TableRegion label="Recent gateway ledger activity"><table><thead><tr><th scope="col">Event</th><th scope="col">Rail</th><th scope="col">Agent</th><th scope="col" className="catalog-activity-number">Amount</th><th scope="col">Recorded</th><th scope="col">Receipt</th></tr></thead><tbody>{stats.entries.map((entry) => <tr key={entry.seq}><th scope="row"><span className="catalog-activity-event">{eventName(entry)}<small>#{entry.seq}</small></span></th><td><RailLabel id={entry.rail} /></td><td className="catalog-activity-account">{entry.agent ? <span title={entry.agent}>{short(entry.agent)}</span> : "—"}</td><td className="catalog-activity-number">{usd(entry.amount)}</td><td className="catalog-activity-nowrap"><time dateTime={new Date(entry.ts).toISOString()}>{dateTime.format(entry.ts)}</time></td><td>{entry.tx ? entry.explorer ? <ExternalLink href={entry.explorer}>View transaction</ExternalLink> : <span title={entry.tx}>{short(entry.tx)}</span> : <span className="text-ink-muted">Ledger only</span>}</td></tr>)}</tbody></table></TableRegion> : <p className="catalog-activity-empty type-body">No ledger activity recorded yet.</p>}
        </section>
        <div className="catalog-activity-footer"><p className="type-small text-ink-muted">Figures come from CoPay’s gateway ledger. Credit entries are ledger records; transaction links are shown when a receipt is available.</p>{stats.audit?.explorer && <ExternalLink href={stats.audit.explorer}>View HCS audit trail</ExternalLink>}</div>
      </>}
    </section>
  );
}

export default CatalogActivity;
