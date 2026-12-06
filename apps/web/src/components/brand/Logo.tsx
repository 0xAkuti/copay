import "@/styles/brand.css";

// Supplied CoPay artwork, framed closely for small UI sizes without changing its geometry.
// Inherit the site's ink/paper colors so the mark also works on dark backgrounds.
export const MARK =
  "M231 283H515L790 559H1033V706H809L544 971H217L317 818H497L706 642L501 447H350Z M224 557H591L662 638L599 705H332Z";
const MARK_VIEWBOX = "180 182 890 890";

export function Mark({
  size = 24,
  className = "",
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox={MARK_VIEWBOX}
      className={className}
      aria-hidden="true"
    >
      <path fill="currentColor" d={MARK} />
    </svg>
  );
}

// The mark extends slightly beyond the wordmark's cap height for clearer recognition.
// The wordmark matches the entry screen; its size still follows the surrounding layout.
export function Logo({
  name,
  className = "",
}: {
  name: string;
  className?: string;
}) {
  return (
    <span className={`brand-wordmark inline-flex items-center gap-[calc(0.45em_-_5px)] ${className}`}>
      <svg
        viewBox={MARK_VIEWBOX}
        className="h-[0.86em] w-[0.86em] shrink-0 scale-120"
        aria-hidden="true"
      >
        <path fill="currentColor" d={MARK} />
      </svg>
      <span>{name}</span>
    </span>
  );
}
