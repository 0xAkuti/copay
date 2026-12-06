"use client";

import { TransitionLink as Link } from "@/components/motion/TransitionLink";
import { useLocation } from "react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Logo } from "@/components/brand/Logo";
import { Icon } from "@/components/icons/Icon";
import { Container } from "@/components/ui/Container";
import { UseCasesMenu } from "@/components/product/TryExamples";
import { GatewaySwitcher } from "@/components/product/GatewaySwitcher";
import { nav, site } from "@/content/site";
import { useGatewayEnvironment } from "@/lib/gateway-environment";
import { environmentLabel } from "@/lib/gateway-config";

const headerNav = nav.flatMap<{ label: string; href: string | null }>((item) =>
  item.href === "/use-cases" ? [item, { label: "Slides", href: null }] : [item],
);

function isCurrent(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Shared actions are passed separately for desktop and mobile navigation. */
export function Header({
  bookCall,
  bookCallMenu,
  onPresentation,
}: {
  bookCall: ReactNode;
  bookCallMenu: ReactNode;
  onPresentation: () => void;
}) {
  const { pathname, hash } = useLocation();
  const { environment, gateway } = useGatewayEnvironment();
  const dialog = useRef<HTMLDialogElement>(null);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 1);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  // Close the menu after a route change.
  useEffect(() => {
    dialog.current?.close();
  }, [pathname, hash]);

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 90rem)");
    const closeDesktopMenu = () => { if (desktop.matches) dialog.current?.close(); };
    desktop.addEventListener("change", closeDesktopMenu);
    return () => desktop.removeEventListener("change", closeDesktopMenu);
  }, []);

  return (
    <header className="site-header sticky top-0 z-40" data-scrolled={scrolled}>
      <Container className="site-header-row flex h-(--header-height) items-center justify-between">
        <div className="site-header-identity">
          <Link
            href="/welcome"
            className="site-header-brand type-heading shrink-0 whitespace-nowrap"
            aria-label={`${site.name}, home`}
          >
            <Logo name={site.name} />
          </Link>
          <GatewaySwitcher />
        </div>

        <nav aria-label="Main" className="site-header-desktop-nav hidden items-center gap-4 xl:flex">
          <ul className="type-ui flex items-center gap-4 whitespace-nowrap">
            <li><a href={`${gateway}/`} className="link-draw" title={`${environmentLabel(environment)} agent gateway`}>For Agents</a></li>
            {headerNav.map((item) => (
              <li key={item.label}>
                {item.href === "/use-cases" ? <UseCasesMenu /> : item.href ? <Link
                  href={item.href}
                  className="link-draw"
                  aria-current={
                    isCurrent(pathname, item.href) ? "page" : undefined
                  }
                >
                  {item.label}
                </Link> : <button type="button" className="link-draw" aria-haspopup="dialog" aria-controls="copay-presentation" onClick={onPresentation}>Slides</button>}
              </li>
            ))}
          </ul>
          {bookCall}
        </nav>

        <button
          type="button"
          className="site-header-menu-button type-ui -mr-3 flex min-h-12 items-center gap-2 px-3 xl:hidden"
          aria-label="Open menu"
          aria-haspopup="dialog"
          onClick={() => dialog.current?.showModal()}
        >
          <span className="site-header-menu-label">Menu</span>
          <Icon name="menu" />
        </button>
      </Container>

      {/* Native modal dialog: focus trap, Escape to close and inert background for free. */}
      <dialog
        ref={dialog}
        aria-label="Menu"
        data-lenis-prevent
        className="m-0 h-dvh max-h-none w-full max-w-none bg-paper p-0 text-ink backdrop:bg-ink xl:hidden"
      >
        <Container className="flex h-full flex-col overflow-y-auto">
          <div className="flex h-20 shrink-0 items-center justify-between">
            <span className="type-heading">
              <Logo name={site.name} />
            </span>
            <button
              type="button"
              className="type-ui -mr-3 flex min-h-12 items-center gap-2 px-3"
              onClick={() => dialog.current?.close()}
            >
              Close
              <Icon name="close" />
            </button>
          </div>
          <div className="mobile-menu-actions shrink-0">{bookCallMenu}</div>
          <nav aria-label="Main" className="shrink-0 border-t border-line">
            <ul>
              <li className="border-b border-line">
                <a href={`${gateway}/`} className="type-display-m flex min-h-20 items-center" title={`${environmentLabel(environment)} agent gateway`}>For Agents <Icon name="external" className="ml-3" /></a>
              </li>
              {headerNav.map((item) => (
                <li key={item.label} className="border-b border-line">
                  {item.href === "/use-cases" ? <UseCasesMenu layout="mobile" onSelect={() => dialog.current?.close()} /> : item.href ? <Link
                    href={item.href}
                    onClick={() => dialog.current?.close()}
                    aria-current={
                      isCurrent(pathname, item.href) ? "page" : undefined
                    }
                    className="type-display-m flex min-h-20 items-center aria-[current=page]:underline aria-[current=page]:decoration-1 aria-[current=page]:underline-offset-[0.18em]"
                  >
                    {item.label}
                  </Link> : (
                    <button type="button" className="type-display-m flex min-h-20 w-full items-center text-left" aria-haspopup="dialog" aria-controls="copay-presentation" onClick={() => { dialog.current?.close(); onPresentation(); }}>
                      Slides
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </nav>
        </Container>
      </dialog>
    </header>
  );
}
