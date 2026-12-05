import { useState } from "react";
import { Heading } from "@/components/ui/Heading";
import { Section } from "@/components/ui/Section";
import { DemoStepIcon } from "./demo/DemoStepIcon";
import "@/styles/request-routing.css";

const routes = [
  {
    kind: "OWNED",
    question: "Already own an eligible response?",
    outcome: "Read it again",
    phase: "owned",
    title: "The same purchase. No extra charge.",
    body: "CoPay returns a response your agent already owns for this request key and payment rail. It must still be retained and meet the request’s age limit and the configured reuse window.",
    note: "Owning a response does not extend its reuse window.",
  },
  {
    kind: "HIT",
    question: "Does an eligible reuse quote fit the budget?",
    outcome: "Share a purchase",
    phase: "reuse",
    title: "A new buyer. The same response.",
    body: "The agent pays to join an existing purchase. The response is reused, and earlier buyers receive credits when their cost shares fall. CoPay checks the full quote against the cap before applying available credits.",
    note: "One upstream acquisition can serve more than one buyer.",
  },
  {
    kind: "JOIN",
    question: "Can the agent wait, and could pooling cost less?",
    outcome: "Pool the request",
    phase: "match",
    title: "A capped pledge. A shared purchase.",
    body: "On a rail with pool settlement support, the agent signs a pledge and waits. CoPay selects an affordable group, accounting for fees and settlement gas where applicable. A pledge can wait even when the current group is not yet affordable.",
    note: "Pending / Not charged. An unfulfilled pledge expires without a charge.",
  },
  {
    kind: "BUY_NOW",
    question: "Does buying now fit the budget?",
    outcome: "Acquire a response",
    phase: "acquire",
    title: "Buy once. Leave room for the next buyer.",
    body: "When waiting is not allowed or pooling cannot lower the price, the client can authorize a direct purchase within its cap. That purchase can become available to other matching requests while it remains eligible.",
    note: "If the quote exceeds the cap, the client does not authorize it.",
  },
] as const;

const limits = [
  ["maxPrice", "The spending cap", "Includes fees and applicable settlement gas."],
  ["maxWait", "Time to find a group", "Zero means buy without waiting for a pool."],
  ["maxAge", "The response age limit", "Controls which responses can be reused."],
] as const;

function RouteArrow() {
  return (
    <svg viewBox="0 0 32 20" width="32" height="20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <path d="M1 10h28m-6-6 6 6-6 6" />
    </svg>
  );
}

export function RequestRouting() {
  const [selected, setSelected] = useState(() => window.location.hash === "#reuse-heading" ? 1 : 2);
  const active = routes[selected];

  return (
    <Section aria-labelledby="routing-heading" space="tight">
      <Heading as="h1" id="routing-heading">The request sets the route.</Heading>
      <p className="type-lead mt-5 max-w-3xl text-ink-muted">
        CoPay checks what can be shared before making a new purchase.
        The request and the agent’s limits decide the path.
      </p>
      <div className="routing-layout">
        <aside className="routing-input" aria-labelledby="routing-input-heading">
          <div className="routing-input-heading">
            <DemoStepIcon phase="request" />
            <h3 id="routing-input-heading" className="type-title">One matching request</h3>
          </div>
          <div className="routing-key">
            <p className="type-small text-ink-muted">Method / URL / Parameters / Body</p>
            <div className="routing-key-result">
              <span aria-hidden="true">↓</span>
              <code>requestKey</code>
            </div>
            <p className="type-small text-ink-muted">Same key / Same payment rail</p>
          </div>
          <p className="type-body text-ink-muted">
            CoPay normalizes the API request using the resource’s matching rules.
            Matching requests can share a purchase.
          </p>
          <h4 className="type-ui mt-7">The agent sets three limits</h4>
          <dl className="routing-limits">
            {limits.map(([name, title, body]) => (
              <div key={name}>
                <dt><code className="type-small">{name}</code><span className="type-ui">{title}</span></dt>
                <dd className="type-small text-ink-muted">{body}</dd>
              </div>
            ))}
          </dl>
        </aside>

        <div className="routing-map">
          <div className="routing-map-heading type-small text-ink-muted">
            <span>Checked from top to bottom</span>
            <span>Select a route to explore</span>
          </div>
          <ol className="routing-decisions">
            {routes.map((route, index) => (
              <li key={route.kind} id={route.kind === "HIT" ? "reuse-heading" : undefined}>
                <span className="routing-number" data-active={selected === index} aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
                <button
                  type="button"
                  className="routing-decision"
                  aria-pressed={selected === index}
                  aria-controls="routing-detail"
                  onClick={() => setSelected(index)}
                >
                  <span className="routing-question type-ui">{route.question}</span>
                  <span className="routing-yes type-small" aria-hidden="true">Yes<RouteArrow /></span>
                  <span className="routing-outcome">
                    <DemoStepIcon phase={route.phase} />
                    <span><code className="type-small">{route.kind}</code><span className="type-ui">{route.outcome}</span></span>
                  </span>
                </button>
                <span className="routing-next type-small" aria-hidden="true">No / Continue ↓</span>
              </li>
            ))}
          </ol>
          <p className="routing-declined type-small"><code>REJECT</code><span>Above the cap / No purchase authorized</span></p>

          <div id="routing-detail" className="routing-detail" aria-live="polite" aria-atomic="true">
            <div className="routing-detail-label type-small"><DemoStepIcon phase={active.phase} /><span>Inside the route / <code>{active.kind}</code></span></div>
            <h3 className="type-heading mt-4">{active.title}</h3>
            <p className="type-body mt-3 text-ink-muted">{active.body}</p>
            <p className="routing-detail-note type-small">{active.note}</p>
          </div>
        </div>
      </div>
    </Section>
  );
}
