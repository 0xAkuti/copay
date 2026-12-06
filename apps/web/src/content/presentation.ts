export const presentationSlides = [
  { id: "intro", label: "Pooled purchasing, inspired by Groupon", chapter: "The idea" },
  { id: "problem", label: "The same data, full price again", chapter: "The problem" },
  { id: "routing", label: "One request, four outcomes", chapter: "How it works" },
  { id: "economics", label: "Everyone who shares pays less", chapter: "Economics" },
  { id: "rebates", label: "Earlier buyers get the share back", chapter: "Reuse" },
  { id: "rails", label: "Hedera mainnet, Base APIs, a public book", chapter: "Payment rails" },
  { id: "ens", label: "The name decides who gets paid", chapter: "ENS identity" },
  { id: "integration", label: "Connect an agent to CoPay", chapter: "Integration" },
  { id: "stories", label: "Watch the agents share", chapter: "Agent walkthrough" },
  { id: "closing", label: "The same purchase costs less", chapter: "Get started" },
] as const;

export type PresentationSlideId = (typeof presentationSlides)[number]["id"];
