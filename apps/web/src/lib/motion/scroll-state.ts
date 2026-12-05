// Shared motion state: the one Lenis instance (null when smooth scroll is off) and the
// reveal gate. While the page-transition panel covers the screen, reveals wait on the gate
// and start when the panel begins to open; at any other time the gate is already open.
import type Lenis from "lenis";

let lenis: Lenis | null = null;
export const getLenis = () => lenis;
export const setLenis = (l: Lenis | null) => {
  lenis = l;
};

/** Scroll to the top at once, with or without Lenis. */
export function scrollTopNow() {
  if (lenis) lenis.scrollTo(0, { immediate: true, force: true });
  else window.scrollTo(0, 0);
}

let gate: Promise<void> | null = null;
let openGate: (() => void) | null = null;

/** Reveal code awaits this before it starts. */
export const revealReady = (): Promise<void> => gate ?? Promise.resolve();

export function holdReveals() {
  if (!gate) gate = new Promise((resolve) => (openGate = resolve));
}

export function releaseReveals() {
  openGate?.();
  gate = null;
  openGate = null;
}

// The preloader covers the first paint: hold every reveal from the moment this module
// loads (before any component effect runs) until the panel starts to open.
if (
  typeof document !== "undefined" &&
  document.documentElement.getAttribute("data-preloader") === "on"
)
  holdReveals();
