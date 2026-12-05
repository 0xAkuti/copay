import { useId, useState } from "react";
import { DEFAULT_POLICY, EXAMPLE_COST, floorFor, money, quoteGroup, quoteJoin, rebateHorizon } from "@/lib/pricing";

export function PoolCalculator() {
  const [agents, setAgents] = useState(3);
  const [cost, setCost] = useState(EXAMPLE_COST);
  const id = useId();
  const quote = quoteGroup(DEFAULT_POLICY, cost, agents);
  const alone = quoteJoin(DEFAULT_POLICY, cost, 1);
  const saved = (1 - Number(quote.total) / Number(alone.total)) * 100;
  const separateTotal = alone.total * BigInt(agents);
  const pooledTotal = quote.total * BigInt(agents);
  return (
    <div className="grid-page gap-y-10 border-t border-line pt-8">
      <div className="col-span-full grid content-start gap-8 md:col-span-4">
        <p className="type-small text-ink-muted">
          Try the model · CoPay’s default pricing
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
            {[3_200n, 10_000n, 50_000n].map((value) => (
              <button
                key={value.toString()}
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
          For matching requests: a cost share plus a {DEFAULT_POLICY.feeBps / 100}% fee,
          with a {money(DEFAULT_POLICY.feeMin)} minimum fee. The cost-share floor for
          this acquisition is {money(floorFor(DEFAULT_POLICY, cost))}. Amounts use six decimal places.
        </p>
      </div>
      <div
        className="col-span-full md:col-span-7 md:col-start-6"
        aria-live="polite"
        aria-atomic="true"
      >
        <div className="grid grid-cols-2 gap-6 border-b border-line-soft pb-8">
          <div>
            <p className="type-small mb-3 text-ink-muted">Each agent pays</p>
            <p className="type-heading tabular">{money(quote.total)}</p>
            <p className="type-small mt-2 text-ink-muted">
              {agents === 1
                ? "One buyer, including fee"
                : "Cost share + service fee"}
            </p>
          </div>
          <div>
            <p className="type-small mb-3 text-ink-muted">Less per agent</p>
            <p className="type-display-m tabular">{saved.toFixed(0)}%</p>
            <p className="type-small mt-2 text-ink-muted">
              Versus buying alone through CoPay
            </p>
          </div>
        </div>
        <figure className="mt-8">
          <figcaption className="type-ui mb-6">
            Total charged to {agents}{" "}
            {agents === 1 ? "agent" : "agents"}
          </figcaption>
          <div className="cost-row">
            <div className="type-small flex justify-between gap-4">
              <span>Separate requests</span>
              <span>{money(separateTotal)}</span>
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
              <span>{money(pooledTotal)}</span>
            </div>
            <div className="cost-track">
              <div className="cost-bar" style={{ width: `${Number(pooledTotal) / Number(separateTotal) * 100}%` }} />
            </div>
          </div>
        </figure>
        <p className="type-small mt-6 text-ink-muted">
          Cost share: {money(quote.costPart)}. Fee: {money(quote.fee)}. This models a
          simultaneous purchase, before existing credits or later rebates, excluding
          settlement gas. Real pool quotes include gas where applicable. Calculated with
          CoPay’s default policy; this is not a live quote.
        </p>
      </div>
    </div>
  );
}

/** Successive reuse purchases, calculated using the same policy as the gateway. */
export function RebateTable() {
  const horizon = rebateHorizon(DEFAULT_POLICY, EXAMPLE_COST);
  const floor = floorFor(DEFAULT_POLICY, EXAMPLE_COST);
  return (
    <figure className="border border-line-soft bg-surface p-6">
      <figcaption className="type-ui mb-6">One $0.01 response, bought over time</figcaption>
      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead className="type-small">
            <tr className="border-b border-line">
              <th className="py-3 pr-4" scope="col">Buyer</th>
              <th className="py-3 pr-4" scope="col">Pays with fee</th>
              <th className="py-3" scope="col">Credit to each earlier buyer</th>
            </tr>
          </thead>
          <tbody className="type-small tabular">
            {[1, 2, 3, 4, 5, 6].map((position) => {
              const q = quoteJoin(DEFAULT_POLICY, EXAMPLE_COST, position);
              const previous = quoteJoin(DEFAULT_POLICY, EXAMPLE_COST, Math.max(1, position - 1));
              const rebate = q.rebating ? previous.costPart - q.costPart : 0n;
              return (
                <tr key={position} className="border-b border-line-soft">
                  <th className="py-4 pr-4 font-normal" scope="row">{position}</th>
                  <td className="py-4 pr-4">{money(q.total)}</td>
                  <td className="py-4">{position === 1 ? "—" : money(rebate)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="type-small mt-5 text-ink-muted">
        Rebates continue through buyer {horizon} in this example. From buyer {horizon + 1},
        the {money(floor)} cost-share floor stops further rebates. CoPay keeps service
        fees; earlier buyers’ fees do not change. Credits are held on CoPay’s ledger
        until used or withdrawn. Figures exclude settlement gas.
      </p>
    </figure>
  );
}
