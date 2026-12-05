"use client";

// Page transition and preloader. One solid ink panel: it slides
// up to cover the page, the route changes underneath, then it slides away upward. Started
// only by TransitionLink; back/forward, reduced motion and no-JavaScript visits navigate at
// once. On the first visit of a session at "/" the same panel starts out covering the page
// as the preloader (src/lib/motion/preloader.ts) and leaves with the same uncover.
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
import { MARK } from "@/components/brand/Logo";
import {
  PRELOADER_FAILSAFE_MS,
  PRELOADER_MIN_MS,
} from "@/lib/motion/preloader";
import {
  getLenis,
  holdReveals,
  releaseReveals,
  scrollTopNow,
} from "@/lib/motion/scroll-state";

const FAILSAFE = 3000; // ms: uncover even if the new page has not reported in
const STUCK = 6000; // ms: never ignore clicks for longer than this

// The logo’s three request paths, revealed one subpath at a time.
const MARK_PATHS = MARK.split("Z")
  .filter(Boolean)
  .map((d) => `${d}Z`);

/** At rest the panel is out of the layout (display none), so it can never catch clicks. */
function hidePanel(el: HTMLElement) {
  gsap.set(el, {
    display: "none",
    visibility: "hidden",
    pointerEvents: "none",
    yPercent: 100,
  });
}

/** The one uncover, shared by page transitions and the preloader: slide away upward. */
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

const wait = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));
const frames = () =>
  new Promise<void>((r) =>
    requestAnimationFrame(() => requestAnimationFrame(() => r())),
  );

type Navigate = (href: string) => boolean;
const TransitionContext = createContext<Navigate>(() => false);
export const useTransitionNavigate = () => useContext(TransitionContext);

