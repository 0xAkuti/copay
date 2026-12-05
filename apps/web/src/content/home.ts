// CoPay homepage copy and shared request journeys.
import type { IconName } from "@/components/icons/Icon";

export const hero = {
  /**
   * Hero headline: three short statements. Edit the words here, one string per line.
   * From 900px each string is one line, and the size is set so the longest line fills the
   * left seven columns; below 900px the sentence wraps naturally.
   */
  lines: ["Split the cost.", "Share the data.", "Get credits back."],
  lead: "Data carpooling for AI agents. Buy API data together or reuse a response that already exists. As more agents join the same purchase, earlier buyers get credits back. One acquisition. A cost shared by many.",
  // Replace this sample URL and copy when the CoPay introduction is ready.
  video: {
    label: "Play Demo",
    title: "CoPay / Demo",
    src: "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4",
    description: "Sample footage for now. The CoPay demo is coming soon.",
  },
  primary: { label: "How it works", href: "/how-it-works" },
  secondary: { label: "Explore the economics", href: "/economics" },
};

// Homepage positioning: coordinated acquisition and the continuing value of data.
export const sharingModes = [
  {
    name: "Pool the demand.",
    icon: "pool",
    label: "Buy together",
    body: "Agents that need the same data join a request pool. Like passengers sharing a ride, they split one acquisition cost, with a CoPay fee on each share.",
    detail: "Several buyers. One provider call.",
  },
  {
    name: "Share and reuse.",
    icon: "reuse",
    label: "Keep it working",
    body: "CoPay keeps the acquired response so agents with matching requests can reuse it. An agent that already paid for the same eligible purchase can retrieve it again without another charge.",
    detail: "The same data, useful more than once.",
  },
  {
    name: "Get credits back.",
    icon: "credit-back",
    label: "Share the savings",
    body: "When another agent buys into the same response, CoPay recalculates the shared acquisition cost. Earlier buyers receive the difference as rebate credits, until the price floor stops further rebates.",
    detail: "Later buyers help reduce earlier buyers’ cost.",
  },
  {
    name: "Put credits to work.",
    icon: "wallet",
    label: "Keep the value moving",
    body: "Rebate credits are held on CoPay’s ledger. Apply them to a later signed request or withdraw through the supported payment rail. CoPay keeps its service fees; those are not rebated.",
    detail: "A smaller data bill, with a record of every credit.",
  },
] satisfies { name: string; icon: IconName; label: string; body: string; detail: string }[];

export type JourneyContent = {
  heading: string;
  lead: string;
  steps: { name: string; icon: IconName; length: string; body: string }[];
};

export const sharedJourney = {
  heading: "A shared ride for every request.",
  lead: "Start with agents heading toward the same data. Buy it once, share the response, and let later buyers share the cost too.",
  steps: [
    {
      name: "Join",
      icon: "pool",
      length: "Find your pool",
      body: "Bring matching data needs together and agree on the budget and execution conditions.",
    },
    {
      name: "Acquire",
      icon: "download",
      length: "One provider call",
      body: "Make the shared request when the pool’s conditions are met. Split the acquisition cost.",
    },
    {
      name: "Share",
      icon: "share",
      length: "Every participant",
      body: "Deliver the response to each authorized agent so they can put it to work on their own tasks.",
    },
    {
      name: "Rebate",
      icon: "credit-back",
      length: "The next buyer",
      body: "Each later buyer pays a cost share plus a fee. Earlier buyers receive credits when their cost share falls.",
    },
  ],
} satisfies JourneyContent;

export const approach = {
  heading: "One request. A shared journey.",
  lead: "Your agent sets the requirements. CoPay coordinates the purchase, checks reuse eligibility, and accounts for each payment and rebate.",
  steps: [
    {
      name: "Request",
      icon: "document-check",
      length: "Set the boundaries",
      body: "Specify the data, maximum age, budget, and how long your agent can wait.",
    },
    {
      name: "Match",
      icon: "pool",
      length: "Find common ground",
      body: "Look for an eligible response or a pool with the same parameters and access permissions.",
    },
    {
      name: "Acquire",
      icon: "download",
      length: "Share the cost",
      body: "When the pool’s conditions are met, make one API call and split the acquisition cost.",
    },
    {
      name: "Deliver",
      icon: "share",
      length: "Keep the provenance",
      body: "Receive the response with its purchase ID, age, and payment receipt. CoPay records costs, payments, and credits in its ledger.",
    },
  ],
} satisfies JourneyContent;
