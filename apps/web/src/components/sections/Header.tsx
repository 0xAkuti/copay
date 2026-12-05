"use client";

import { TransitionLink as Link } from "@/components/motion/TransitionLink";
import { useLocation } from "react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Logo } from "@/components/brand/Logo";
import { Icon } from "@/components/icons/Icon";
import { Container } from "@/components/ui/Container";
import { nav, site } from "@/content/site";

function isCurrent(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Shared actions are passed separately for desktop and mobile navigation. */
export function Header({
  bookCall,
  bookCallMenu,
}: {
  bookCall: ReactNode;
  bookCallMenu: ReactNode;
}) {
  const pathname = useLocation().pathname;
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
  }, [pathname]);

  return (
    <header className="site-header sticky top-0 z-40" data-scrolled={scrolled}>
      <Container className="flex h-(--header-height) items-center justify-between gap-6">
        <Link
          href="/"
          className="type-heading"
          aria-label={`${site.name}, home`}
        >
          <Logo name={site.name} />
        </Link>

        <nav aria-label="Main" className="hidden items-center gap-10 lg:flex">
          <ul className="type-ui flex items-center gap-8">
            {nav.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className="link-draw"
                  aria-current={
                    isCurrent(pathname, item.href) ? "page" : undefined
                  }
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
          {bookCall}
        </nav>

        <button
          type="button"
          className="type-ui -mr-3 flex min-h-12 items-center gap-2 px-3 lg:hidden"
          aria-haspopup="dialog"
          onClick={() => dialog.current?.showModal()}
        >
          Menu
          <Icon name="menu" />
        </button>
      </Container>

      {/* Native modal dialog: focus trap, Escape to close and inert background for free. */}
      <dialog
        ref={dialog}
        aria-label="Menu"
        data-lenis-prevent
        className="m-0 h-dvh max-h-none w-full max-w-none bg-paper p-0 text-ink backdrop:bg-ink lg:hidden"
      >
        <Container className="flex h-full flex-col">
          <div className="flex h-20 items-center justify-between">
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
          <nav aria-label="Main" className="border-t border-line">
            <ul>
              {nav.map((item) => (
                <li key={item.href} className="border-b border-line">
                  <Link
                    href={item.href}
                    onClick={() => dialog.current?.close()}
                    aria-current={
                      isCurrent(pathname, item.href) ? "page" : undefined
                    }
                    className="type-display-m flex min-h-20 items-center aria-[current=page]:underline aria-[current=page]:decoration-1 aria-[current=page]:underline-offset-[0.18em]"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <div className="mt-auto pb-8">{bookCallMenu}</div>
        </Container>
      </dialog>
    </header>
  );
}
