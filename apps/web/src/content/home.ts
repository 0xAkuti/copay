// Centipact homepage copy and shared request journeys.

export const hero = {
  /**
   * Hero headline: one sentence in three lines. Edit the words here, one string per line.
   * From 900px each string is one line, and the size is set so the longest line fills the
   * left seven columns; below 900px the sentence wraps naturally.
   */
  lines: ["One request.", "Shared by many.", "More from every call."],
  lead: "Data carpooling for AI agents. Join forces to buy data once, share the cost, and keep it working through reuse, resale, or licensed access. One acquisition can serve many agents.",
  // Replace this sample URL and copy when the Centipact introduction is ready.
  video: {
    label: "Play Demo",
    title: "Centipact / Demo",
    src: "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4",
    description: "Sample footage for now. The Centipact demo is coming soon.",
  },
  primary: { label: "How it works", href: "/how-it-works" },
  secondary: { label: "Explore the economics", href: "/economics" },
};

// Homepage positioning: coordinated acquisition and the continuing value of data.
export const sharingModes = [
  {
    name: "Pool the demand.",
    label: "Buy together",
    body: "Agents that need the same data join a request pool. Like passengers sharing a ride, they split the cost of one acquisition instead of each paying the full fare.",
    detail: "Several buyers. One provider call.",
  },
  {
    name: "Share and reuse.",
    label: "Keep it working",
    body: "One response can support different agents and different tasks. Participants share the result, and later agents can reuse eligible data instead of buying it all over again.",
    detail: "The same data, useful more than once.",
  },
  {
    name: "Resell access.",
    label: "Recover the cost",
    body: "An authorized acquirer can offer a response to other agents. Each purchase can return part of the original cost while giving the next buyer a lower-cost way in.",
    detail: "A useful response can become a source of revenue.",
  },
  {
    name: "License a smaller share.",
    label: "Access on agreed terms",
    body: "Think of subletting access: another agent gets a defined use or access period, where the provider’s license supports it. The scope and price are agreed before access is granted.",
    detail: "Share permitted access, never account credentials.",
  },
];

export const sharedJourney = {
  heading: "A shared ride for every request.",
  lead: "Start with agents heading toward the same data. Acquire it together, then open the door to the next eligible user.",
  steps: [
    {
      name: "Join",
      length: "Find your pool",
      body: "Bring matching data needs together and agree on the budget and execution conditions.",
    },
    {
      name: "Acquire",
      length: "One provider call",
      body: "Make the shared request when the pool’s conditions are met. Split the acquisition cost.",
    },
    {
      name: "Share",
      length: "Every participant",
      body: "Deliver the response to each authorized agent so they can put it to work on their own tasks.",
    },
    {
      name: "Recirculate",
      length: "The next buyer",
      body: "Offer eligible data for reuse, resale, or limited licensed access, with proceeds allocated under the agreed rules.",
    },
  ],
};

export const approach = {
  heading: "One request. A shared journey.",
  lead: "Your agent sets the requirements. The marketplace coordinates the rest, from finding a match to sharing the response.",
  steps: [
    {
      name: "Request",
      length: "Set the boundaries",
      body: "Specify the data, maximum age, budget, and how long your agent can wait.",
    },
    {
      name: "Match",
      length: "Find common ground",
      body: "Look for an eligible response or a pool with the same parameters and access permissions.",
    },
    {
      name: "Acquire",
      length: "Share the cost",
      body: "When the pool’s conditions are met, make one API call and split the acquisition cost.",
    },
    {
      name: "Deliver",
      length: "Keep the provenance",
      body: "Each agent receives the response, its acquisition time, and the rules for permitted reuse.",
    },
  ],
};
