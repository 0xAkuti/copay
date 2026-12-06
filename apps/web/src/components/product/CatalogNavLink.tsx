import { useLocation } from "react-router";
import { Icon } from "@/components/icons/Icon";
import { ExamplesMenu, type ExampleLink } from "./TryExamples";
import "@/styles/catalog-nav.css";

const tabs: readonly ExampleLink[] = [
  { href: "/catalog", label: "Browse APIs", caption: "Find an API and check its price.", icon: "search" },
  { href: "/catalog?view=connect", label: "Use with AI", caption: "Start with a conversation.", icon: "service-custom-software" },
  { href: "/catalog/activity", label: "Activity", caption: "The shared purchases behind the numbers.", icon: "service-data-analytics" },
  { href: "/catalog?view=add", label: "Add your x402", caption: "Bring a compatible endpoint.", icon: "plus" },
];

function currentTab(pathname: string, search: string, href: string) {
  const destination = new URL(href, "https://copay.local");
  if (destination.pathname === "/catalog/activity") return pathname === "/catalog/activity";
  if (pathname !== "/catalog") return false;
  const view = new URLSearchParams(search).get("view");
  const active = view === "connect" || view === "add" ? view : "browse";
  const item = destination.searchParams.get("view") ?? "browse";
  return active === item;
}

export function CatalogNavLink({ className = "", layout = "desktop" }: { className?: string; layout?: "desktop" | "mobile" }) {
  const { pathname, search } = useLocation();
  const active = pathname === "/catalog" || pathname.startsWith("/catalog/");
  const current = pathname.replace(/\/+$/, "") === "/catalog" ? "page" : "location";

  return <ExamplesMenu
    label="CoPay Catalog"
    menuLabel="CoPay Catalog"
    examples={tabs}
    layout={layout}
    triggerClassName={`btn btn-secondary type-ui catalog-nav-link ${className}`}
    ariaCurrent={active ? current : undefined}
    leading={<Icon name="catalog" />}
    isCurrent={href => currentTab(pathname, search, href)}
  />;
}
