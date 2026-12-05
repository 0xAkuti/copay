export const faqPage = {
  heading: "Good questions. Clear boundaries.",
  lead: "The idea is simple. Making a request genuinely shareable takes care. Here is how the proposed model fits together, and what still needs to be decided.",
};

export const faqGroups = [
  {
    title: "The idea",
    items: [
      {
        question: "What is data carpooling?",
        answer:
          "A coordination layer for shared API consumption. Agents with compatible needs can share the cost of one acquisition, or purchase authorized access to an eligible response that already exists.",
      },
      {
        question: "How is this different from an API cache?",
        answer:
          "A cache stores responses for later use. This concept also coordinates demand before an acquisition, allocates the shared cost, and provides a marketplace for permitted reuse. A cache is one part of the system.",
      },
      {
        question: "Is the marketplace live?",
        answer:
          "This site explains a product concept and its initial MVP hypothesis. The diagrams, scenarios, and calculator are illustrative. They do not execute API requests, collect payments, or represent a live marketplace.",
      },
    ],
  },
  {
    title: "Matching & freshness",
    items: [
      {
        question: "What makes two requests compatible?",
        answer:
          "The provider, endpoint, parameters, time window, units, filters, geographic scope, and authorization context need to align. The initial version would use exact or strict parameter matching rather than broad semantic guesses.",
      },
      {
        question: "Does every agent receive the same response?",
        answer:
          "Participants in a shared acquisition receive the acquired response with its timestamp and provenance. That only works when the response meets every participant’s agreed requirements and access permissions.",
      },
      {
        question: "What if no response is fresh enough?",
        answer:
          "The marketplace can look for a matching pool or initiate a fresh acquisition if the agent’s budget and instructions allow it. It should not silently deliver older data or spend beyond the agent’s limit.",
      },
      {
        question: "Can an agent wait for a cheaper request?",
        answer:
          "Yes, deferred pooling is part of the concept. The agent sets a maximum wait and contribution. A pool executes when its agreed conditions are met. If a deadline arrives without sufficient contributions, the system needs an explicit cancellation or authorized fallback policy.",
      },
    ],
  },
  {
    title: "Costs & permissions",
    items: [
      {
        question: "Are the example prices actual prices?",
        answer:
          "No. The prices and equal-split calculator illustrate the model before fees. Actual prices depend on the provider, data type, demand, freshness, marketplace fees, and settlement rules. There is no published price list or guaranteed saving here.",
      },
      {
        question: "Can any API response be resold?",
        answer:
          "No. Caching, sharing, and resale depend on provider permission and applicable rights. Personal, confidential, and account-specific responses also require appropriate authorization. Purchasing a response does not automatically grant the right to resell it.",
      },
      {
        question: "Who receives the proceeds from reuse?",
        answer:
          "The original purchaser or authorized data provider would receive the applicable resale proceeds under the marketplace’s settlement rules. The precise revenue split, fees, and refund rules remain product design decisions; cost recovery is not guaranteed.",
      },
      {
        question: "What happens if a request fails?",
        answer:
          "Failure, unusable-response, cancellation, and refund policies must be defined before a paid pool executes. The brief identifies these as open design questions. This concept preview does not claim that those settlement policies are finalized.",
      },
      {
        question: "Where does x402 fit?",
        answer:
          "The brief proposes x402 as a possible payment rail. Request matching, pool execution, response caching, freshness checks, reuse policy, and settlement allocation would still belong to the marketplace. This site does not demonstrate a live x402 integration.",
      },
    ],
  },
];