export function PageTransitionProvider({
  names,
  brand,
  preloaderLabel,
  children,
}: {
  names: Record<string, string>;
  brand: string;
  preloaderLabel: string;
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
  const statusEl = useRef<HTMLParagraphElement>(null);
  const endPreloader = useRef<(() => void) | null>(null);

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
    lastPath.current = pathname;
    endPreloader.current?.(); // a navigation during the preloader ends it at once
    if (arrived.current?.path === pathname) arrived.current.done();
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
            Promise.race([
              arrive.then(() => document.fonts.ready),
              timeout,
            ]).then(() => {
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

  // Preloader: runs once, only if the head script switched it on for this visit.
  useEffect(() => {
    const root = document.documentElement;
    if (root.getAttribute("data-preloader") !== "on") return;
    const el = panel.current!;
    const pre = el.querySelector<HTMLElement>(".preloader")!;
    const mark = pre.querySelector<SVGElement>(".preloader-mark")!;
    const word = pre.querySelector<HTMLElement>(".preloader-word")!;
    const count = pre.querySelector<HTMLElement>(".preloader-count")!;
    const fill = pre.querySelector<HTMLElement>(".preloader-fill")!;
    // Everything under the panel, footer included, so Tab cannot reach a hidden link.
    const behind = [
      document.querySelector("header"),
      document.querySelector("main"),
      document.querySelector("footer"),
    ];
    const counter = { v: 0 };
    let over = false;
    // The live region is written directly, like the counter, so no state update runs in the effect.
    const say = (text: string) => {
      if (statusEl.current) statusEl.current.textContent = text;
    };

    // Hand the page back: unlock scroll, start Lenis, refresh every trigger.
    const finish = () => {
      if (over) return;
      over = true;
      endPreloader.current = null;
      root.removeAttribute("data-preloader");
      behind.forEach((n) => n?.removeAttribute("inert"));
      busy.current = false;
      getLenis()?.start();
      scrollTopNow();
      ScrollTrigger.refresh();
      const images = [...document.images]
        .filter((img) => !img.complete)
        .map((img) => img.decode().catch(() => undefined));
      Promise.all([document.fonts.ready, ...images]).then(() =>
        ScrollTrigger.refresh(),
      );
    };
    // Immediate end (a navigation, or motion turned off): no animation left behind.
    const endNow = () => {
      gsap.killTweensOf([el, mark, word, counter, fill]);
      gsap.killTweensOf(mark.querySelectorAll("path"));
      releaseReveals();
      hidePanel(el);
      say("Loaded");
      finish();
    };
    // Scripts arrived after the CSS failsafe had already uncovered the page: tidy up without
    // covering it again or moving the visitor's scroll.
    if (getComputedStyle(el).visibility === "hidden") {
      releaseReveals();
      hidePanel(el);
      root.removeAttribute("data-preloader");
      return;
    }
    if (!window.matchMedia(MOTION_OK).matches) {
      endNow();
      return;
    }

    registerMotion();
    root.setAttribute("data-preloader", "js"); // JavaScript has taken over: CSS failsafe off
    endPreloader.current = endNow;
    busy.current = true;
    gsap.set(el, { display: "flex", visibility: "visible", y: 0, yPercent: 0 });
    behind.forEach((n) => n?.setAttribute("inert", ""));
    say("Loading");

    // The request paths converge from the centre, then the wordmark appears.
    gsap.set([mark, word], { opacity: 1 });
    gsap.fromTo(
      mark.querySelectorAll("path"),
      { scale: 0, svgOrigin: "12 12" },
      {
        scale: 1,
        svgOrigin: "12 12",
        duration: duration("reveal"),
        ease: EASE.out,
        stagger: duration("stagger"),
      },
    );
    gsap.fromTo(
      word,
      { opacity: 0 },
      {
        opacity: 1,
        duration: duration("base"),
        ease: EASE.out,
        delay: duration("stagger") * MARK_PATHS.length,
      },
    );

    // Both times count from navigation start, when the head script already covered the
    // screen, so a slow script start does not add to the time the preloader is seen.
    const since = performance.now();
    const minLeft = Math.max(0, PRELOADER_MIN_MS - since);
    const failLeft = Math.max(0, PRELOADER_FAILSAFE_MS - since);

    // Counter and line: 0 to 99 over what is left of the minimum time (at least the
    // "base" token, so it never jumps), then 100 once ready.
    const render = () => {
      count.textContent = `${Math.round(counter.v)}%`;
      gsap.set(fill, { scaleX: counter.v / 100 });
    };
    const counted = new Promise<void>((resolve) =>
      gsap.to(counter, {
        v: 99,
        duration: Math.max(minLeft / 1000, duration("base")),
        ease: EASE.out,
        onUpdate: render,
        onComplete: resolve,
      }),
    );

    // Ready: fonts in, the hero art painted, the minimum time elapsed and the count at 99.
    const art = document.querySelector("[data-hero-art] svg");
    const ready = Promise.all([
      document.fonts.ready,
      art ? frames() : Promise.resolve(),
      wait(minLeft),
      counted,
    ]);
    Promise.race([ready, wait(failLeft)]).then(() => {
      if (over) return;
      gsap.to(counter, {
        v: 100,
        duration: duration("press"),
        overwrite: true, // the 0-99 tween may still run when the failsafe fires
        ease: EASE.out,
        onUpdate: render,
        onComplete: () => {
          if (over) return;
          releaseReveals(); // the hero reveal starts as the panel begins to open
          say("Loaded");
          uncoverPanel(el, finish);
        },
      });
    });
    // No cleanup: the provider lives in the root layout. A development re-run of this
    // effect sees data-preloader="js" and leaves the running preloader alone.
  }, []);

  return (
    <TransitionContext.Provider value={navigate}>
      {/* First in the body, so a preloader covers the very first paint. */}
      <div ref={panel} className="page-curtain" aria-hidden="true">
        <span className="page-curtain-label type-display-l">{label}</span>
        {/* Preloader contents: only shown while html[data-preloader] is set. */}
        <div className="preloader">
          <div className="container-page preloader-frame">
            <div className="preloader-brand type-display-l">
              <svg viewBox="0 0 24 24" className="preloader-mark">
                {MARK_PATHS.map((d) => (
                  <path key={d} fill="currentColor" d={d} />
                ))}
              </svg>
              <span className="preloader-word">{brand}</span>
            </div>
            <div className="preloader-foot">
              <span className="type-small">{preloaderLabel}</span>
              <span className="preloader-count type-display-m tabular">0%</span>
            </div>
            <div className="preloader-track">
              <div className="preloader-fill" />
            </div>
          </div>
        </div>
      </div>
      {children}
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>
      <p ref={statusEl} className="sr-only" role="status" aria-live="polite" />
    </TransitionContext.Provider>
  );
}
