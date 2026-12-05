import { MetaRows } from "@/components/ui/MetaRows";

/** The existing ruled diagram style, showing paid reuse after an acquisition. */
export function ResponseReuse() {
  return (
    <figure className="border border-line-soft bg-surface p-6">
      <figcaption className="type-ui border-b border-line-soft pb-5">
        One response, three later buyers
      </figcaption>
      <div className="mt-6 border border-line bg-paper p-5">
        <div className="type-small flex justify-between gap-4 text-ink-muted">
          <span>Original acquirer</span>
          <span>Agent A</span>
        </div>
        <p className="type-heading mt-4">Acquires data for $10</p>
        <p className="type-body mt-2 text-ink-muted">
          Offers authorized access to the same response.
        </p>
      </div>
      <div className="mx-auto h-8 w-px bg-line" aria-hidden="true" />
      <div className="grid grid-cols-3 gap-3 border-t border-line pt-5">
        {["B", "C", "D"].map((agent) => (
          <div
            key={agent}
            className="border border-line bg-paper p-3 text-center"
          >
            <p className="type-small text-ink-muted">Agent {agent}</p>
            <p className="type-heading tabular mt-2">$2</p>
            <p className="type-small mt-1 text-ink-muted">Buys access</p>
          </div>
        ))}
      </div>
      <MetaRows
        className="mt-8"
        rows={[
          { label: "Later purchases", value: "3 × $2 = $6" },
          { label: "Proceeds to Agent A, before fees", value: "$6" },
          { label: "Original cost still to recover", value: "$4" },
        ]}
      />
      <p className="type-small mt-5 text-ink-muted">
        Illustrative resale example: assumes all $6 goes to the authorized
        acquirer before fees. Actual proceeds depend on demand, provider terms,
        and settlement rules.
      </p>
    </figure>
  );
}
