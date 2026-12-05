"use client";

import { useLocation } from "react-router";
import {
  EASE,
  MOTION_OK,
  MOTION_REDUCED,
  ScrollTrigger,
  SplitText,
  duration,
  gsap,
  registerMotion,
  useGSAP,
} from "@/lib/motion/gsap";
import { revealReady } from "@/lib/motion/scroll-state";

const START = "top 85%";

/**
 * Scroll reveals for the whole site. Mark an element and it is handled here:
 *   data-reveal="heading"  lines slide up out of a mask, 70ms apart
 *   data-reveal="rule"     hairline draws from the left
 * Only headings and hairlines reveal. Body copy, buttons and fields never do.
 */
export function RevealController() {
  const pathname = useLocation().pathname;

  useGSAP(
    () => {
      registerMotion();
      const mm = gsap.matchMedia();

      mm.add(MOTION_OK, (context) => {
        const reveal = duration("reveal");
        let alive = true;

        // Split only after the web fonts are in, so line breaks are final before anything moves.
        const splitHeadings = () =>
          gsap.utils
            .toArray<HTMLElement>('[data-reveal="heading"]')
            .forEach((el) => {
              let entered = false;
              SplitText.create(el, {
                type: "lines",
                mask: "lines",
                linesClass: "reveal-line",
                // Re-splits when the width changes, so lines always match the layout.
                autoSplit: true,
                onSplit(self) {
                  el.setAttribute("data-reveal-ready", "");
                  // A re-split after the heading has revealed keeps the new lines in place.
                  if (entered) return;
                  return gsap.from(self.lines, {
                    // Start below the mask's extra space for ascenders and descenders.
                    yPercent: 125,
                    duration: reveal,
                    ease: EASE.out,
                    stagger: duration("stagger"),
                    scrollTrigger: {
                      trigger: el,
                      start: START,
                      once: true,
                      onEnter: () => {
                        entered = true;
                      },
                    },
                  });
                },
              });
            });

        // Both wait for the page-transition panel to start opening (at once otherwise).
        document.fonts.ready.then(revealReady).then(() => {
          if (alive) context.add(splitHeadings);
        });

        const revealRules = () =>
          gsap.utils
            .toArray<HTMLElement>('[data-reveal="rule"]')
            .forEach((el) => {
              el.setAttribute("data-reveal-ready", "");
              gsap.fromTo(
                el,
                { scaleX: 0 },
                {
                  scaleX: 1,
                  duration: reveal,
                  ease: EASE.out,
                  scrollTrigger: { trigger: el, start: START, once: true },
                },
              );
            });
        revealReady().then(() => {
          if (alive) context.add(revealRules);
        });

        return () => {
          alive = false;
        };
      });

      mm.add(MOTION_REDUCED, () => {
        document
          .querySelectorAll("[data-reveal]")
          .forEach((el) => el.setAttribute("data-reveal-ready", ""));
      });

      // Line breaks and pin lengths change once the web fonts arrive.
      document.fonts?.ready.then(() => ScrollTrigger.refresh());
    },
    { dependencies: [pathname], revertOnUpdate: true },
  );

  return null;
}
