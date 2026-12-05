"use client";

// Native scrolling. ScrollTrigger still refreshes after a route change, once fonts and
// images have settled, so pinned sections measure the real page.
import { useLocation } from "react-router";
import { useEffect, useRef } from "react";
import { ScrollTrigger, registerMotion } from "@/lib/motion/gsap";
import { scrollTopNow } from "@/lib/motion/scroll-state";

export function SmoothScroll() {
  const pathname = useLocation().pathname;

  // Back/forward keeps the browser's restored position; every other route change starts
  // at the very top.
  const popped = useRef(false);
  const first = useRef(true);
  useEffect(() => {
    const onPop = () => (popped.current = true);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    registerMotion();
    let alive = true;
    if (!first.current && !popped.current && !location.hash) scrollTopNow();
    first.current = false;
    popped.current = false;
    const images = [...document.images]
      .filter((img) => !img.complete)
      .map((img) => img.decode().catch(() => undefined));
    Promise.all([document.fonts.ready, ...images]).then(() => {
      if (!alive) return;
      ScrollTrigger.refresh();
    });
    return () => {
      alive = false;
    };
  }, [pathname]);

  return null;
}
