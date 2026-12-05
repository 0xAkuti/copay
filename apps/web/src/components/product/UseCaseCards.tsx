import { TransitionLink } from "@/components/motion/TransitionLink";
import { useCases } from "@/content/product";

export function UseCaseArt({ kind }: { kind: string }) {
  return (
    <div className="use-case-art" aria-hidden="true">
      <svg viewBox="0 0 360 240" fill="none" stroke="currentColor">
        {[60, 100, 140, 180].map((y) => (
          <path key={y} d={`M30 ${y}H330`} stroke="var(--nf-line-soft)" />
        ))}
        {kind === "market" ? (
          <>
            <path
              d="M30 180 62 155 94 165 126 105 158 120 190 75 222 100 254 55 286 70 330 35"
              strokeWidth="2"
            />
            <path
              d="M30 195 62 180 94 183 126 150 158 155 190 118 222 130 254 95 286 100 330 78"
              strokeDasharray="3 5"
            />
          </>
        ) : kind === "weather" ? (
          <>
            <circle cx="230" cy="80" r="34" />
            <path
              d="M90 155H265C305 155 305 100 270 100H258C246 45 158 45 150 100 107 77 68 115 90 155Z"
              fill="var(--nf-surface)"
            />
            <path d="m130 176-8 17m58-17-8 17m58-17-8 17" strokeWidth="2" />
          </>
        ) : (
          <>
            {[0, 1, 2].map((i) => (
              <g key={i} transform={`translate(${62 + i * 32} ${38 + i * 24})`}>
                <rect width="170" height="110" fill="var(--nf-surface)" />
                <path d="M22 28H105M22 48H145M22 66H145M22 84H82" />
              </g>
            ))}
          </>
        )}
      </svg>
    </div>
  );
}

export function UseCaseCards() {
  return (
    <ul className="mt-(--stack-heading) grid gap-x-6 gap-y-14 sm:grid-cols-2 md:grid-cols-3">
      {useCases.map((item, i) => (
        <li
          key={item.id}
          className={i === 1 ? "md:mt-24" : i === 2 ? "md:mt-48" : ""}
        >
          <TransitionLink
            href={`/use-cases#${item.id}`}
            className="case-card group block"
          >
            <UseCaseArt kind={item.visual} />
            <div className="flex items-center justify-between gap-4 border-b border-line py-4">
              <span className="type-small">{item.category}</span>
              <span className="type-small text-ink-muted">{item.mode}</span>
            </div>
            <h3 className="type-heading mt-6">{item.name}</h3>
            <p className="type-body mt-4 text-ink-muted">{item.body}</p>
            <span className="case-card-action type-ui mt-6 block border-y border-line py-4">
              Explore this example
            </span>
          </TransitionLink>
        </li>
      ))}
    </ul>
  );
}
