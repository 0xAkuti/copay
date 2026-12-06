import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { Section } from "@/components/ui/Section";
import { Icon } from "@/components/icons/Icon";
import { AddEndpoint } from "@/components/catalog/AddEndpoint";
import { AgentConnect } from "@/components/catalog/AgentConnect";
import { GatewayEnsProvider, useGatewayEns } from "@/components/catalog/GatewayEnsProvider";
import { EnsIdentity } from "@/components/catalog/EnsIdentity";
import { ResourceDetails } from "@/components/catalog/ResourceDetails";
import { CatalogListings, CatalogViewToggle, type CatalogLayout } from "@/components/catalog/CatalogListings";
import { CatalogFilters, emptyCatalogFilters, matchesCatalogFilters } from "@/components/catalog/CatalogFilters";
import { useGatewayEnvironment } from "@/lib/gateway-environment";
import { environmentLabel, environmentPath, isGatewayEnvironment } from "@/lib/gateway-config";
import { gatewayJson, providerHost, readCatalog, type CatalogResource } from "@/lib/gateway";
import "@/styles/catalog.css";

const CatalogActivity = lazy(() => import("@/components/catalog/CatalogActivity"));
const tabs = [
  { id: "browse", path: "/catalog", label: "Browse APIs", icon: "search" },
  { id: "connect", path: "/catalog/connect", label: "Use with AI", icon: "service-custom-software" },
  { id: "activity", path: "/catalog/activity", label: "Activity", icon: "service-data-analytics" },
  { id: "add", path: "/catalog/add", label: "Add your x402", icon: "plus" },
] as const;

export default function CatalogPage() {
  const { environment } = useGatewayEnvironment();
  return <GatewayEnsProvider key={environment}><CatalogContent /></GatewayEnsProvider>;
}

