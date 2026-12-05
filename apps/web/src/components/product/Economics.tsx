import { useId, useState } from "react";
import { freshnessOptions } from "@/content/product";

const money = (value: number) => `$${value.toFixed(2)}`;

export function PoolCalculator() {
  const [agents, setAgents] = useState(3);
  const [cost, setCost] = useState(1);
  const id = useId();
  const individual = cost / agents;
  const saved = (1 - 1 / agents) * 100;
  return (
    <div className="grid-page gap-y-10 border-t border-line pt-8">
      <div className="col-span-full grid content-start gap-8 md:col-span-4">
        <p className="type-small text-ink-muted">
          Try the model · equal cost split
        </p>
        <div>
          <label
            htmlFor={`${id}-agents`}
            className="type-ui flex justify-between gap-4"
          >
            <span>Agents sharing a request</span>
            <span className="tabular">{agents}</span>
          </label>
          <input
            id={`${id}-agents`}
            className="pool-range mt-5"
            type="range"
            min="1"
            max="12"
            step="1"
            value={agents}
            onChange={(e) => setAgents(Number(e.target.value))}
          />
          <div className="type-small mt-2 flex justify-between text-ink-muted">
            <span>1 agent</span>
            <span>12 agents</span>
          </div>
        </div>
        <fieldset>
          <legend className="type-ui mb-4">Cost of one API acquisition</legend>
          <div className="flex flex-wrap gap-3">
            {[1, 5, 10].map((value) => (
              <button
                key={value}
                type="button"
                className="chip type-ui"
                aria-pressed={cost === value}
                onClick={() => setCost(value)}
              >
                {money(value)}
              </button>
            ))}
          </div>
        </fieldset>
        <p className="type-body text-ink-muted">
          Assumes every agent needs the same eligible response. The acquisition
          cost is shared equally, before fees.
        </p>
      </div>
      <div
        className="col-span-full md:col-span-7 md:col-start-6"
        aria-live="polite"
        aria-atomic="true"
      >
        <div className="grid grid-cols-2 gap-6 border-b border-line-soft pb-8">
          <div>
            <p className="type-small mb-3 text-ink-muted">Cost per agent</p>
            <p className="type-display-m tabular">{money(individual)}</p>
            <p className="type-small mt-2 text-ink-muted">
              {agents === 1
                ? "No split with one agent"
                : "Approximate equal share"}
            </p>
          </div>
          <div>
            <p className="type-small mb-3 text-ink-muted">Less per agent</p>
            <p className="type-display-m tabular">{saved.toFixed(0)}%</p>
            <p className="type-small mt-2 text-ink-muted">
              Compared with a separate call
            </p>
          </div>
        </div>
        <figure className="mt-8">
          <figcaption className="type-ui mb-6">
            Total acquisition cost for {agents}{" "}
            {agents === 1 ? "agent" : "agents"}
          </figcaption>
          <div className="cost-row">
            <div className="type-small flex justify-between gap-4">
              <span>Separate requests</span>
              <span>{money(cost * agents)}</span>
            </div>
            <div className="cost-track">
              <div
                className="cost-bar cost-bar-separate"
                style={{ width: "100%" }}
              />
            </div>
          </div>
          <div className="cost-row mt-6">
            <div className="type-small flex justify-between gap-4">
              <span>One shared request</span>
              <span>{money(cost)}</span>
            </div>
            <div className="cost-track">
              <div className="cost-bar" style={{ width: `${100 / agents}%` }} />
            </div>
          </div>
        </figure>
        <p className="type-small mt-6 text-ink-muted">
          Illustrative calculation, not a quote or a savings guarantee. Fees,
          rounding, provider terms, and demand affect actual costs.
        </p>
      </div>
    </div>
  );
}

export function FreshnessChart() {
  const [selected, setSelected] = useState(1);
  return (
    <figure className="freshness-chart">
      <figcaption className="type-ui mb-6">
        How fresh does your agent need it?
      </figcaption>
      <div className="grid gap-3">
        {freshnessOptions.map((option, i) => (
          <button
            key={option.label}
            type="button"
            className="freshness-option"
            aria-pressed={selected === i}
            onClick={() => setSelected(i)}
          >
            <span className="type-ui">{option.label}</span>
            <span className="freshness-track" aria-hidden="true">
              <span style={{ width: `${option.price * 100}%` }} />
            </span>
            <span className="type-ui tabular">{money(option.price)}</span>
          </button>
        ))}
      </div>
      <div
        className="mt-6 border-t border-line-soft pt-6"
        aria-live="polite"
        aria-atomic="true"
      >
        <p className="type-body">
          {selected === 0
            ? "A new acquisition when your agent needs a fresh response now."
            : `An eligible response no more than ${selected === 1 ? "1 minute" : selected === 2 ? "10 minutes" : "1 hour"} old could satisfy this request for ${money(freshnessOptions[selected].price)} in this example.`}
        </p>
      </div>
      <p className="type-small mt-4 text-ink-muted">
        Illustrative prices from the concept brief, not a published price list.
        Age alone does not establish validity or permission to reuse.
      </p>
    </figure>
  );
}
