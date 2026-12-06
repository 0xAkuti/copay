// Original illustration language: market lines, report sheets, and a connected API cloud.
export function UseCaseArt({ kind }: { kind: "market" | "research" | "cloud" }) {
  return (
    <div className="use-case-art" aria-hidden="true">
      <svg viewBox="0 0 360 240" fill="none" stroke="currentColor">
        {[60, 100, 140, 180].map((y) => (
          <path key={y} d={`M30 ${y}H330`} stroke="var(--nf-line-soft)" />
        ))}
        {kind === "market" ? (
          <>
            <path
              className="use-case-accent"
              d="M30 180 62 155 94 165 126 105 158 120 190 75 222 100 254 55 286 70 330 35"
              strokeWidth="2"
            />
            <path
              d="M30 195 62 180 94 183 126 150 158 155 190 118 222 130 254 95 286 100 330 78"
              strokeDasharray="3 5"
            />
          </>
        ) : kind === "cloud" ? (
          <>
            <path
              d="M90 155H265C305 155 305 100 270 100H258C246 45 158 45 150 100 107 77 68 115 90 155Z"
              fill="var(--nf-surface)"
            />
            <path d="M180 155V198M110 198V182H250V198" />
            {[110, 180, 250].map((x) => (
              <rect
                key={x}
                className="use-case-accent"
                x={x - 7}
                y="198"
                width="14"
                height="14"
                fill="var(--nf-surface)"
              />
            ))}
          </>
        ) : (
          <>
            {[0, 1, 2].map((i) => (
              <g key={i} transform={`translate(${62 + i * 32} ${38 + i * 24})`}>
                <rect width="170" height="110" fill="var(--nf-surface)" />
                <path className={i === 2 ? "use-case-accent" : undefined} d="M22 28H105M22 48H145M22 66H145M22 84H82" />
              </g>
            ))}
          </>
        )}
      </svg>
    </div>
  );
}
