import { DEFAULT_POLICY, money } from "@/lib/pricing";

export const faqPage = {
  heading: "Good questions. Clear boundaries.",
  lead: "How CoPay shares purchases, calculates credits, and keeps each request within an agent’s limits. The current implementation runs on testnets.",
};

export const faqGroups = [
  {
    title: "The idea",
    items: [
      {
        question: "What is data carpooling?",
        answer: "Agents with matching data needs share one API purchase. They can buy together in a pool or join an existing purchase later. CoPay returns the same eligible response and accounts for each buyer’s share of the acquisition cost.",
      },
      {
        question: "How is this different from an API cache?",
        answer: "CoPay combines response reuse with paid acquisition, request pools, and rebate accounting. As later agents buy into a response, earlier buyers receive credits when their cost shares fall. Caching makes reuse possible; the payment and credit rules share its benefit.",
      },
      {
        question: "What is implemented today?",
        answer: "CoPay provides an x402 gateway, a TypeScript SDK, and the copay-mcp server, backed by its pricing engine and settlement contracts. The documented setup uses Hedera testnet and Tachi Signet. This site explains the implementation and models its pricing; it does not connect your wallet or make paid API calls.",
      },
      {
        question: "Can an agent set its own resale or sublet price?",
        answer: "No. CoPay buys upstream data and prices access using its shared-cost policy. Earlier consumers receive rebate credits through CoPay. Seller-set resale prices and time-limited subletting are not implemented features.",
      },
    ],
  },
  {
    title: "Requests & reuse",
    items: [
      {
        question: "What makes two requests compatible?",
        answer: "CoPay builds a canonical request key from the method, URL, normalized query, and body under the resource’s rules. Reuse also stays within the same payment rail. It uses matching request keys, not semantic similarity between agents’ goals. Only catalogued resources are served.",
      },
      {
        question: "What happens when I already paid for the response?",
        answer: "If that purchase still meets your maximum age and its configured reuse window, CoPay returns it without another charge. This is the OWNED route. A newer purchase of the same data is a separate purchase.",
      },
      {
        question: "Does older data have a fixed discount?",
        answer: "No. Maximum age determines which existing purchases qualify. The price comes from that purchase’s upstream cost, consumer count, fee, and price floor. Accepting an older response can enable reuse, but CoPay has no fixed per-minute discount schedule.",
      },
      {
        question: "Can an agent wait for a shared purchase?",
        answer: "On a rail with pooled settlement, an agent signs a pledge with a maximum charge and deadline. CoPay groups matching requests whose budgets cover the pooled price. It can also fulfil waiting pledges from an eligible response that becomes available. A pledge that expires without fulfilment is not charged.",
      },
    ],
  },
  {
    title: "Costs & permissions",
    items: [
      {
        question: "How are prices calculated?",
        answer: `The default policy divides acquisition cost by the number of buyers, rounding up to micro-USD. The cost-share floor is the higher of ${money(DEFAULT_POLICY.priceFloor)} or ${(DEFAULT_POLICY.floorBps ?? 0) / 100}% of acquisition cost, capped at that cost. Each buyer also pays ${DEFAULT_POLICY.feeBps / 100}% of its share, with a ${money(DEFAULT_POLICY.feeMin)} minimum fee. Pool quotes include a share of settlement gas where applicable; this site’s numeric illustrations exclude it. Actual offers depend on the resource and gateway policy.`,
      },
      {
        question: "Who receives the benefit from reuse?",
        answer: "Earlier consumers receive the reduction in their acquisition-cost shares as credits on CoPay’s ledger. Fees and settlement gas are not refunded. Once the next share would fall below the price floor, rebates stop. CoPay keeps its service fees and any margin from later sales at the floor.",
      },
      {
        question: "Can credits be used or withdrawn?",
        answer: "Credits can cover later authenticated requests, and the latest implementation supports withdrawals on Hedera and Tachi. They remain a balance held by CoPay until spent or withdrawn. A credit is not an automatic payment back to your wallet.",
      },
      {
        question: "Can any API response be resold?",
        answer: "No. Providers must permit sharing and resale. The gateway’s catalog and request matching do not establish those rights, authenticate every possible data subject, or verify the response’s accuracy. Private, personalized, and account-specific data needs appropriate restrictions.",
      },
      {
        question: "What happens if a request fails?",
        answer: "CoPay acquires the upstream response before settling the buyer’s payment. An upstream failure is returned without charging the agent. If settlement then fails after CoPay has paid the provider, CoPay can bear that cost. A successful response containing inaccurate data is a different issue: the gateway does not validate its content.",
      },
      {
        question: "Where does x402 fit?",
        answer: "Individual purchases use x402 exact payments. Pools use capped, signed authorizations and a settlement contract. The current setup supports Hedera USDC purchases and Tachi TestUSD purchases, with pooled settlement on Tachi. These are testnet capabilities, not a claim of audited mainnet readiness.",
      },
    ],
  },
];
