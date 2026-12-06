import { useLocation } from "react-router";
import { Icon } from "@/components/icons/Icon";
import { ExamplesMenu, type ExampleLink } from "./TryExamples";
import { useGatewayEnvironment } from "@/lib/gateway-environment";
import { environmentPath } from "@/lib/gateway-config";
import "@/styles/catalog-nav.css";

const tabs: readonly ExampleLink[] = [
  { href: "/catalog", label: "Browse APIs", caption: "Find an API and check its price.", icon: "search" },
  { href: "/catalog/connect", label: "Use with AI", caption: "Start with a conversation.", icon: "service-custom-software" },
  { href: "/catalog/activity", label: "Activity", caption: "The shared purchases behind the numbers.", icon: "service-data-analytics" },
  { href: "/catalog/add", label: "Add your x402", caption: "Bring a compatible endpoint.", icon: "plus" },
];

export function CatalogNavLink({ className = "", layout = "desktop" }: { className?: string; layout?: "desktop" | "mobile" }) {
  const { pathname } = useLocation();
  const { environment } = useGatewayEnvironment();
  const active = pathname === "/catalog" || pathname.startsWith("/catalog/");
  const current = pathname.replace(/\/+$/, "") === "/catalog" ? "page" : "location";

  return <ExamplesMenu
    label="CoPay Catalog"
    menuLabel="CoPay Catalog"
    examples={tabs.map(tab => ({ ...tab, href: environmentPath(tab.href, environment) }))}
    layout={layout}
    triggerClassName={`btn btn-secondary type-ui catalog-nav-link ${className}`}
    ariaCurrent={active ? current : undefined}
    leading={<Icon name="catalog" />}
    isCurrent={href => pathname.replace(/\/+$/, "") === href.split("?")[0]}
  />;
}
