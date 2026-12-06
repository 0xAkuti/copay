// Northfold icon set: 24-unit grid, square caps, miter joins, stroke only.
// Rules: 1.5px stroke, orthogonal and 45° lines only. Add icons in the same geometry.
import type { ReactElement } from "react";

const PATHS = {
  catalog: <path d="M3 3H10V10H3ZM14 3H21V10H14ZM3 14H10V21H3ZM14 14H21V21H14Z" />,
  alert: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v6M12 16.5v.5" />
    </>
  ),
  check: <path d="M5 12l4.5 4.5L19 7" />,
  "arrow-right": <path d="M5 12H19M13 6L19 12L13 18" />,
  "chevron-down": <path d="M6 9l6 6 6-6" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  external: <path d="M10 5H5v14h14v-5M13 5h6v6M19 5l-8 8" />,
  menu: <path d="M4 9h16M4 15h16" />,
  minus: <path d="M5 12h14" />,
  plus: <path d="M12 5v14M5 12h14" />,
  search: (
    <>
      <circle cx="10" cy="10" r="6" />
      <path d="M15 15L21 21" />
    </>
  ),
  "document-check": <path d="M14 3H4V21H20V9L14 3M14 3V9H20M8 15L11 18L16 13" />,
  download: <path d="M12 3V15M8 11L12 15L16 11M4 16V21H20V16" />,
  share: <path d="M3 12H10L17 5H21M10 12L17 19H21M10 12H21M18 2L21 5L18 8M18 16L21 19L18 22" />,
  overlap: (
    <>
      <rect x="3" y="3" width="12" height="12" />
      <rect x="9" y="9" width="12" height="12" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7V12L16 16" />
    </>
  ),
  play: <path d="M7 4.5 20 12 7 19.5Z" fill="currentColor" stroke="none" />,
  pool: <path d="M3 5H7L14 12H21M3 19H7L14 12M3 12H14M18 9L21 12L18 15" />,
  reuse: <path d="M20 9A8 8 0 0 0 6 6L3 9M3 4V9H8M4 15A8 8 0 0 0 18 18L21 15M16 15H21V20" />,
  "credit-back": (
    <>
      <rect x="3" y="10" width="18" height="11" />
      <path d="M3 14H21M7 18H10M18 6H7M10 3L7 6L10 9" />
    </>
  ),
  wallet: (
    <>
      <rect x="3" y="6" width="18" height="15" />
      <path d="M3 6L15 3V6M21 12H14V17H21M17 14.5H18" />
    </>
  ),
  "service-cloud-migration": (
    <>
      <rect x="4" y="15" width="16" height="5" />
      <path d="M12 15V4M8 8l4-4 4 4" />
    </>
  ),
  "service-custom-software": (
    <path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14.5 9.5l-5 5" />
  ),
  "service-cybersecurity": (
    <>
      <rect x="5" y="11" width="14" height="10" />
      <path d="M8 11V7a4 4 0 0 1 4-4a4 4 0 0 1 4 4v4M12 15v2" />
    </>
  ),
  "service-data-analytics": <path d="M3 20h18M7 16v-5M12 16V4M17 16V8" />,
  "service-devops": <path d="M7 7a5 5 0 0 0 0 10l10-10a5 5 0 0 1 0 10z" />,
  "service-ui-ux-design": (
    <>
      <rect x="3" y="4" width="18" height="16" />
      <path d="M3 9h18M9 9v11" />
    </>
  ),
} satisfies Record<string, ReactElement>;

export type IconName = keyof typeof PATHS;

type Props = {
  name: IconName;
  /** Rendered size in px. 20 in UI, 32 in service blocks. */
  size?: 20 | 24 | 32;
  className?: string;
  /** Leave empty for decorative icons; set it when the icon is the only label. */
  label?: string;
};

// Rendered stroke is 1.5px up to 24px and 2px at 32px. The viewBox stays 24 units,
// so the attribute is scaled: strokeWidth = renderedStroke * 24 / size.
function strokeFor(size: number) {
  const rendered = size >= 32 ? 2 : 1.5;
  return (rendered * 24) / size;
}

export function Icon({ name, size = 20, className, label }: Props) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeFor(size)}
      strokeLinecap="square"
      strokeLinejoin="miter"
      className={className}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}