function CatalogContent() {
  const { environment } = useGatewayEnvironment();
  const { report } = useGatewayEns();
  const [params] = useSearchParams();
  const { pathname, hash } = useLocation();
  const navigate = useNavigate();
  const path = pathname.replace(/\/+$/, "");
  const legacyTab = path === "/catalog" ? tabs.find(item => item.id === params.get("view")) : undefined;
  const tab = (legacyTab ?? tabs.find(item => item.path === path) ?? tabs[0]).id;
  const [resources, setResources] = useState<CatalogResource[]>([]);
  const [loadedEnvironment, setLoadedEnvironment] = useState(environment);
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState(emptyCatalogFilters);
  const [layout, setLayout] = useState<CatalogLayout>("table");
  const [toolsOpen, setToolsOpen] = useState(true);
  const [toolsAnimating, setToolsAnimating] = useState(false);
  const [selected, setSelected] = useState<CatalogResource | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [updated, setUpdated] = useState<Date | null>(null);
  const [revision, setRevision] = useState(0);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const searchRef = useRef<HTMLInputElement>(null);
  const [expandHost, setExpandHost] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!legacyTab) return;
    const remaining = new URLSearchParams(params);
    remaining.delete("view");
    navigate({ pathname: legacyTab.path, search: remaining.toString(), hash }, { replace: true });
  }, [legacyTab, params, hash, navigate]);
  useEffect(() => {
    if (legacyTab || isGatewayEnvironment(params.get("network"))) return;
    const remaining = new URLSearchParams(params);
    remaining.set("network", environment);
    navigate({ pathname, search: remaining.toString(), hash }, { replace: true });
  }, [environment, legacyTab, params, pathname, hash, navigate]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError("");
    if (loadedEnvironment !== environment) {
      setResources([]); setUpdated(null); setSelected(null); setFilters(emptyCatalogFilters); setLoadedEnvironment(environment);
    }
    gatewayJson("/v1/catalog", { signal: controller.signal }, environment).then(readCatalog).then(data => {
      if (!controller.signal.aborted) { setResources(data); setUpdated(new Date()); }
    }).catch(e => { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "The catalog could not be loaded."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [revision, environment]);
  function chooseTab(id: string) {
    setToolsAnimating(false);
    const destination = tabs.find(item => item.id === id);
    if (destination && destination.path !== path) navigate(environmentPath(destination.path, environment));
  }
  const needle = search.trim().toLowerCase();
  const currentResources = loadedEnvironment === environment ? resources : [];
  const filtered = currentResources.filter(r =>
    matchesCatalogFilters(r, filters) &&
    (!needle || `${r.title} ${r.description} ${r.id} ${providerHost(r.upstream)} ${r.tags.join(" ")} ${report?.services.find(service => service.resource === r.id)?.name ?? ""}`.toLowerCase().includes(needle)),
  );
  return <Section aria-labelledby="catalog-heading" className="catalog-page">
    <header className="catalog-hero"><div><p className="catalog-eyebrow">The CoPay catalog / {environmentLabel(environment)}</p><h1 id="catalog-heading" className="type-display-m">Find your next<br />shared request.</h1></div><p className="type-lead text-ink-muted">Explore available APIs, check a price and put your agent to work. Bring your own x402 endpoint to make it part of the catalog.</p></header>
    <EnsIdentity />
    <div className="catalog-tabs-row" data-has-tools={tab === "browse"}>
      <div className="catalog-tabs" role="tablist" aria-label="Catalog sections">{tabs.map((item, i) => <button key={item.id} ref={node => { tabRefs.current[i] = node; }} id={`catalog-tab-${item.id}`} type="button" role="tab" aria-selected={item.id === tab} tabIndex={item.id === tab ? 0 : -1} aria-controls="catalog-panel" onClick={() => chooseTab(item.id)} onKeyDown={event => {
      let next: number | undefined;
      if (event.key === "ArrowRight") next = (i + 1) % tabs.length;
      if (event.key === "ArrowLeft") next = (i + tabs.length - 1) % tabs.length;
      if (event.key === "Home") next = 0;
      if (event.key === "End") next = tabs.length - 1;
      if (next !== undefined) { event.preventDefault(); chooseTab(tabs[next].id); tabRefs.current[next]?.focus(); }
    }}><Icon name={item.icon} /><span>{item.label}</span></button>)}</div>
      {tab === "browse" && <button
        type="button"
        className="catalog-tools-toggle"
        aria-label={toolsOpen ? "Collapse tools" : "Expand tools"}
        title={toolsOpen ? "Collapse tools" : "Expand tools"}
        aria-expanded={toolsOpen}
        aria-controls="catalog-tools"
        onClick={event => {
          event.currentTarget.focus({ preventScroll: true });
          setToolsAnimating(true);
          setToolsOpen(open => !open);
        }}
      ><Icon name="arrow-right" /></button>}
    </div>
    <div id="catalog-panel" role="tabpanel" aria-labelledby={`catalog-tab-${tab}`} tabIndex={0}>
      {tab === "browse" && <>
        <div id="catalog-tools" className="catalog-tools" data-open={toolsOpen} data-animating={toolsAnimating} inert={!toolsOpen} onTransitionEnd={event => {
          if (event.target === event.currentTarget && event.propertyName === "grid-template-rows") setToolsAnimating(false);
        }}>
          <div className="catalog-tools-inner">
            <div className="catalog-toolbar">
              <div className="catalog-search"><Icon name="search" /><label className="sr-only" htmlFor="catalog-search">Search APIs</label><input ref={searchRef} id="catalog-search" type="search" placeholder="Search APIs, providers or data…" value={search} onChange={e => setSearch(e.target.value)} spellCheck={false} autoComplete="off" />{search && <button type="button" className="catalog-search-clear" aria-label="Clear search" onClick={() => { setSearch(""); searchRef.current?.focus(); }}><Icon name="close" size={20} /></button>}</div>
              <CatalogFilters resources={currentResources} value={filters} onChange={setFilters} />
              <CatalogViewToggle layout={layout} onChange={setLayout} />
              <div className="catalog-toolbar-actions">
                <button type="button" className="catalog-toolbar-icon catalog-refresh" aria-label={loading ? "Refreshing APIs" : "Refresh APIs"} disabled={loading} onClick={() => setRevision(r => r + 1)}><Icon name="reuse" /></button>
                <div ref={setExpandHost} className="catalog-toolbar-expand" />
              </div>
            </div>
            <div className="catalog-results-row" data-table={layout === "table" && filtered.length > 0}><div className="catalog-results-meta"><p role="status">{updated ? `${filtered.length} of ${resources.length} APIs` : loading ? "Loading catalog…" : "Catalog unavailable"}</p>{updated && <p>Updated {updated.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} / Prices in USD</p>}</div></div>
          </div>
        </div>
        {error && <div role="alert" className="catalog-feedback">{updated ? "Showing the last loaded catalog. " : "We couldn’t load the catalog. "}{error} <button type="button" className="catalog-text-link" onClick={() => setRevision(r => r + 1)}>Try again</button></div>}
        {loading && !updated && <div className="catalog-loading" role="status"><Icon name="reuse" /> Connecting to the catalog…</div>}
        {updated && !filtered.length && <div className="catalog-empty"><h2 className="type-heading">{resources.length ? "No matching APIs." : "No APIs are currently listed."}</h2><p className="type-body">{resources.length ? "Try a different search or filter." : "Refresh the catalog or add a compatible x402 endpoint."}</p>{resources.length > 0 && <button className="catalog-small-button" type="button" onClick={() => { setSearch(""); setFilters(emptyCatalogFilters); }}>Clear filters</button>}</div>}
        <CatalogListings resources={filtered} layout={layout} onSelect={setSelected} expandHost={expandHost} />
        <aside className="catalog-planned"><p className="catalog-eyebrow">On the horizon / Planned</p><h2 className="type-heading">More financial data. More possibilities.</h2><p className="type-body text-ink-muted">Company reports and broader financial research are areas we want to bring into CoPay. These categories aren’t available to purchase here yet.</p><button className="catalog-text-link" type="button" onClick={() => chooseTab("add")}>Have a compatible API? Add it <Icon name="arrow-right" /></button></aside>
      </>}
      {tab === "connect" && <AgentConnect key={environment} />}
      {tab === "activity" && <Suspense fallback={<p className="catalog-loading" role="status">Loading gateway activity…</p>}><CatalogActivity key={environment} /></Suspense>}
      {tab === "add" && <AddEndpoint key={environment} onListed={() => { setRevision(r => r + 1); setSearch(""); setFilters(emptyCatalogFilters); chooseTab("browse"); tabRefs.current[0]?.focus(); }} />}
    </div>
    {selected && loadedEnvironment === environment && <ResourceDetails resource={selected} key={`${environment}-${selected.id}`} onClose={() => setSelected(null)} />}
  </Section>;
}
