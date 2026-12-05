import type { ReactNode } from "react";

type Row = { label: string; value: ReactNode };

/** Label left, value right, divided by hairlines. Meta never joins with dots. */
export function MetaRows({
  rows,
  className = "",
  muted = "text-ink-muted",
}: {
  rows: Row[];
  className?: string;
  /** Label color. Use `text-ink-faint` inside inverted blocks. */
  muted?: string;
}) {
  return (
    <dl className={`type-small ${className}`}>
      {rows.map((row) => (
        <div
          key={row.label}
          className="flex items-baseline justify-between gap-6 border-t border-current py-3 last:border-b"
        >
          <dt className={muted}>{row.label}</dt>
          <dd className="text-right">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}
