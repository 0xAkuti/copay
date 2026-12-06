export const presentationSlides = [
  { id: "intro", label: "Data carpooling for AI agents", chapter: "The idea" },
  { id: "problem", label: "The same question, paid for again", chapter: "The problem" },
  { id: "pooling", label: "Buy the next response together", chapter: "Pooling" },
  { id: "routing", label: "How a request finds its route", chapter: "How it works" },
  { id: "economics", label: "A smaller share of one purchase", chapter: "Economics" },
  { id: "rebates", label: "Later buyers, earlier credits", chapter: "Reuse" },
  { id: "rails", label: "Separate payments, shared data", chapter: "Payment rails" },
  { id: "ens", label: "Discover by name. Verify before paying.", chapter: "ENS identity" },
  { id: "integration", label: "Connect an agent to CoPay", chapter: "Integration" },
  { id: "stories", label: "Watch the agents share", chapter: "Agent walkthrough" },
  { id: "closing", label: "Give your agents some company", chapter: "Get started" },
] as const;

export type PresentationSlideId = (typeof presentationSlides)[number]["id"];
