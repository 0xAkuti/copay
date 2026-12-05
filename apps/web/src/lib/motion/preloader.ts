// Preloader timing and the head script that switches it on before the first paint.
// These are behaviour constants, not motion tokens; the
// animations themselves use the motion tokens.
import { preloader } from "@/content/site";

/** The preloader stays at least this long, so the mark and counter can be read. */
export const PRELOADER_MIN_MS = 1200;
/** If fonts or the hero art never report ready, the preloader completes anyway. */
export const PRELOADER_FAILSAFE_MS = 4000;
/** CSS-only failsafe: if JavaScript never takes over, CSS uncovers the page. */
export const PRELOADER_CSS_FAILSAFE_MS = 6000;

export const PRELOADER_KEY = "nf-preloader-seen";

/**
 * Inline head script: sets data-preloader="on" on <html> when the preloader should show
 * (enabled, entry at "/", motion allowed, not yet seen this session). Every page load marks
 * the session, so a visit that starts on a deep link never shows it later. Without
 * JavaScript nothing is set, so the page is simply visible.
 * It first removes comment and whitespace nodes from <head>: hosts that inject them
 * (Netlify adds a comment with newlines) make React's hydration fail on every page.
 */
export const preloaderScript = `(function(){try{
var h=document.head;for(var n=h.firstChild;n;){var x=n.nextSibling;if(n.nodeType===8||(n.nodeType===3&&!n.data.trim()))h.removeChild(n);n=x}
if(!${preloader.enabled})return;
var k=${JSON.stringify(PRELOADER_KEY)},seen=false;
try{seen=sessionStorage.getItem(k)==="1"}catch(e){}
try{sessionStorage.setItem(k,"1")}catch(e){}
if(location.pathname!=="/")return;
if(!matchMedia("(prefers-reduced-motion: no-preference)").matches)return;
if(${preloader.oncePerSession}&&seen)return;
var d=document.documentElement;
d.style.setProperty("--preloader-failsafe","${PRELOADER_CSS_FAILSAFE_MS}ms");
d.setAttribute("data-preloader","on");
}catch(e){}})()`;

/** True while the head script has switched the preloader on (before or after JS took over). */
export const preloaderActive = () =>
  typeof document !== "undefined" &&
  document.documentElement.hasAttribute("data-preloader");
