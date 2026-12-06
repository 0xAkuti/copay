import { DEFAULT_POLICY, money, quoteGroup, quoteJoin } from "@/lib/pricing";

export type DemoAgentState = {
  status: string;
  amount: string;
  active: boolean;
  hasData: boolean;
};
export type DemoFrame = {
  label: string;
  title: string;
  description: string;
  summary: string;
  time: string;
  phase: "request" | "match" | "wait" | "acquire" | "deliver" | "reuse" | "owned";
  hub: string;
  provider: string;
  agents: DemoAgentState[];
  calls: number;
  served: number;
  metric: string;
  value: string;
  log: string[];
};
export type DemoScenario = {
  id: string;
  label: string;
  caption: string;
  resource: string;
  request: string;
  parameters: string;
  actors: { name: string; role: string; glyph: number }[];
  frames: DemoFrame[];
};
const state = (status: string, amount = "", active = false, hasData = false): DemoAgentState =>
  ({ status, amount, active, hasData });
const idle = state("Standing by");
const riskGroup = quoteGroup(DEFAULT_POLICY, 50_000n, 2);
const riskThird = quoteJoin(DEFAULT_POLICY, 50_000n, 3);
const riskPrice = money(riskGroup.total);
const riskCredit = money(riskGroup.costPart - riskThird.costPart);
const spotFirst = quoteJoin(DEFAULT_POLICY, 10_000n, 1);
const spotNext = quoteJoin(DEFAULT_POLICY, 10_000n, 2);
const spotCredit = money(spotFirst.costPart - spotNext.costPart);

