import { useId } from "react";

/** An editorial diagram: the same thin rules, square nodes and monochrome palette. */
export function RequestFlow({ pooled = true }: { pooled?: boolean }) {
  const id = useId();
  return (
    <figure className="request-flow">
      <div className="type-small flex justify-between gap-4 border-b border-line-soft pb-4">
        <span>{pooled ? "With data carpooling" : "Independent requests"}</span>
        <span>{pooled ? "1 acquisition" : "3 acquisitions"}</span>
      </div>
      <svg viewBox="0 0 640 290" role="img" aria-labelledby={id}>
        <title id={id}>
          {pooled
            ? "Three agents join one request pool, which makes one API acquisition and shares the response."
            : "Three agents each make a separate acquisition of the same API data."}
        </title>
        <g fill="none" stroke="currentColor" strokeWidth="1">
          {pooled ? (
            <>
              <path d="M140 60H190Q230 60 230 100V115Q230 145 265 145H280M140 145H280M140 230H190Q230 230 230 190V175Q230 145 265 145" />
              <path d="M390 145H480" />
              <path d="M475 140L480 145L475 150" />
              <rect x="280" y="100" width="110" height="90" />
              <rect x="480" y="100" width="130" height="90" />
            </>
          ) : (
            [60, 145, 230].map((y) => (
              <g key={y}>
                <path d={`M140 ${y}H480m-5 -5 5 5-5 5`} />
                <rect x="480" y={y - 24} width="130" height="48" />
              </g>
            ))
          )}
          {[60, 145, 230].map((y) => (
            <rect key={y} x="30" y={y - 24} width="110" height="48" />
          ))}
        </g>
        <g fill="currentColor" textAnchor="middle" className="flow-label">
          {[60, 145, 230].map((y, i) => (
            <text key={y} x="85" y={y + 5}>
              Agent {String.fromCharCode(65 + i)}
            </text>
          ))}
          {pooled ? (
            <>
              <text x="335" y="139">
                Shared pool
              </text>
              <text x="335" y="160" className="flow-note">
                3 participants
              </text>
              <text x="545" y="139">
                API provider
              </text>
              <text x="545" y="160" className="flow-note">
                One response
              </text>
            </>
          ) : (
            [60, 145, 230].map((y) => (
              <text key={y} x="545" y={y + 5}>
                API provider
              </text>
            ))
          )}
        </g>
        <g fill="currentColor">
          {[60, 145, 230].map((y) => (
            <rect key={y} x="174" y={y - 3} width="6" height="6" />
          ))}
        </g>
      </svg>
      <div className="flow-mobile">
        <div className="flow-mobile-agents">
          {["A", "B", "C"].map((agent) => (
            <span className="type-ui" key={agent}>
              Agent {agent}
            </span>
          ))}
        </div>
        <div className="flow-mobile-connector" />
        <div className="flow-mobile-node type-ui">
          {pooled ? "One shared request pool" : "Three separate requests"}
        </div>
        <div className="flow-mobile-connector" />
        <div className="flow-mobile-node type-ui">
          {pooled
            ? "1 API acquisition / Shared response"
            : "3 API acquisitions / Same data"}
        </div>
      </div>
      <figcaption className="type-small border-t border-line-soft pt-4 text-ink-muted">
        {pooled
          ? "Same requirements. One acquisition. A response for every participant."
          : "Same requirements. Separate calls. Each agent pays the full acquisition cost."}
      </figcaption>
    </figure>
  );
}
