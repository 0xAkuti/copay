export const mechanisms = [
  {
    name: "Pool a new request.",
    label: "Acquire together",
    body: "When agents need equivalent data, they join a shared request. One call goes to the provider. Each participant pays a share plus a fee. Pools need a payment rail with settlement support.",
    detail: "Useful when several agents need the same fresh response.",
  },
  {
    name: "Reuse a response.",
    label: "Make data go further",
    body: "When eligible data already exists, another agent can buy access at a lower price. CoPay checks the request key and age; the provider’s terms must permit reuse. CoPay returns the data as received, without verifying its accuracy.",
    detail: "Useful when a recent response is still fresh enough.",
  },
];
