"use client";

// Hero illustration: the generated halftone server aisle (scripts/build-hero-halftone.mjs),
// inlined so its dots take the ink colour. One entrance: a circle grows from the vanishing
// point until it covers the frame. No loop, no hover, no scroll effect.
import { useLayoutEffect, useRef, type ReactNode } from "react";
import {
  EASE,
  MOTION_OK,
  duration,
  gsap,
  registerMotion,
} from "@/lib/motion/gsap";
import { revealReady } from "@/lib/motion/scroll-state";

// Must match WIDTH, HEIGHT and VP in scripts/build-hero-halftone.mjs.
const ART = { width: 1728, height: 560, vpX: 864, vpY: 300 };

export function HeroArt({
  d,
  className = "",
  children,
}: {
  d: string;
  className?: string;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const frame = ref.current!;
    const art = frame.querySelector<HTMLElement>(".hero-art")!;
    let alive = true; // a cleaned-up effect (React re-runs effects in development) does nothing
    document.fonts.ready.then(revealReady).then(() => {
      if (!alive) return;
      registerMotion();
      frame.dataset.ready = "";
      if (!window.matchMedia(MOTION_OK).matches) return;
      // Where the vanishing point lands in this box with "xMidYMid slice".
      const w = art.clientWidth;
      const h = art.clientHeight;
      const s = Math.max(w / ART.width, h / ART.height);
      const x = w / 2 + (ART.vpX - ART.width / 2) * s;
      const y = h / 2 + (ART.vpY - ART.height / 2) * s;
      const r = Math.hypot(Math.max(x, w - x), Math.max(y, h - y));
      gsap.fromTo(
        art,
        { clipPath: `circle(0px at ${x}px ${y}px)` },
        {
          clipPath: `circle(${r}px at ${x}px ${y}px)`,
          duration: duration("reveal"),
          ease: EASE.out,
          clearProps: "clipPath",
        },
      );
    });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div ref={ref} data-hero-art className={`hero-frame ${className}`}>
      <div className="hero-art">
        <svg
          viewBox={`0 0 ${ART.width} ${ART.height}`}
          preserveAspectRatio="xMidYMid slice"
          aria-hidden="true"
          focusable="false"
        >
          <path fill="currentColor" d={d} />
        </svg>
      </div>
      {children}
    </div>
  );
}
