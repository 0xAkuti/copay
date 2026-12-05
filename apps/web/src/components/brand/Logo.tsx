// Centipact: three independent request paths converge into one shared call.
// Filled geometry stays crisp at favicon size and inherits the existing ink/paper colors.
// The three subpaths also form the existing preloader's staggered logo reveal.
export const MARK =
  "M1 1H5C12 1 11 10 18 10H23V14H18C9 14 9 5 5 5H1ZM1 10H23V14H1ZM1 19H5C9 19 9 10 18 10H23V14H18C11 14 12 23 5 23H1Z";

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
      viewBox="0 0 24 24"
      className={className}
      aria-hidden="true"
    >
      <path fill="currentColor" d={MARK} />
    </svg>
  );
}

// The mark is sized to the wordmark's cap height (about 0.72em of Archivo).
// The type style comes from the parent (`type-heading` in the header, `type-display-xl` in the footer).
export function Logo({
  name,
  className = "",
}: {
  name: string;
  className?: string;
}) {
  return (
    <span className={`inline-flex items-center gap-[0.45em] ${className}`}>
      <svg
        viewBox="0 0 24 24"
        className="h-[0.72em] w-[0.72em] shrink-0"
        aria-hidden="true"
      >
        <path fill="currentColor" d={MARK} />
      </svg>
      <span>{name}</span>
    </span>
  );
}
