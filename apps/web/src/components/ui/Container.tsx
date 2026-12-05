import type { ComponentPropsWithoutRef } from "react";

/** Max width and page gutter come from the tokens (--max-width, --gutter). Add `grid-page` for the 12/6/4 column grid. */
export function Container({
  className = "",
  ...props
}: ComponentPropsWithoutRef<"div">) {
  return <div className={`container-page ${className}`} {...props} />;
}
