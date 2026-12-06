import { useEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/icons/Icon";
import { gatewayJson } from "@/lib/gateway";
import { useGatewayEnvironment } from "@/lib/gateway-environment";
import { selectActivityRails } from "@/lib/activity-rails";
import { purchaseReceipts, receiptNetworkName, safeExplorer, type PurchaseReceipts } from "@/lib/activity-receipts";
import { SortHeader, useTableSort } from "./ActivitySort";
import { ActivityTableFrame } from "./ActivityTableFrame";
import "@/styles/catalog-activity.css";

type Books = { cashIn: bigint; costs: bigint; payouts: bigint; liabilities: bigint; profit: bigint };
type Rail = { id: string; network?: string; token: string; books: Books; savings: bigint };
type Purchase = PurchaseReceipts & { id: string; resource?: string; rail: string; ageSeconds: number; consumers: number; cost: bigint; collected: bigint };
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

function parseStats(value: unknown): Stats {
  const data = object(value);
  const rails = list(data.rails).map((item): Rail => {
    const rail = object(item), b = object(rail.books);
    return { id: string(rail.id), network: optionalString(rail.network), token: string(rail.token), savings: micros(rail.savingsUsd), books: {
      cashIn: micros(b.cashIn), costs: micros(b.costs), payouts: micros(b.payouts),
      liabilities: micros(b.liabilities), profit: micros(b.profit),
    } };
  });
  const entries = list(data.recent).map((item): Entry => {
    const e = object(item), ts = count(e.ts);
    if (!Number.isFinite(new Date(ts).getTime())) throw new Error("Unexpected gateway timestamp.");
    const network = e.type === "cost" && e.category === "upstream" ? optionalString(e.txNetwork) : rails.find(rail => rail.id === e.rail)?.network;
    return { seq: count(e.seq), ts, type: string(e.type), category: optionalString(e.category), rail: string(e.rail),
      agent: optionalString(e.agent), amount: micros(e.amountUsd), ref: optionalString(e.ref), tx: optionalString(e.tx), explorer: network ? safeExplorer(e.explorer, network) : undefined };
  });
  const purchasesRecent = list(data.recentPurchases).map((item): Purchase => {
    const p = object(item);
    return { id: string(p.id), resource: optionalString(p.resource), rail: string(p.rail),
      ageSeconds: count(p.ageSeconds), consumers: count(p.consumers), cost: micros(p.costUsd), collected: micros(p.collectedUsd),
      ...purchaseReceipts(p, entries, rails.find(rail => rail.id === p.rail)?.network) };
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

function PurchaseReceipt({ purchase }: { purchase: Purchase }) {
  const { receipt, providerReceipt, receiptStatus } = purchase;
  return <div className="catalog-activity-receipts">
    {receipt?.explorer ? <ExternalLink href={receipt.explorer}>View payment</ExternalLink>
      : receipt ? <span title={`${receiptNetworkName(receipt.network)}: ${receipt.tx}`}>{short(receipt.tx)}</span>
      : <span className="text-ink-muted" title={receiptStatus === "ledger_only" ? "Paid with credits; no new on-chain payment." : "The gateway did not return a payment transaction for this purchase."}>{receiptStatus === "ledger_only" ? "Paid with credits" : "Receipt unavailable"}</span>}
    {providerReceipt && <small>{providerReceipt.explorer
      ? <ExternalLink href={providerReceipt.explorer}>Provider / {receiptNetworkName(providerReceipt.network)}</ExternalLink>
      : <span title={providerReceipt.tx}>Provider / {receiptNetworkName(providerReceipt.network)}: {short(providerReceipt.tx)}</span>}</small>}
  </div>;
}

const compareText = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" }).compare;
const railText = (id: string) => `${railMark(id).name} ${id}`;
const bookColumns = {
  rail: (a: Rail, b: Rail) => compareText(`${railText(a.id)} ${a.token}`, `${railText(b.id)} ${b.token}`),
  revenue: (a: Rail, b: Rail) => a.books.cashIn - b.books.cashIn,
  costs: (a: Rail, b: Rail) => a.books.costs - b.books.costs,
  credits: (a: Rail, b: Rail) => a.books.liabilities - b.books.liabilities,
  payouts: (a: Rail, b: Rail) => a.books.payouts - b.books.payouts,
  profit: (a: Rail, b: Rail) => a.books.profit - b.books.profit,
};
const purchaseColumns = {
  resource: (a: Purchase, b: Purchase) => compareText(a.resource ?? a.id, b.resource ?? b.id),
  rail: (a: Purchase, b: Purchase) => compareText(railText(a.rail), railText(b.rail)),
  transaction: (a: Purchase, b: Purchase) => Number(Boolean(a.receipt)) - Number(Boolean(b.receipt)),
  acquired: (a: Purchase, b: Purchase) => a.ageSeconds - b.ageSeconds,
  consumers: (a: Purchase, b: Purchase) => a.consumers - b.consumers,
  cost: (a: Purchase, b: Purchase) => a.cost - b.cost,
  collected: (a: Purchase, b: Purchase) => a.collected - b.collected,
};
const ledgerColumns = {
  event: (a: Entry, b: Entry) => compareText(eventName(a), eventName(b)),
  rail: (a: Entry, b: Entry) => compareText(railText(a.rail), railText(b.rail)),
  agent: (a: Entry, b: Entry) => compareText(a.agent ?? "", b.agent ?? ""),
  amount: (a: Entry, b: Entry) => a.amount - b.amount,
  recorded: (a: Entry, b: Entry) => a.ts - b.ts,
  receipt: (a: Entry, b: Entry) => Number(Boolean(a.tx)) - Number(Boolean(b.tx)),
};

export function CatalogActivity() {
  const { environment, gateway } = useGatewayEnvironment();
  const [searchParams, setSearchParams] = useSearchParams();
  const tachiOnly = environment === "testnet" && searchParams.get("rail") === "tachi";
  const [stats, setStats] = useState<Stats | null>(null);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [hiddenRails, setHiddenRails] = useState<string[]>([]);

  useEffect(() => {
    setStats(null); setUpdatedAt(null); setError(null); setLoading(true); setHiddenRails([]);
  }, [environment]);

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
        const next = parseStats(await gatewayJson("/v1/stats", { signal: request.signal }, environment));
        if (!disposed) { setStats(next); setUpdatedAt(Date.now()); setError(null); }
      } catch (cause) {
        if (!disposed) {
          const message = request.signal.aborted ? "The gateway took too long to respond. Please try again."
            : cause instanceof Error && cause.message.startsWith("Gateway returned") ? `${cause.message} Please try again.`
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
  }, [attempt, environment]);

  const refreshActivity = () => setAttempt(current => current + 1);

  const selectedRails = selectActivityRails(stats?.rails ?? [], hiddenRails, tachiOnly);
  const selectedIds = new Set(selectedRails.map(rail => rail.id));
  const allRails = !tachiOnly && selectedRails.length === stats?.rails.length;
  const matchesRail = (id: string) => allRails || selectedIds.has(id);
  const pools = stats?.pools.filter(pool => matchesRail(pool.rail)) ?? [];
  const purchases = stats?.purchasesRecent.filter(purchase => matchesRail(purchase.rail)) ?? [];
  const entries = stats?.entries.filter(entry => matchesRail(entry.rail)) ?? [];
  const booksTable = useTableSort<Rail, keyof typeof bookColumns>(selectedRails, bookColumns, { key: "rail", direction: "ascending" });
  const purchasesTable = useTableSort<Purchase, keyof typeof purchaseColumns>(purchases, purchaseColumns, { key: "acquired", direction: "ascending" });
  const ledgerTable = useTableSort<Entry, keyof typeof ledgerColumns>(entries, ledgerColumns, { key: "recorded", direction: "descending" });
  const sum = (key: keyof Books) => selectedRails.reduce((total, rail) => total + rail.books[key], 0n);
  function toggleRail(id: string) {
    if (selectedIds.has(id) && selectedRails.length === 1) return;
    setHiddenRails((stats?.rails ?? []).filter(rail => rail.id === id ? selectedIds.has(id) : !selectedIds.has(rail.id)).map(rail => rail.id));
    if (searchParams.has("rail")) setSearchParams(params => { params.delete("rail"); return params; }, { replace: true });
  }
  function showTachiActivity() {
    setSearchParams(params => {
      params.set("network", "testnet");
      params.set("rail", "tachi");
      return params;
    }, { replace: true });
  }
  const railControls = stats && stats.rails.length > 0 ? <div className="catalog-activity-rail-toggles" role="group" aria-label="Payment rails">
    <span className="type-small text-ink-muted">Payment rails</span>
    {stats.rails.map(rail => <button key={rail.id} type="button" aria-pressed={selectedIds.has(rail.id)} aria-disabled={selectedIds.has(rail.id) && selectedRails.length === 1} onClick={() => toggleRail(rail.id)}><RailLabel id={rail.id} /></button>)}
    {environment === "mainnet" && <span className="catalog-activity-testnet">
      <button type="button" aria-label="Tachi — Only Testnet. View Tachi activity" onClick={showTachiActivity}>
        <RailLabel id="tachi" /><small>Testnet</small>
      </button>
      <span className="catalog-activity-testnet-tooltip" role="tooltip" aria-hidden="true">Only Testnet</span>
    </span>}
  </div> : undefined;
  const metrics = stats ? [
    ["Revenue", usd(sum("cashIn")), "Cash received from agents."],
    ["Operating costs", usd(sum("costs")), "All recorded costs, including API purchases and gas."],
    ["Profit after liabilities", usd(sum("profit")), "After costs, payouts, and outstanding credits."],
    ["Agents saved", usd(allRails ? stats.savings : selectedRails.reduce((total, rail) => total + rail.savings, 0n)), "Compared with buying alone through CoPay."],
  ] : [];

  return (
    <section className="catalog-activity" aria-labelledby="catalog-activity-heading">
      <div className="catalog-activity-heading">
        <div><p className="type-small text-ink-muted">Activity / Gateway records</p><h2 id="catalog-activity-heading" className="type-heading">The shared purchases behind the numbers.</h2></div>
        <Button variant="secondary" onClick={refreshActivity} disabled={loading}>{loading ? "Refreshing…" : error ? "Retry activity" : "Refresh activity"}</Button>
      </div>
      <div className="catalog-activity-updated type-small text-ink-muted">
        <p>
          {updatedAt ? <>Last refreshed <time dateTime={new Date(updatedAt).toISOString()}>{dateTime.format(updatedAt)}</time> / </> : null}
          Refreshes every 30 seconds while this page is visible.
        </p>
        <ExternalLink href={`${gateway}/v1/stats`}>{gateway.replace(/^https?:\/\//, "")}/v1/stats</ExternalLink>
      </div>
      {error && <div className="catalog-activity-error" role="alert"><Icon name="alert" /><div><p className="type-ui">{error}</p>{stats && <p className="type-small">Showing the last successfully loaded figures.</p>}</div></div>}
      {!stats && loading && <p className="catalog-activity-empty type-body" role="status">Loading activity from the gateway…</p>}
      {stats && <>
        {stats.rails.length > 0 && <div className="catalog-activity-filters">{railControls}</div>}
        {tachiOnly && selectedRails.length === 0 && <p className="catalog-activity-empty type-body" role="status">No Tachi activity is available from the testnet gateway yet.</p>}
        <dl className="catalog-activity-metrics">{metrics.map(([label, value, detail]) => <div key={label} className={label === "Agents saved" ? "catalog-activity-saved" : undefined}><dt>{label}</dt><dd><strong>{value}</strong><span>{detail}</span></dd></div>)}</dl>
        <dl className="catalog-activity-counts">
          <div><dt>Purchases</dt><dd>{stats.purchases.toLocaleString()}<span>Lifetime acquisitions / All rails</span></dd></div>
          <div><dt>Consumer participations</dt><dd>{stats.consumers.toLocaleString()}<span>Purchases joined / All rails / Not unique agents</span></dd></div>
          <div><dt>Open pools</dt><dd>{pools.length.toLocaleString()}<span>{pools.reduce((total, pool) => total + pool.pledges, 0).toLocaleString()} pledges waiting / {allRails ? "All rails" : "Selected rails"}</span></dd></div>
        </dl>
        <ActivityTableFrame title="Books by payment rail" description="Revenue − costs − payouts − owed credits = profit" controls={railControls} onRefresh={refreshActivity} refreshing={loading} hasRows={booksTable.rows.length > 0} empty={<p className="catalog-activity-empty type-body">No payment-rail records yet.</p>}>
          <table><thead><tr>
            <SortHeader column="rail" label="Rail / Asset" sort={booksTable.sort} onSort={booksTable.toggle} />
            <SortHeader column="revenue" label="Revenue" sort={booksTable.sort} onSort={booksTable.toggle} numeric />
            <SortHeader column="costs" label="Operating costs" sort={booksTable.sort} onSort={booksTable.toggle} numeric />
            <SortHeader column="credits" label="Credits owed" sort={booksTable.sort} onSort={booksTable.toggle} numeric />
            <SortHeader column="payouts" label="Paid out" sort={booksTable.sort} onSort={booksTable.toggle} numeric />
            <SortHeader column="profit" label="Profit" sort={booksTable.sort} onSort={booksTable.toggle} numeric />
          </tr></thead><tbody>{booksTable.rows.map(rail => <tr key={rail.id}>
            <th scope="row"><span className="catalog-activity-rail"><RailLabel id={rail.id} /><span>/ {rail.token}</span></span></th>
            <td className="catalog-activity-number">{usd(rail.books.cashIn)}</td><td className="catalog-activity-number">{usd(rail.books.costs)}</td><td className="catalog-activity-number">{usd(rail.books.liabilities)}</td><td className="catalog-activity-number">{usd(rail.books.payouts)}</td><td className="catalog-activity-number">{usd(rail.books.profit)}</td>
          </tr>)}</tbody></table>
        </ActivityTableFrame>
        <ActivityTableFrame title="Recent purchases" description={<>Showing {purchases.length} of {stats.purchasesRecent.length} recent purchases</>} controls={railControls} onRefresh={refreshActivity} refreshing={loading} hasRows={purchasesTable.rows.length > 0} empty={<p className="catalog-activity-empty type-body">{allRails ? "No purchases to show yet." : "No purchases for the selected rails in the latest activity."}</p>}>
          <table><thead><tr>
            <SortHeader column="resource" label="Resource" sort={purchasesTable.sort} onSort={purchasesTable.toggle} />
            <SortHeader column="rail" label="Rail" sort={purchasesTable.sort} onSort={purchasesTable.toggle} />
            <SortHeader column="transaction" label="Payment receipt" sort={purchasesTable.sort} onSort={purchasesTable.toggle} />
            <SortHeader column="acquired" label="Acquired" sort={purchasesTable.sort} onSort={purchasesTable.toggle} />
            <SortHeader column="consumers" label="Consumers" sort={purchasesTable.sort} onSort={purchasesTable.toggle} numeric />
            <SortHeader column="cost" label="API cost" sort={purchasesTable.sort} onSort={purchasesTable.toggle} numeric />
            <SortHeader column="collected" label="Net collected" sort={purchasesTable.sort} onSort={purchasesTable.toggle} numeric />
          </tr></thead><tbody>{purchasesTable.rows.map(purchase => <tr key={purchase.id}>
            <th scope="row" className="catalog-activity-resource"><span title={purchase.resource ?? purchase.id}>{purchase.resource ?? short(purchase.id)}</span></th>
            <td><RailLabel id={purchase.rail} /></td>
            <td><PurchaseReceipt purchase={purchase} /></td>
            <td className="catalog-activity-nowrap">{age(purchase.ageSeconds)}</td><td className="catalog-activity-number">{purchase.consumers}</td><td className="catalog-activity-number">{usd(purchase.cost)}</td><td className="catalog-activity-number">{usd(purchase.collected)}</td>
          </tr>)}</tbody></table>
        </ActivityTableFrame>
        <ActivityTableFrame title="Recent ledger activity" description={<>Payments, costs, and credits / Showing {entries.length} of {stats.entries.length} recent records</>} controls={railControls} onRefresh={refreshActivity} refreshing={loading} hasRows={ledgerTable.rows.length > 0} empty={<p className="catalog-activity-empty type-body">{allRails ? "No ledger activity recorded yet." : "No records for the selected rails in the latest ledger activity."}</p>}>
          <table><thead><tr>
            <SortHeader column="event" label="Event" sort={ledgerTable.sort} onSort={ledgerTable.toggle} />
            <SortHeader column="rail" label="Rail" sort={ledgerTable.sort} onSort={ledgerTable.toggle} />
            <SortHeader column="agent" label="Agent" sort={ledgerTable.sort} onSort={ledgerTable.toggle} />
            <SortHeader column="amount" label="Amount" sort={ledgerTable.sort} onSort={ledgerTable.toggle} numeric />
            <SortHeader column="recorded" label="Recorded" sort={ledgerTable.sort} onSort={ledgerTable.toggle} />
            <SortHeader column="receipt" label="Receipt" sort={ledgerTable.sort} onSort={ledgerTable.toggle} />
          </tr></thead><tbody>{ledgerTable.rows.map(entry => <tr key={entry.seq}>
            <th scope="row"><span className="catalog-activity-event">{eventName(entry)}<small>#{entry.seq}</small></span></th>
            <td><RailLabel id={entry.rail} /></td><td className="catalog-activity-account">{entry.agent ? <span title={entry.agent}>{short(entry.agent)}</span> : "—"}</td><td className="catalog-activity-number">{usd(entry.amount)}</td>
            <td className="catalog-activity-nowrap"><time dateTime={new Date(entry.ts).toISOString()}>{dateTime.format(entry.ts)}</time></td>
            <td>{entry.tx ? entry.explorer ? <ExternalLink href={entry.explorer}>View transaction</ExternalLink> : <span title={entry.tx}>{short(entry.tx)}</span> : <span className="text-ink-muted">Ledger only</span>}</td>
          </tr>)}</tbody></table>
        </ActivityTableFrame>
        <div className="catalog-activity-footer"><p className="type-small text-ink-muted">Payment receipts show agents’ payments to CoPay. Provider receipts show CoPay’s upstream purchases. Credit-only purchases are recorded in the ledger.</p>{stats.audit?.explorer && <ExternalLink href={stats.audit.explorer}>View HCS audit trail</ExternalLink>}</div>
      </>}
    </section>
  );
}

export default CatalogActivity;
