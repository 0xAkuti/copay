import { useCallback, useMemo, useState } from "react";
import "@/styles/activity-sort.css";

export type SortDirection = "ascending" | "descending";
export type TableSort<Key extends string> = { key: Key; direction: SortDirection };
export type SortColumns<Row, Key extends string> = Readonly<Record<Key, (a: Row, b: Row) => number | bigint>>;

export function useTableSort<Row, Key extends string>(
  rows: readonly Row[],
  columns: SortColumns<Row, Key>,
  initial: TableSort<Key>,
) {
  const [sort, setSort] = useState<TableSort<Key>>(() => ({ ...initial }));
  const sorted = useMemo(() => [...rows].sort((a, b) => {
    const result = columns[sort.key](a, b);
    // Compare the sign directly: money can remain bigint even beyond Number's safe range.
    const order = result < 0 ? -1 : result > 0 ? 1 : 0;
    return sort.direction === "ascending" ? order : -order;
  }), [rows, columns, sort.key, sort.direction]);

  const toggle = useCallback((key: Key) => {
    setSort(current => ({
      key,
      direction: current.key === key && current.direction === "ascending" ? "descending" : "ascending",
    }));
  }, []);

  return { rows: sorted, sort, toggle };
}

function SortIndicator() {
  return <svg className="activity-sort-indicator" width="16" height="20" viewBox="0 0 16 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true" focusable="false">
    <path className="activity-sort-up" d="M4 8L8 4L12 8" />
    <path className="activity-sort-down" d="M4 12L8 16L12 12" />
  </svg>;
}

function HeaderNote({ text }: { text: string }) {
  return <span className="activity-sort-note">
    <button type="button" className="activity-sort-info" aria-label={text}>
      <svg className="activity-sort-info-icon" width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" strokeLinejoin="miter" aria-hidden="true" focusable="false">
        <circle cx="8" cy="8" r="6.25" />
        <path d="M8 7.25v4" />
        <path d="M8 4.75v.5" />
      </svg>
    </button>
    <span className="activity-sort-tooltip" role="tooltip" aria-hidden="true">{text}</span>
  </span>;
}

export function SortHeader<Key extends string>({ column, label, description, sort, onSort, numeric = false }: {
  column: Key;
  label: string;
  description?: string;
  sort: TableSort<Key>;
  onSort: (column: Key) => void;
  numeric?: boolean;
}) {
  const active = sort.key === column;
  const nextDirection = active && sort.direction === "ascending" ? "descending" : "ascending";
  return <th
    scope="col"
    className={`activity-sort-header${numeric ? " catalog-activity-number" : ""}`}
    aria-sort={active ? sort.direction : "none"}
  >
    <div className="activity-sort-heading">
      <button
        type="button"
        className="activity-sort-button"
        onClick={() => onSort(column)}
        aria-label={`${label} / Sort ${nextDirection}`}
      >
        <span className="activity-sort-label">{label}</span>
        {!description && <SortIndicator />}
      </button>
      {description && <>
        <HeaderNote text={description} />
        <span className="activity-sort-indicator-hit" onClick={() => onSort(column)}><SortIndicator /></span>
      </>}
    </div>
  </th>;
}
