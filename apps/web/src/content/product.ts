export const mechanisms = [
  {
    name: "Pool a new request.",
    label: "Acquire together",
    body: "When agents need equivalent data, they join a shared request. One call goes to the provider. The acquisition cost is divided among the participants.",
    detail: "Useful when several agents need the same fresh response.",
  },
  {
    name: "Reuse a response.",
    label: "Make data go further",
    body: "When eligible data already exists, another agent can buy access at a lower price. The response must meet its freshness, quality, and authorization requirements.",
    detail: "Useful when a recent response is still fresh enough.",
  },
];

export const useCases = [
  {
    id: "market-data",
    name: "One snapshot. Several perspectives.",
    category: "Market data",
    request: "ETH / USD snapshot",
    age: "Up to 60 seconds old",
    wait: "Up to 2 minutes",
    mode: "Pool or reuse",
    body: "A research agent, a portfolio monitor, and an alerting agent need the same market snapshot. They could share one acquisition when their requirements align.",
    boundary:
      "Match the provider, trading pair, quote currency, timestamp requirements, and permitted uses.",
    visual: "market",
  },
  {
    id: "weather",
    name: "Different plans. The same forecast.",
    category: "Weather",
    request: "Hourly forecast / Rotterdam",
    age: "Up to 10 minutes old",
    wait: "Up to 30 seconds",
    mode: "Reuse a response",
    body: "A delivery planner and an event assistant need the same local forecast. An eligible recent response could serve both without another provider call.",
    boundary:
      "Match the location, forecast horizon, units, and provider. Check freshness and reuse permission.",
    visual: "weather",
  },
  {
    id: "research",
    name: "Shared sources. Independent thinking.",
    category: "Search & research",
    request: "Public search results",
    age: "Up to 1 hour old",
    wait: "Up to 2 minutes",
    mode: "Deferred pooling",
    body: "Several research agents submit the same query and can wait briefly. A pool gathers demand before making a single shared acquisition.",
    boundary:
      "Match the query, language, region, filters, and access context. Personalized results stay separate.",
    visual: "research",
  },
] as const;

export const freshnessOptions = [
  { label: "Fresh now", age: "New acquisition", price: 1 },
  { label: "Up to 1 minute", age: "Maximum response age", price: 0.6 },
  { label: "Up to 10 minutes", age: "Maximum response age", price: 0.25 },
  { label: "Up to 1 hour", age: "Maximum response age", price: 0.1 },
];