// Composite simulations: SDK pool fixture + core HIT/OWNED behavior, never live calls.
export const demoScenarios: DemoScenario[] = [
  {
    id: "risk-pool", label: "Pool a risk report", caption: "Buy together. Then share again.",
    resource: "btc-risk", request: "GET /v1/r/btc-risk", parameters: "asset=DOGE",
    actors: [
      { name: "Chad", role: "Research agent", glyph: 0 },
      { name: "Dave", role: "Dashboard agent", glyph: 1 },
      { name: "Alice", role: "Portfolio agent", glyph: 2 },
    ],
    frames: [
      {
        label: "Request", title: "One question. A smaller budget.", summary: "Chad needs a risk report but cannot cover the solo price. He pledges $0.03 and waits for another agent.", time: "t + 00s", phase: "request",
        description: "Chad needs a DOGE risk report. His $0.03 cap cannot cover the $0.0575 solo price, so he offers to wait up to 30 seconds for company.",
        hub: "Looking for a match", provider: "Report costs $0.05",
        agents: [state("Pledge", "$0.03 cap", true), idle, idle], calls: 0, served: 0,
        metric: "Chad’s budget", value: "$0.03", log: ["Chad → btc-risk / asset=DOGE", "maxPrice=$0.03 / maxWait=30s / maxAge=60s", "Pledge recorded / no payment yet"],
      },
      {
        label: "Match", title: "Same question. Same ride.", summary: "Dave wants the same report. Their combined purchase brings the price within both agents’ budgets.", time: "t + 01s", phase: "match",
        description: `Dave asks for the exact same report on the same payment rail. Together, their quote is ${riskPrice} each—within both budgets.`,
        hub: "2 matching pledges", provider: "Waiting for CoPay",
        agents: [state("Matched", "$0.03 cap", true), state("Pledge", "$0.03 cap", true), idle], calls: 0, served: 0,
        metric: "Quoted per agent", value: riskPrice, log: ["Dave → btc-risk / asset=DOGE", "Request key + rail match", `2-agent quote → ${riskPrice} each`],
      },
      {
        label: "Wait", title: "A little patience makes room.", summary: "CoPay keeps the pool open until near the deadline. The demo skips ahead to 29 seconds.", time: "t + 29s", phase: "wait",
        description: "The affordable pool stays open until near its earliest deadline. This walkthrough skips ahead to 29 seconds; matching does not trigger an immediate purchase.",
        hub: "Ready to acquire", provider: "Waiting for CoPay",
        agents: [state("Ready", "1 second left", true), state("Ready", "$0.03 cap", true), idle], calls: 0, served: 0,
        metric: "Time remaining", value: "1s", log: ["Simulated clock → t+29s", "Both pledges still affordable", "Pool is ready to fire"],
      },
      {
        label: "Acquire", title: "One trip to the source.", summary: "CoPay makes one upstream acquisition for the group. Both agents will share the same report.", time: "t + 29s", phase: "acquire",
        description: "CoPay acquires the report once. The provider returns one response, ready to serve both agents. No duplicate upstream purchase is needed.",
        hub: "Acquiring once", provider: "{ risk: 0.42 }",
        agents: [state("Awaiting data", riskPrice), state("Awaiting data", riskPrice), idle], calls: 1, served: 0,
        metric: "Upstream cost", value: "$0.05", log: ["CoPay → upstream / 1 acquisition", "200 OK / synthetic risk fixture", "Response ready → settle the pool"],
      },
      {
        label: "Deliver", title: "Two agents get what they came for.", summary: `Chad and Dave each pay ${riskPrice} and receive the report. One acquisition serves them both.`, time: "t + 30s", phase: "deliver",
        description: `The pool settles and both agents receive the report. Each pays $0.025 toward acquisition and $0.00375 in fees: ${riskPrice} total.`,
        hub: "Shared response", provider: "Acquired once",
        agents: [state("JOIN", riskPrice, true, true), state("JOIN", riskPrice, true, true), idle], calls: 1, served: 2,
        metric: "Paid per agent", value: riskPrice, log: [`Chad → JOIN / ${riskPrice}`, `Dave → JOIN / ${riskPrice}`, "1 acquisition → 2 responses delivered"],
      },
      {
        label: "Reuse", title: "The next rider pays it forward.", summary: `Alice reuses the report. Chad and Dave each receive ${riskCredit} in credit, with no new upstream acquisition.`, time: "Later / within age limit", phase: "reuse",
        description: `Alice needs the same eligible report. She pays ${money(riskThird.total)} to reuse it. Chad and Dave each receive ${riskCredit} in rebate credits; their original fees stay unchanged.`,
        hub: "3 owners / 1 response", provider: "No new acquisition",
        agents: [state("Rebate credit", `+${riskCredit}`, false, true), state("Rebate credit", `+${riskCredit}`, false, true), state("HIT", money(riskThird.total), true, true)], calls: 1, served: 3,
        metric: "Credit to each earlier buyer", value: `+${riskCredit}`, log: [`Alice → HIT / ${money(riskThird.total)}`, `Chad + Dave → ${riskCredit} credit each`, "Upstream acquisitions → still 1"],
      },
      {
        label: "Reread", title: "Already yours. Read it again.", summary: "Chad reads his eligible response again for free. Four requests have now shared one acquisition.", time: "Later / still eligible", phase: "owned",
        description: "Chad asks again while the response is still eligible. As an existing owner, he pays nothing more. Four requests served from one acquisition.",
        hub: "One shared acquisition", provider: "No new acquisition",
        agents: [state("OWNED", "$0 additional", true, true), state("Owns response", "Credit retained", false, true), state("Owns response", "Data delivered", false, true)], calls: 1, served: 4,
        metric: "Repeat request", value: "$0", log: ["Chad → OWNED / $0", "3 owners / 4 requests served", "Same eligible response / 1 upstream acquisition"],
      },
    ],
  },
  {
    id: "spot-price", label: "Share a BTC quote", caption: "Buy now. Share the cost later.",
    resource: "spot-price", request: "GET /v1/r/spot-price", parameters: "symbol=BTCUSDT",
    actors: [{ name: "Alice", role: "Trading agent", glyph: 2 }, { name: "Bob", role: "Portfolio agent", glyph: 1 }],
    frames: [
      {
        label: "Request", title: "Alice needs the price now.", summary: "Alice requests BTC/USDT without waiting. CoPay quotes the cost of a new acquisition.", time: "t + 00s", phase: "request",
        description: "A trading agent requests BTC/USDT with no waiting. This configured public-feed demo uses a $0.01 notional acquisition cost.",
        hub: "Buy without waiting", provider: "Notional cost $0.01", agents: [state("Requesting", "No wait", true), idle], calls: 0, served: 0,
        metric: "Quoted price", value: money(spotFirst.total), log: ["Alice → spot-price / symbol=BTCUSDT", "maxWait=0s", `Quote → BUY_NOW / ${money(spotFirst.total)}`],
      },
      {
        label: "Buy", title: "One purchase starts the journey.", summary: `CoPay acquires the quote once. Alice pays ${money(spotFirst.total)}, including the service fee.`, time: "t + 00s", phase: "acquire",
        description: `CoPay acquires the response. Alice pays ${money(spotFirst.total)}, including the service fee.`,
        hub: "Acquiring the quote", provider: "BTC/USDT response", agents: [state("BUY_NOW", money(spotFirst.total), true), idle], calls: 1, served: 0,
        metric: "Alice pays", value: money(spotFirst.total), log: ["CoPay → configured public feed", "200 OK / BTC/USDT quote", "Response acquired once"],
      },
      {
        label: "Deliver", title: "Alice has her answer.", summary: "Alice receives the quote. It remains available for other agents with matching requests and age limits.", time: "t + 01s", phase: "deliver",
        description: "The response reaches Alice. It can also serve another matching request while it meets that buyer’s age limit and the provider’s reuse window.",
        hub: "Response available", provider: "Acquired once", agents: [state("Owns response", "Data delivered", true, true), idle], calls: 1, served: 1,
        metric: "Alice paid", value: money(spotFirst.total), log: ["Alice → response delivered", "Retained within the configured reuse window", "Each new buyer’s age limit still applies"],
      },
      {
        label: "Reuse", title: "Bob joins. Alice gets credit.", summary: `Bob reuses the quote for ${money(spotNext.total)}. Alice receives ${spotCredit} in credit for sharing the acquisition.`, time: "t + 10s", phase: "reuse",
        description: `Bob accepts a response up to 15 seconds old. The same quote qualifies: he pays ${money(spotNext.total)}, and Alice receives ${spotCredit} in rebate credit.`,
        hub: "Shared by two agents", provider: "No new acquisition", agents: [state("Rebate credit", `+${spotCredit}`, false, true), state("HIT", money(spotNext.total), true, true)], calls: 1, served: 2,
        metric: "Credit to Alice", value: `+${spotCredit}`, log: ["Bob → same symbol / maxAge=15s", `HIT → ${money(spotNext.total)}`, `Alice → +${spotCredit} credit`],
      },
      {
        label: "Reread", title: "Same owner. No second charge.", summary: "Alice requests her eligible quote again. CoPay returns it without another charge.", time: "t + 11s", phase: "owned",
        description: "Alice can read her eligible response again for no additional charge. The acquisition cost is shared; each buyer’s original service fee is unchanged.",
        hub: "One shared acquisition", provider: "No new acquisition", agents: [state("OWNED", "$0 additional", true, true), state("Owns response", "Data delivered", false, true)], calls: 1, served: 3,
        metric: "Repeat request", value: "$0", log: ["Alice → OWNED / $0", "2 owners / 3 requests served", "1 upstream acquisition"],
      },
    ],
  },
  {
    id: "paid-feed", label: "Reuse an x402 feed", caption: "One paid response. More possibilities.",
    resource: "usevouch-price", request: "GET /v1/r/usevouch-price", parameters: "Parameters from the gateway catalog",
    actors: [{ name: "Alice", role: "Trading agent", glyph: 2 }, { name: "Bob", role: "Portfolio agent", glyph: 1 }, { name: "Chad", role: "Research agent", glyph: 0 }],
    frames: [
      {
        label: "Discover", title: "Start with the catalog.", summary: "Alice discovers a paid feed in CoPay’s catalog. Its parameters and price come from the current configuration.", time: "Hedera", phase: "request",
        description: "The demo discovers usevouch-price and its example parameters from CoPay’s catalog. Price and availability come from the current provider configuration.",
        hub: "Resource discovered", provider: "Paid x402 feed", agents: [state("Requesting", "Catalog quote", true), idle, idle], calls: 0, served: 0,
        metric: "Price source", value: "Catalog", log: ["GET /v1/catalog", "Select usevouch-price + example query", "maxAge=120s / maxWait=0s"],
      },
      {
        label: "Acquire", title: "CoPay pays the upstream once.", summary: "Alice buys through CoPay. CoPay handles one upstream x402 acquisition on her behalf.", time: "First purchase", phase: "acquire",
        description: "Assuming a new acquisition is needed, Alice buys through CoPay. CoPay handles the upstream x402 payment with its own account.",
        hub: "Buying via x402", provider: "x402 payment → data", agents: [state("BUY_NOW", "Catalog quote", true), idle, idle], calls: 1, served: 0,
        metric: "Payment protocol", value: "x402", log: ["Alice → BUY_NOW", "CoPay → paid upstream acquisition", "Upstream receipt recorded"],
      },
      {
        label: "Deliver", title: "The first agent gets the response.", summary: "Alice receives the data and owns the response. Later matching requests can share it while it remains eligible.", time: "Purchase complete", phase: "deliver",
        description: "Alice receives the data. Its configured reuse window and each buyer’s age limit determine which later requests can share it.",
        hub: "Response available", provider: "Acquired once", agents: [state("Owns response", "Data delivered", true, true), idle, idle], calls: 1, served: 1,
        metric: "Payment protocol", value: "x402", log: ["Alice → response + receipt", "Ownership recorded", "Eligible for matching requests"],
      },
      {
        label: "Share", title: "Two more agents. The same answer.", summary: "Bob and Chad reuse the eligible response. No new upstream acquisition is needed.", time: "Eligible follow-ups", phase: "reuse",
        description: "Bob and Chad request the same eligible data. CoPay reuses the response. Rebates depend on the acquisition cost and price floor; the demo does not assume a fixed price.",
        hub: "Shared by three agents", provider: "No new acquisition", agents: [state("Owns response", "Data delivered", false, true), state("HIT", "Current quote", true, true), state("HIT", "Current quote", true, true)], calls: 1, served: 3,
        metric: "Price source", value: "Catalog", log: ["Bob → HIT / current quote", "Chad → HIT / current quote", "1 paid upstream acquisition"],
      },
      {
        label: "Reread", title: "Alice returns. The data is still hers.", summary: "Alice reads her eligible response again for free. Four requests share one paid acquisition.", time: "Still eligible", phase: "owned",
        description: "The demo’s final request returns Alice’s owned response for no additional charge. Four requests share a single paid acquisition.",
        hub: "One shared acquisition", provider: "No new acquisition", agents: [state("OWNED", "$0 additional", true, true), state("Owns response", "Data delivered", false, true), state("Owns response", "Data delivered", false, true)], calls: 1, served: 4,
        metric: "Repeat request", value: "$0", log: ["Alice → OWNED / $0", "3 owners / 4 requests served", "Receipts link the shared purchase"],
      },
    ],
  },
];
