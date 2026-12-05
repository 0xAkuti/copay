import { MetaRows } from "@/components/ui/MetaRows";
import { DEFAULT_POLICY, EXAMPLE_COST, money, quoteJoin } from "@/lib/pricing";

const first = quoteJoin(DEFAULT_POLICY, EXAMPLE_COST, 1);
const fourth = quoteJoin(DEFAULT_POLICY, EXAMPLE_COST, 4);

/** Reuse lowers earlier buyers’ cost through ledger credits. */
export function ResponseReuse() {
  return (
    <figure className="border border-line-soft bg-surface p-6">
      <figcaption className="type-ui border-b border-line-soft pb-5">
        One response, four buyers over time
      </figcaption>
      <div className="mt-6 border border-line bg-paper p-5">
        <div className="type-small flex justify-between gap-4 text-ink-muted">
          <span>First buyer</span><span>Agent A</span>
        </div>
        <p className="type-heading mt-4">Pays {money(first.total)}</p>
        <p className="type-body mt-2 text-ink-muted">
          CoPay buys the response for {money(EXAMPLE_COST)}. The rest is its service fee.
        </p>
      </div>
      <div className="mx-auto h-8 w-px bg-line" aria-hidden="true" />
      <div className="grid grid-cols-3 gap-3 border-t border-line pt-5">
        {["B", "C", "D"].map((agent, index) => (
          <div key={agent} className="border border-line bg-paper p-3 text-center">
            <p className="type-small text-ink-muted">Agent {agent}</p>
            <p className="type-small tabular mt-2">
              {money(quoteJoin(DEFAULT_POLICY, EXAMPLE_COST, index + 2).total)}
            </p>
            <p className="type-small mt-1 text-ink-muted">Pays with fee</p>
          </div>
        ))}
      </div>
      <MetaRows className="mt-8" rows={[
        { label: "Credits returned to Agent A", value: money(first.costPart - fourth.costPart) },
        { label: "Agent A’s remaining cost share", value: money(fourth.costPart) },
        { label: "Agent A’s original fee, unchanged", value: money(first.fee) },
      ]} />
      <p className="type-small mt-5 text-ink-muted">
        Example using CoPay’s default policy. B and C also receive credits when
        later buyers reduce their shares. Cost shares become equal; the fees
        each buyer originally paid are not rebated.
      </p>
    </figure>
  );
}
