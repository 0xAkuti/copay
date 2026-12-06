"use client";

// Hero headline. From 900px the three lines from content are
// forced, one span each, and the size is computed so the longest line fills the headline's
// columns (1 to 7) within 1px; family, weight, tracking and line-height stay display-l.
// Below 900px the sentence wraps naturally at the display-l step.
import { useLayoutEffect, useRef } from "react";
import {
  EASE,
  MOTION_OK,
  ScrollTrigger,
  duration,
  gsap,
  registerMotion,
} from "@/lib/motion/gsap";
import { revealReady } from "@/lib/motion/scroll-state";

const DESKTOP = "(min-width: 56.25rem)";
const REF = 100; // px, reference size for measuring
// Type-scale steps from largest to smallest, to record the largest one that would fit.
const STEPS = ["type-display-xl", "type-display-l", "type-display-m"];
// Space that may be added above the headline when the art is at its maximum height.
const SPACE_STEPS = [4, 8, 12, 16, 24, 32, 48, 64, 96, 128, 192, 256];

/** Largest sum of at most two spacing steps that is not more than `free`. */
function fillWithSteps(free: number) {
  let best = 0;
  for (const a of [0, ...SPACE_STEPS])
    for (const b of [0, ...SPACE_STEPS])
      if (a + b <= free && a + b > best) best = a + b;
  return best;
}

export function HeroHeadline({ id, lines }: { id: string; lines: string[] }) {
  const ref = useRef<HTMLHeadingElement>(null);

  useLayoutEffect(() => {
    registerMotion();
    const h1 = ref.current!;
    const hero = h1.closest("section")!;
    const text = h1.querySelector<HTMLElement>(".hero-lines")!;
    const probe = h1.querySelector<HTMLElement>("[data-baseline]")!;
    const desktop = window.matchMedia(DESKTOP);
    let last = "";
    let revealed = false;

    const fit = () => {
      const key = `${h1.clientWidth}x${window.innerHeight}x${desktop.matches}`;
      if (key === last) return;
      last = key;
      hero.style.setProperty("--hero-extra", "0px");
      if (!desktop.matches) {
        text.style.removeProperty("font-size");
        hero.style.setProperty("--hero-baseline", "0px");
        h1.dataset.fit = JSON.stringify({ mode: "wrap" });
        ScrollTrigger.refresh();
        return;
      }

      // Measure the lines at the reference size (tracking is in em, so width scales).
      text.style.fontSize = `${REF}px`;
      const spans = [...h1.querySelectorAll<HTMLElement>("[data-line]")];
      const longest = Math.max(
        ...spans.map((s) => s.getBoundingClientRect().width),
      );
      const W = h1.clientWidth;
      const size = (REF * (W - 0.5)) / longest;
      const stepPx = (cls: string) => {
        const p = document.createElement("span");
        p.className = cls;
        h1.appendChild(p);
        const px = parseFloat(getComputedStyle(p).fontSize);
        p.remove();
        return px;
      };
      const step = STEPS.find((c) => (stepPx(c) * longest) / REF <= W) ?? null;
      text.style.fontSize = `${size}px`;

      // The buttons sit on the last line's baseline: the probe at the end of that line is
      // an empty inline-block, so its bottom edge is the baseline. The line's own reveal
      // offset is taken out, so a refit during the reveal measures the resting position.
      const lastLine = spans[spans.length - 1];
      const shift = new DOMMatrix(getComputedStyle(lastLine).transform).m42;
      const baseline =
        h1.getBoundingClientRect().bottom -
        (probe.getBoundingClientRect().bottom - shift);
      hero.style.setProperty("--hero-baseline", `${baseline}px`);

      // When the art has reached its maximum height, the free space sits above the
      // headline; it is filled with at most two spacing steps, and the rest is recorded.
      const art = hero.querySelector<HTMLElement>("[data-hero-art]");
      const rule = hero.querySelector<HTMLElement>('[data-reveal="rule"]');
      const top = h1.parentElement!;
      let extra = 0;
      let leftover = 0;
      if (art && rule) {
        const free =
          top.getBoundingClientRect().top - rule.getBoundingClientRect().bottom;
        extra = fillWithSteps(free);
        leftover = Math.max(0, free - extra);
        hero.style.setProperty("--hero-extra", `${extra}px`);
      }
      h1.dataset.fit = JSON.stringify({
        mode: "fill",
        size: +size.toFixed(1),
        step,
        extra,
        leftover: +leftover.toFixed(1),
      });
      ScrollTrigger.refresh();
    };

    const start = () => {
      fit();
      h1.dataset.ready = "";
      if (!revealed && window.matchMedia(MOTION_OK).matches) {
        // From 900px each forced line rises out of its own mask; below, the wrapped
        // sentence rises as one block (its lines are not separate elements).
        const targets = desktop.matches
          ? h1.querySelectorAll<HTMLElement>("[data-line]")
          : [text];
        gsap.fromTo(
          targets,
          { yPercent: 105 },
          {
            yPercent: 0,
            duration: duration("reveal"),
            ease: EASE.out,
            stagger: duration("stagger"),
            clearProps: "transform",
          },
        );
      }
      revealed = true;
    };

    let ro: ResizeObserver | null = null;
    let alive = true; // a cleaned-up effect (React re-runs effects in development) does nothing
    const onResize = () => fit();
    const onFontsReady = () => {
      if (!alive) return;
      // Font metrics can change without changing the column width used by the fit cache.
      last = "";
      fit();
    };
    // Show fallback-font content immediately; refit when the final fonts arrive.
    document.fonts.ready.then(onFontsReady);
    document.fonts.addEventListener("loadingdone", onFontsReady);
    revealReady().then(() => {
      if (!alive) return;
      start();
      ro = new ResizeObserver(onResize);
      ro.observe(h1);
      window.addEventListener("resize", onResize);
    });
    return () => {
      alive = false;
      ro?.disconnect();
      window.removeEventListener("resize", onResize);
      document.fonts.removeEventListener("loadingdone", onFontsReady);
      gsap.killTweensOf([text, ...h1.querySelectorAll("[data-line]")]);
    };
  }, [lines]);

  const longest = Math.max(...lines.map((l) => l.length));
  return (
    <h1 ref={ref} id={id} className="hero-head col-span-full md:col-span-7">
      {/* The type class sits on the sized element, so tracking (em) scales with it. */}
      <span
        className="hero-lines type-display-l"
        style={{ "--chars": longest } as React.CSSProperties}
      >
        {lines.map((line, i) => (
          <span key={i} className="hero-mask">
            <span data-line className="hero-line">
              {line}
              {i === lines.length - 1 && (
                <span
                  data-baseline
                  aria-hidden="true"
                  className="hero-baseline"
                />
              )}
            </span>{" "}
          </span>
        ))}
      </span>
    </h1>
  );
}
