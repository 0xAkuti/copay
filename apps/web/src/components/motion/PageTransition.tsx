"use client";

// Page transitions use one solid ink panel: it slides
// up to cover the page, the route changes underneath, then it slides away upward. Started
// only by TransitionLink; back/forward, reduced motion and no-JavaScript visits navigate at
// once. Initial content renders immediately, without an intro curtain.
import { useLocation, useNavigate } from "react-router";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  EASE,
  MOTION_OK,
  ScrollTrigger,
  duration,
  gsap,
  registerMotion,
} from "@/lib/motion/gsap";
import { clearPreloader } from "@/lib/motion/preloader";
import {
  holdReveals,
  releaseReveals,
  scrollTopNow,
} from "@/lib/motion/scroll-state";

const FAILSAFE = 3000; // ms: uncover even if the new page has not reported in
const STUCK = 6000; // ms: never ignore clicks for longer than this

/** At rest the panel is out of the layout (display none), so it can never catch clicks. */
function hidePanel(el: HTMLElement) {
  gsap.set(el, {
    display: "none",
    visibility: "hidden",
    pointerEvents: "none",
    yPercent: 100,
  });
}

/** Uncover the committed route by sliding the panel away upward. */
function uncoverPanel(el: HTMLElement, done: () => void) {
  gsap.to(el, {
    yPercent: -100,
    duration: duration("reveal"),
    ease: EASE.inOut,
    onComplete: () => {
      hidePanel(el);
      done();
    },
  });
}

type Navigate = (href: string) => boolean;
const TransitionContext = createContext<Navigate>(() => false);
export const useTransitionNavigate = () => useContext(TransitionContext);

export function PageTransitionProvider({
  names,
  children,
}: {
  names: Record<string, string>;
  children: ReactNode;
}) {
  const go = useNavigate();
  const pathname = useLocation().pathname;
  const panel = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  const arrived = useRef<{ path: string; done: () => void } | null>(null);
  const lastPath = useRef(pathname);
  const [label, setLabel] = useState("");
  const [announce, setAnnounce] = useState("");

  useEffect(clearPreloader, []);

  // After any client navigation: focus the new page's heading (or main) and announce it.
  const settle = useCallback(
    (path: string) => {
      // The main landmark, not the h1: a heading waiting for its reveal is still
      // visibility: hidden, and hidden elements cannot take focus.
      const target = document.querySelector<HTMLElement>("main");
      if (target) {
        if (!target.hasAttribute("tabindex"))
          target.setAttribute("tabindex", "-1");
        target.focus({ preventScroll: true });
      }
      setAnnounce(`${names[path] ?? document.title} page`);
    },
    [names],
  );

  useEffect(() => {
    // Only a real route change counts (React may run this effect twice on mount).
    if (pathname === lastPath.current) return;
    const previousPath = lastPath.current;
    lastPath.current = pathname;
    if (arrived.current?.path === pathname) arrived.current.done();
    // Catalog tabs keep focus on their controls while updating the shareable URL.
    const isCatalog = (path: string) => path === "/catalog" || path.startsWith("/catalog/");
    if (isCatalog(previousPath) && isCatalog(pathname)) return;
    // Every client navigation (with or without the curtain) focuses the page that has
    // just rendered, so a slow route never leaves focus on the old page.
    settle(pathname);
  }, [pathname, settle]);

  const navigate = useCallback<Navigate>(
    (href) => {
      if (!window.matchMedia(MOTION_OK).matches) return false;
      if (busy.current) return true; // ignore clicks while the panel moves
      busy.current = true;
      registerMotion();
      const el = panel.current!;
      // Last resort: whatever happened, uncover and accept clicks again.
      const stuck = window.setTimeout(() => {
        gsap.killTweensOf(el);
        hidePanel(el);
        releaseReveals();
        busy.current = false;
      }, STUCK);
      const path = new URL(href, location.href).pathname;
      setLabel(names[path] ?? "");
      document
        .querySelectorAll<HTMLDialogElement>("dialog[open]")
        .forEach((d) => d.close());
      holdReveals();

      const arrive = new Promise<void>((resolve) => {
        arrived.current = { path, done: resolve };
      });

      // Cover: the exit half uses the shorter "open" token so both halves stay near 1s.
      gsap.set(el, {
        y: 0,
        yPercent: 100,
        display: "flex",
        visibility: "visible",
        pointerEvents: "auto",
      });
      gsap.fromTo(
        el,
        { yPercent: 100 },
        {
          yPercent: 0,
          duration: duration("open"),
          ease: EASE.inOut,
          onComplete: () => {
            go(href);
            const timeout = new Promise<void>((r) =>
              window.setTimeout(r, FAILSAFE),
            );
            Promise.race([arrive, timeout]).then(() => {
              arrived.current = null;
              scrollTopNow();
              ScrollTrigger.refresh();
              releaseReveals(); // reveals start as the panel begins to open
              uncoverPanel(el, () => {
                window.clearTimeout(stuck);
                busy.current = false;
                ScrollTrigger.refresh();
              });
            });
          },
        },
      );
      return true;
    },
    [names, go],
  );

  return (
    <TransitionContext.Provider value={navigate}>
      <div ref={panel} className="page-curtain" aria-hidden="true">
        <span className="page-curtain-label type-display-l">{label}</span>
      </div>
      {children}
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>
    </TransitionContext.Provider>
  );
}
