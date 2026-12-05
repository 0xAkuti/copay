"use client";

// GSAP setup, registered once. Durations and easings are read from tokens.css so the
// CSS transitions and the scroll animations always share one source of truth.
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import { Flip } from "gsap/Flip";
import { CustomEase } from "gsap/CustomEase";
import { useGSAP } from "@gsap/react";

export const EASE = {
  out: "nf-out",
  inOut: "nf-in-out",
  settle: "nf-settle",
} as const;

const EASE_TOKENS: [string, string, string][] = [
  [EASE.out, "--easing-out", "0.23, 1, 0.32, 1"],
  [EASE.inOut, "--easing-in-out", "0.77, 0, 0.175, 1"],
  [EASE.settle, "--easing-settle", "0.65, 0, 0.35, 1"],
];

let registered = false;

export function registerMotion() {
  if (registered || typeof window === "undefined") return;
  gsap.registerPlugin(ScrollTrigger, SplitText, Flip, CustomEase, useGSAP);
  const css = getComputedStyle(document.documentElement);
  for (const [name, token, fallback] of EASE_TOKENS) {
    const match = css.getPropertyValue(token).match(/cubic-bezier\(([^)]+)\)/);
    CustomEase.create(name, match ? match[1] : fallback);
  }
  registered = true;
}

/** A duration token from tokens.css, in seconds (GSAP's unit). */
export function duration(
  name: "press" | "fast" | "base" | "open" | "reveal" | "stagger",
) {
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue(`--duration-${name}`)
    .trim();
  // The CSS build may rewrite "720ms" as ".72s", so read both units.
  return raw.endsWith("ms") ? parseFloat(raw) / 1000 : parseFloat(raw);
}

/** A color token from tokens.css, for the one color tween in the signature sequence. */
export function colorToken(name: string) {
  return getComputedStyle(document.documentElement)
    .getPropertyValue(`--color-${name}`)
    .trim();
}

export const MOTION_OK = "(prefers-reduced-motion: no-preference)";
export const MOTION_REDUCED = "(prefers-reduced-motion: reduce)";

export { gsap, ScrollTrigger, SplitText, Flip, useGSAP };
