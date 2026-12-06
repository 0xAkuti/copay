import type { MouseEvent } from "react";
import { Icon } from "@/components/icons/Icon";
import { dollars, duration, providerHost, type CatalogResource } from "@/lib/gateway";
import { SortHeader, useTableSort } from "./ActivitySort";
import { ActivityTableFrame } from "./ActivityTableFrame";
import { PaymentRouteBadge } from "./PaymentRouteBadge";
import { ProviderLogo } from "./ProviderLogo";
import { ResourceEnsLink } from "./EnsIdentity";
import "@/styles/catalog-views.css";

export type CatalogLayout = "cards" | "table";

function LayoutIcon({ layout }: { layout: CatalogLayout }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true" focusable="false">
    {layout === "cards"
      ? <path d="M3 3H10V10H3ZM14 3H21V10H14ZM3 14H10V21H3ZM14 14H21V21H14Z" />
      : <path d="M3 4H21V20H3ZM3 9H21M3 14H21M10 4V20" />}
  </svg>;
}

export function CatalogViewToggle({ layout, onChange }: {
  layout: CatalogLayout;
  onChange: (layout: CatalogLayout) => void;
}) {
  return <div className="catalog-view-toggle" role="group" aria-label="Catalog layout">
    {(["cards", "table"] as const).map(value => <button
      key={value}
      type="button"
      aria-label={value === "cards" ? "Cards" : "Table"}
      title={value === "cards" ? "Cards" : "Table"}
      aria-pressed={layout === value}
      onClick={() => onChange(value)}
    ><LayoutIcon layout={value} /><span className="catalog-view-label">{value === "cards" ? "Cards" : "Table"}</span></button>)}
  </div>;
}

function sourceLabel(source: string) {
  return source === "submitted" ? "Community" : source === "public-feed" ? "Public feed" : "x402 discovery";
}

type Props = {
  resources: readonly CatalogResource[];
  layout: CatalogLayout;
  onSelect: (resource: CatalogResource) => void;
  expandHost?: HTMLElement | null;
};

const compareText = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" }).compare;

function priceMicros(value: string): bigint | null {
  // The gateway emits decimal USD with at most six fractional digits.
  const match = /^(-?)(\d{1,24})(?:\.(\d{1,6}))?$/.exec(value.trim());
  if (!match) return null;
  const amount = BigInt(match[2]) * 1_000_000n + BigInt((match[3] ?? "").padEnd(6, "0"));
  return match[1] ? -amount : amount;
}

const catalogColumns = {
  title: (a: CatalogResource, b: CatalogResource) => compareText(a.title, b.title),
  provider: (a: CatalogResource, b: CatalogResource) => compareText(providerHost(a.upstream), providerHost(b.upstream)),
  method: (a: CatalogResource, b: CatalogResource) => compareText(a.method, b.method),
  price: (a: CatalogResource, b: CatalogResource) => {
    const left = priceMicros(a.buyNowPriceUsd), right = priceMicros(b.buyNowPriceUsd);
    if (left === null) return right === null ? 0 : 1;
    if (right === null) return -1;
    return left - right;
  },
  age: (a: CatalogResource, b: CatalogResource) => {
    if (!Number.isFinite(a.ttlSeconds)) return Number.isFinite(b.ttlSeconds) ? 1 : 0;
    if (!Number.isFinite(b.ttlSeconds)) return -1;
    return a.ttlSeconds - b.ttlSeconds;
  },
};

