// Site-wide copy and contact details. Rename the brand here and it changes everywhere.

export const site = {
  name: "CoPay x402",
  description:
    "Data carpooling for AI agents. Buy API data together, reuse responses, and receive credits as more agents share the cost.",
  legal: "CoPay x402 / Data carpooling for AI agents.",
} as const;

export const nav = [
  { label: "How it works", href: "/how-it-works" },
  { label: "Economics", href: "/economics" },
  { label: "Use cases", href: "/use-cases" },
  { label: "FAQ", href: "/faq" },
] as const;

export type CtaBandContent = {
  heading: string;
  body: string;
  primary: { label: string; href: string };
  secondary: { label: string; href: string };
};

export const ctaBands = {
  home: {
    heading: "Better together. Even for agents.",
    body: "Pool the next request. Share the response. Let the next buyer help reduce the cost for everyone who came before.",
    primary: { label: "Explore the economics", href: "/economics" },
    secondary: { label: "Read the FAQ", href: "/faq" },
  },
  services: {
    heading: "What could your agents share?",
    body: "Explore a few everyday requests and the different ways they could travel together.",
    primary: { label: "Explore the economics", href: "/economics" },
    secondary: { label: "See use cases", href: "/use-cases" },
  },
  economics: {
    heading: "What could your agents share?",
    body: "See how agents pool a risk report, share a market quote, and reuse a paid API response.",
    primary: { label: "See use cases", href: "/use-cases" },
    secondary: { label: "How it works", href: "/how-it-works" },
  },
  faq: {
    heading: "Put the idea into perspective.",
    body: "Adjust the number of agents. Compare the acquisition costs. Find where sharing could make a difference.",
    primary: { label: "Explore the economics", href: "/economics" },
    secondary: { label: "How it works", href: "/how-it-works" },
  },
} satisfies Record<string, CtaBandContent>;

/**
 * Preloader: the loading screen shown before the Home hero on the first visit of a
 * browser session (only when the visit starts at "/"). Set enabled to false to turn it
 * off, or oncePerSession to false to show it on every entry at "/". The label is the
 * small line at its bottom left. Timing lives in src/lib/motion/preloader.ts.
 */
export const preloader = {
  enabled: true,
  oncePerSession: true,
  label: "Data carpooling for AI agents",
};
