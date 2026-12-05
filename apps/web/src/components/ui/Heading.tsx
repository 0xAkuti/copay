import type { ReactNode } from "react";

type Size = "display-xl" | "display-l" | "display-m" | "heading";

const SIZE: Record<Size, string> = {
  "display-xl": "type-display-xl",
  "display-l": "type-display-l",
  "display-m": "type-display-m",
  heading: "type-heading",
};

type Props = {
  as?: "h1" | "h2" | "h3" | "p";
  size?: Size;
  /** Line-by-line mask reveal on scroll (headings only, never body copy). */
  reveal?: boolean;
  id?: string;
  className?: string;
  children: ReactNode;
};

export function Heading({
  as: Tag = "h2",
  size = "display-m",
  reveal = true,
  id,
  className = "",
  children,
}: Props) {
  return (
    <Tag
      id={id}
      data-reveal={reveal ? "heading" : undefined}
      className={`${SIZE[size]} text-balance ${className}`}
    >
      {children}
    </Tag>
  );
}
