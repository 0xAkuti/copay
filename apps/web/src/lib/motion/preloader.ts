/** Clear a legacy intro flag without delaying content, locking scroll, or changing position. */
export function clearPreloader() {
  const root = document.documentElement;
  root.removeAttribute("data-preloader");
  root.style.removeProperty("--preloader-failsafe");
}
