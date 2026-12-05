import { DEFAULT_POLICY, money, quoteGroup, quoteJoin } from "@/lib/pricing";

export type UseCase = {
  id: string;
  category: string;
  name: string;
  mode: string;
  visual: "market" | "research" | "cloud";
  evidence: string;
  body: string;
  resource: string;
  request: string;
  parameters: string;
  age: string;
  wait: string;
  rail: string;
  steps: { actor: string; decision: string; result: string }[];
  outcome: string;
  detail: string;
  boundary: string;
  availability: string;
};

// Inputs come from the built-in feed and settlement test fixture, respectively.
// Never import their executable gateway/test modules into the browser.
const spotCost = 10_000n;
const riskCost = 50_000n;
const spotFirst = quoteJoin(DEFAULT_POLICY, spotCost, 1);
const spotSecond = quoteJoin(DEFAULT_POLICY, spotCost, 2);
const riskAlone = quoteJoin(DEFAULT_POLICY, riskCost, 1);
const riskPool = quoteGroup(DEFAULT_POLICY, riskCost, 2);

export const useCases: UseCase[] = [
  {
    id: "spot-price",
    visual: "market",
    category: "BTC spot price",
    name: "A trader buys. A portfolio agent reuses.",
    mode: "Buy → reuse",
    evidence: "Configured demo feed",
    body: "Alice needs the BTC/USDT price now. Bob asks for the same pair ten seconds later. If the response still meets his age limit, CoPay serves that purchase again and credits Alice for sharing its cost.",
    resource: "spot-price",
    request: "GET /v1/r/spot-price",
    parameters: "symbol=BTCUSDT",
    age: "Bob accepts up to 15 seconds",
    wait: "0 seconds — no pool needed",
    rail: "Both buyers use the same rail",
    steps: [
      { actor: "Alice · trader", decision: "BUY_NOW", result: `${money(spotFirst.total)} paid` },
      { actor: "Bob · portfolio agent", decision: "HIT", result: `${money(spotSecond.total)} paid` },
      { actor: "Alice · credit balance", decision: "Rebate", result: `+${money(spotFirst.costPart - spotSecond.costPart)}` },
    ],
    outcome: "Two buyers. One upstream request.",
    detail: `Each buyer’s acquisition-cost share becomes ${money(spotSecond.costPart)}. Their original service fees remain unchanged. Alice’s rebate is a ledger credit, not an automatic wallet refund.`,
    boundary: "The trading pair, request key, and payment rail must match. The gateway retains this feed for up to 24 hours, but its default accepted response age is still 15 seconds. A different pair or a response older than the buyer accepts needs a separate purchase.",
    availability: "The built-in Binance public-feed demo assigns a $0.01 notional acquisition cost. This is a configured model, not a Binance price quote. Public feeds must be enabled on the gateway; no market price shown here is live.",
  },
  {
    id: "risk-pool",
    visual: "research",
    category: "Shared risk report",
    name: "Two budgets cover one risk report.",
    mode: "Pledge → pool",
    evidence: "Local settlement test",
    body: `Chud and Dave request the same DOGE risk signal. Each can spend at most $0.03 and wait 30 seconds. Buying alone costs ${money(riskAlone.total)}, but the two-agent pool fits both budgets.`,
    resource: "btc-risk",
    request: "GET /v1/r/btc-risk",
    parameters: "asset=DOGE",
    age: "Up to 60 seconds",
    wait: "Up to 30 seconds",
    rail: "Local Tachi-compatible settlement · TestUSD",
    steps: [
      { actor: "Chud · research agent", decision: "Pledge", result: "$0.03 maximum" },
      { actor: "Dave · dashboard agent", decision: "Pledge", result: "$0.03 maximum" },
      { actor: "Both agents", decision: "JOIN", result: `${money(riskPool.total)} each` },
    ],
    outcome: "One response. Both charges settle together.",
    detail: `The fixture’s upstream cost is ${money(riskCost)}. Each buyer pays ${money(riskPool.costPart)} toward it and ${money(riskPool.fee)} in fees. The SDK integration test asserts a group of two and this exact per-agent price.`,
    boundary: "Both pledges refer to the same request key and a rail with pooled settlement. A lone $0.03 pledge cannot cover the purchase. If no affordable group forms before expiry, that pledge is not charged.",
    availability: "This is a synthetic risk resource from CoPay’s local integration tests. It demonstrates the settlement flow; it is not an available risk-data provider or a real investment signal.",
  },
  {
    id: "paid-feed",
    visual: "cloud",
    category: "Paid x402 feed",
    name: "Buy a paid feed once. Serve it again.",
    mode: "Acquire → share → reread",
    evidence: "Hedera testnet demo script",
    body: "The Hedera demo selects usevouch-price from the gateway catalog. Alice buys first; Bob and Chud request the same data; Alice asks again. The sequence shows paid acquisition, reuse, and an owned response without another charge.",
    resource: "usevouch-price",
    request: "GET /v1/r/usevouch-price",
    parameters: "Use the example parameters returned by the catalog",
    age: "Up to 120 seconds for each agent",
    wait: "0 seconds — reuse existing data",
    rail: "Hedera testnet · USDC",
    steps: [
      { actor: "Alice · first request", decision: "BUY_NOW", result: "New purchase" },
      { actor: "Bob & Chud · later requests", decision: "HIT", result: "Reuse the response" },
      { actor: "Alice · asks again", decision: "OWNED", result: "$0 additional charge" },
    ],
    outcome: "One provider purchase can serve four requests.",
    detail: "CoPay pays the x402 upstream with its own account and collects agent payments through x402. The demo prints payment receipts and the upstream transaction. Whether later buyers create rebates depends on the price floor and acquisition cost.",
    boundary: "This sequence assumes Alice needs a new purchase and all follow-up requests match it while it remains eligible. A 120-second age limit does not extend the provider’s configured reuse window.",
    availability: "Hedera testnet example. Check the current gateway catalog for this resource’s availability, parameters, and price.",
  },
];