function CatalogCard({ resource, onSelect }: Pick<Props, "onSelect"> & { resource: CatalogResource }) {
  return <article className="catalog-resource catalog-resource-clickable">
    <div className="catalog-resource-top"><span className="catalog-method">{resource.method}</span><span>{sourceLabel(resource.source)}</span></div>
    <div className="catalog-resource-identity">
      <ProviderLogo url={resource.upstream} title={resource.title} description={resource.description} tags={resource.tags} className="catalog-listing-logo" />
      <div><p className="catalog-provider">{providerHost(resource.upstream)}</p><PaymentRouteBadge resource={resource} /><h2 className="type-heading" title={resource.title}>{resource.title}</h2></div>
    </div>
    <ResourceEnsLink resourceId={resource.id} />
    <p className="catalog-description type-body text-ink-muted">{resource.description}</p>
    <div className="catalog-resource-price"><div><span>Buy now / per call</span><strong>{dollars(resource.buyNowPriceUsd)}</strong></div><span>Includes CoPay fee</span></div>
    <div className="catalog-resource-footer">
      <span className="catalog-resource-age"><span>Maximum response age</span><strong>{duration(resource.ttlSeconds)}</strong></span>
      <button type="button" className="catalog-text-link catalog-resource-open" aria-haspopup="dialog" onClick={() => onSelect(resource)} aria-label={`View ${resource.title} details`}>View API <Icon name="arrow-right" /></button>
    </div>
  </article>;
}

export function CatalogListings({ resources, layout, onSelect, expandHost }: Props) {
  const table = useTableSort<CatalogResource, keyof typeof catalogColumns>(resources, catalogColumns, { key: "age", direction: "ascending" });

  function selectRow(event: MouseEvent<HTMLTableRowElement>, resource: CatalogResource) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (event.target instanceof Element && event.target.closest("a, button, input, select, textarea, [role='button'], [contenteditable='true']")) return;
    if (window.getSelection()?.toString()) return;
    // The real button remains the keyboard action and receives focus back when the dialog closes.
    event.currentTarget.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
    onSelect(resource);
  }

  if (!resources.length) return null;

  if (layout === "cards") return <div className="catalog-grid">
    {table.rows.map(resource => <CatalogCard key={resource.id} resource={resource} onSelect={onSelect} />)}
  </div>;

  return <ActivityTableFrame className="catalog-listings-table" title="API catalog" description={`${resources.length} ${resources.length === 1 ? "API" : "APIs"} available`} expandHost={expandHost}>
    <table className="catalog-table">
      <caption className="sr-only">Available APIs / Buy-now prices include the CoPay service fee.</caption>
      <thead><tr>
        <SortHeader column="title" label="API" sort={table.sort} onSort={table.toggle} />
        <SortHeader column="provider" label="Provider" sort={table.sort} onSort={table.toggle} />
        <SortHeader column="method" label="Method" sort={table.sort} onSort={table.toggle} />
        <SortHeader column="price" label="Price / call" description="Includes CoPay fee" sort={table.sort} onSort={table.toggle} numeric />
        <SortHeader column="age" label="Maximum response age" sort={table.sort} onSort={table.toggle} numeric />
        <th scope="col"><span className="sr-only">API details</span></th>
      </tr></thead>
      <tbody>{table.rows.map(resource => <tr key={resource.id} onClick={event => selectRow(event, resource)}>
        <th scope="row"><div className="catalog-table-identity">
          <ProviderLogo url={resource.upstream} title={resource.title} description={resource.description} tags={resource.tags} className="catalog-listing-logo" />
          <div><span className="catalog-table-title" title={resource.title}>{resource.title}</span><span className="catalog-table-description">{resource.description}</span><ResourceEnsLink resourceId={resource.id} /></div>
        </div></th>
        <td className="catalog-table-provider"><div>{providerHost(resource.upstream)}</div><PaymentRouteBadge resource={resource} /></td>
        <td><span className="catalog-method">{resource.method}</span></td>
        <td className="catalog-table-price catalog-activity-number">{dollars(resource.buyNowPriceUsd)}</td>
        <td className="catalog-table-response-age catalog-activity-number">{duration(resource.ttlSeconds)}</td>
        <td><button type="button" className="catalog-text-link" aria-haspopup="dialog" onClick={() => onSelect(resource)} aria-label={`View ${resource.title} details`}>View API <Icon name="arrow-right" /></button></td>
      </tr>)}</tbody>
    </table>
  </ActivityTableFrame>;
}
