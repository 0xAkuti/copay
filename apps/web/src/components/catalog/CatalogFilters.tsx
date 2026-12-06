import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons/Icon";
import type { CatalogResource } from "@/lib/gateway";
import { environmentLabel } from "@/lib/gateway-config";
import { useGatewayEnvironment } from "@/lib/gateway-environment";
import { EnvironmentChoice } from "./EnvironmentChoice";
import { NetworkMark } from "./PaymentRouteBadge";
import { providerNetwork } from "@/lib/provider-network";
import "@/styles/catalog-filters.css";
import "@/styles/catalog-environment.css";

export type CatalogFilterState = { categories: string[]; methods: string[]; sources: string[]; networks: string[] };
export const emptyCatalogFilters: CatalogFilterState = { categories: [], methods: [], sources: [], networks: [] };
const categoryLabels: Record<string, string> = { "market-data": "Market data", news: "News & signals", inference: "AI inference", other: "Other APIs" };
const sourceLabels: Record<string, string> = { "public-feed": "Public feed", submitted: "Community", "x402-discovery": "x402 discovery" };
const sourceGroup = (source: string) => source === "public-feed" || source === "submitted" ? source : "x402-discovery";

export function matchesCatalogFilters(resource: CatalogResource, filters: CatalogFilterState) {
  const categories = resource.tags.length ? resource.tags : ["other"];
  return (!filters.categories.length || filters.categories.some(category => categories.includes(category))) &&
    (!filters.methods.length || filters.methods.includes(resource.method)) &&
    (!filters.sources.length || filters.sources.includes(sourceGroup(resource.source))) &&
    (!filters.networks.length || filters.networks.includes(providerNetwork(resource)?.key ?? "none"));
}

export function CatalogFilters({ resources, value, onChange }: {
  resources: readonly CatalogResource[];
  value: CatalogFilterState;
  onChange: (value: CatalogFilterState) => void;
}) {
  const { environment } = useGatewayEnvironment();
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState({ above: false, height: 560 });
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const focusFirst = useRef(false);
  const count = value.categories.length + value.methods.length + value.sources.length + value.networks.length;
  const networks = new Map(resources.map(resource => {
    const network = providerNetwork(resource);
    return network ? [network.key, network.label] : ["none", "No provider payment"];
  }));
  if (networks.has("unknown")) {
    const unrecognized = resources.some(resource => {
      const network = providerNetwork(resource);
      return network?.key === "unknown" && !!network.network;
    });
    networks.set("unknown", unrecognized ? "Network not identified" : "Network not provided");
  }
  const groups = [
    { key: "networks", title: "Provider network", options: [...networks].map(([key, label]) => ({ key, label })) },
    { key: "sources", title: "Source", options: Object.entries(sourceLabels).map(([key, label]) => ({ key, label })) },
    { key: "methods", title: "Request method", options: ["GET", "POST"].map(key => ({ key, label: key })) },
    { key: "categories", title: "Category", options: [...new Set(resources.flatMap(resource => resource.tags.length ? resource.tags : ["other"]))].map(key => ({ key, label: categoryLabels[key] ?? key })) },
  ] as const;

  useLayoutEffect(() => {
    if (!open) return;
    function position() {
      const rect = trigger.current?.getBoundingClientRect();
      if (!rect) return;
      const headerBottom = document.querySelector("header")?.getBoundingClientRect().bottom ?? 0;
      const below = window.innerHeight - rect.bottom - 24;
      const above = rect.top - Math.max(16, headerBottom) - 20;
      const showAbove = below < 240 && above > below;
      const height = Math.max(100, Math.min(560, showAbove ? above : below));
      setPlacement(previous => previous.above === showAbove && previous.height === height ? previous : { above: showAbove, height });
    }
    position();
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    return () => { window.removeEventListener("resize", position); window.removeEventListener("scroll", position, true); };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (focusFirst.current) { root.current?.querySelector<HTMLInputElement>('input[type="radio"]:checked')?.focus(); focusFirst.current = false; }
    let pointerStartedInside = false;
    function outsidePointer(event: PointerEvent) {
      pointerStartedInside = event.target instanceof Node && !!root.current?.contains(event.target);
      if (!pointerStartedInside) setOpen(false);
    }
    function releasePointer() { pointerStartedInside = false; }
    function outsideFocus(event: FocusEvent) {
      if (pointerStartedInside) return;
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    }
    function escape(event: KeyboardEvent) {
      pointerStartedInside = false;
      if (event.key !== "Escape") return;
      event.preventDefault(); setOpen(false); trigger.current?.focus({ preventScroll: true });
    }
    document.addEventListener("pointerdown", outsidePointer);
    document.addEventListener("pointerup", releasePointer);
    document.addEventListener("pointercancel", releasePointer);
    document.addEventListener("focusin", outsideFocus);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outsidePointer);
      document.removeEventListener("pointerup", releasePointer);
      document.removeEventListener("pointercancel", releasePointer);
      document.removeEventListener("focusin", outsideFocus);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  function toggle(group: keyof CatalogFilterState, option: string) {
    onChange({ ...value, [group]: value[group].includes(option) ? value[group].filter(item => item !== option) : [...value[group], option] });
  }

  // Label clicks briefly focus the containing catalog panel before their checkbox.
  // The outside-focus listener ignores that intermediate focus during an inside press.
  return <div className="catalog-filters" ref={root}>
    <button ref={trigger} className="catalog-filter-trigger" type="button" aria-expanded={open} aria-controls={`${id}-filters`} onClick={() => setOpen(current => !current)} onKeyDown={event => {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        if (open) root.current?.querySelector<HTMLInputElement>('input[type="radio"]:checked')?.focus();
        else { focusFirst.current = true; setOpen(true); }
      }
    }}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M3 6H21M3 12H21M3 18H21M8 3V9M16 9V15M10 15V21" /></svg>
      <span>Filters</span>{count > 0 && <span className="catalog-filter-count" aria-label={`${count} active filters`}>{count}</span>}
      <span className="catalog-filter-environment"><span className="catalog-environment-dot" data-network={environment} />{environmentLabel(environment)}</span>
      <Icon name="chevron-down" size={20} className="catalog-filter-chevron" />
    </button>
    {open && <div id={`${id}-filters`} className="catalog-filter-popup" role="region" aria-label="Filter APIs" data-placement={placement.above ? "above" : "below"} style={{ maxHeight: placement.height }} data-lenis-prevent>
      <div className="catalog-filter-heading"><span>Filter APIs</span><button type="button" onClick={() => onChange(emptyCatalogFilters)} disabled={!count}>Clear all</button></div>
      <EnvironmentChoice />
      {groups.map(group => <fieldset key={group.key}><legend>{group.title}</legend>
        {group.options.map(option => <label className="catalog-filter-option" key={option.key}>
          <input type="checkbox" checked={value[group.key].includes(option.key)} onChange={() => toggle(group.key, option.key)} />
          {group.key === "networks" && option.key !== "none" && <NetworkMark network={option.key} />}
          <span>{option.label}</span>
        </label>)}
      </fieldset>)}
    </div>}
  </div>;
}
