import type { MouseEvent } from "react";
import { Icon } from "@/components/icons/Icon";
import { dollars, duration, providerHost, type CatalogResource } from "@/lib/gateway";
import { ProviderLogo } from "./ProviderLogo";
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
      aria-pressed={layout === value}
      onClick={() => onChange(value)}
    ><LayoutIcon layout={value} />{value === "cards" ? "Cards" : "Table"}</button>)}
  </div>;
}

function sourceLabel(source: string) {
  return source === "submitted" ? "Community" : source === "public-feed" ? "Public feed" : "x402 discovery";
}

type Props = {
  resources: readonly CatalogResource[];
  layout: CatalogLayout;
  onSelect: (resource: CatalogResource) => void;
};

function CatalogCard({ resource, onSelect }: Pick<Props, "onSelect"> & { resource: CatalogResource }) {
  return <article className="catalog-resource catalog-resource-clickable">
    <div className="catalog-resource-top"><span className="catalog-method">{resource.method}</span><span>{sourceLabel(resource.source)}</span></div>
    <div className="catalog-resource-identity">
      <ProviderLogo url={resource.upstream} title={resource.title} className="catalog-listing-logo" />
      <div><p className="catalog-provider">{providerHost(resource.upstream)}</p><h2 className="type-heading" title={resource.title}>{resource.title}</h2></div>
    </div>
    <p className="catalog-description type-body text-ink-muted">{resource.description}</p>
    <div className="catalog-resource-price"><div><span>Buy now / per call</span><strong>{dollars(resource.buyNowPriceUsd)}</strong></div><span>Includes CoPay fee</span></div>
    <div className="catalog-resource-footer">
      <span className="catalog-resource-age"><span>Maximum response age</span><strong>{duration(resource.ttlSeconds)}</strong></span>
      <button type="button" className="catalog-text-link catalog-resource-open" aria-haspopup="dialog" onClick={() => onSelect(resource)} aria-label={`View ${resource.title} details`}>View API <Icon name="arrow-right" /></button>
    </div>
  </article>;
}

export function CatalogListings({ resources, layout, onSelect }: Props) {
  function selectRow(event: MouseEvent<HTMLTableRowElement>, resource: CatalogResource) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (event.target instanceof Element && event.target.closest("a, button, input, select, textarea, [role='button'], [contenteditable='true']")) return;
    if (window.getSelection()?.toString()) return;
    // The real button remains the keyboard action and receives focus back when the dialog closes.
    event.currentTarget.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
    onSelect(resource);
  }

  if (layout === "cards") return <div className="catalog-grid">
    {resources.map(resource => <CatalogCard key={resource.id} resource={resource} onSelect={onSelect} />)}
  </div>;

  return <div className="catalog-table-scroll" role="region" aria-label="API catalog table" tabIndex={0}>
    <table className="catalog-table">
      <caption className="sr-only">Available APIs / Buy-now prices include the CoPay service fee.</caption>
      <thead><tr>
        <th scope="col">API</th><th scope="col">Provider</th><th scope="col">Method</th>
        <th scope="col">Price / call<span>Includes CoPay fee</span></th><th scope="col">Maximum response age</th><th scope="col"><span className="sr-only">API details</span></th>
      </tr></thead>
      <tbody>{resources.map(resource => <tr key={resource.id} onClick={event => selectRow(event, resource)}>
        <th scope="row"><div className="catalog-table-identity">
          <ProviderLogo url={resource.upstream} title={resource.title} className="catalog-listing-logo" />
          <div><span className="catalog-table-title" title={resource.title}>{resource.title}</span><span className="catalog-table-description">{resource.description}</span></div>
        </div></th>
        <td className="catalog-table-provider">{providerHost(resource.upstream)}</td>
        <td><span className="catalog-method">{resource.method}</span></td>
        <td className="catalog-table-price">{dollars(resource.buyNowPriceUsd)}</td>
        <td className="catalog-table-response-age">{duration(resource.ttlSeconds)}</td>
        <td><button type="button" className="catalog-text-link" aria-haspopup="dialog" onClick={() => onSelect(resource)} aria-label={`View ${resource.title} details`}>View API <Icon name="arrow-right" /></button></td>
      </tr>)}</tbody>
    </table>
  </div>;
}
