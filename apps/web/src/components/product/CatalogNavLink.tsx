import { useLocation } from "react-router";
import { Icon } from "@/components/icons/Icon";
import { TransitionLink } from "@/components/motion/TransitionLink";
import "@/styles/catalog-nav.css";

export function CatalogNavLink({ className = "" }: { className?: string }) {
  const { pathname } = useLocation();
  const active = pathname === "/catalog" || pathname.startsWith("/catalog/");
  const current = pathname.replace(/\/+$/, "") === "/catalog" ? "page" : "location";

  return <TransitionLink
    href="/catalog"
    className={`btn btn-secondary type-ui catalog-nav-link ${className}`}
    aria-current={active ? current : undefined}
    onClick={event => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      // Same-page and query-only navigation should also dismiss the mobile menu.
      event.currentTarget.closest("dialog")?.close();
    }}
  >
    <Icon name="catalog" />
    <span>CoPay Catalog</span>
  </TransitionLink>;
}
