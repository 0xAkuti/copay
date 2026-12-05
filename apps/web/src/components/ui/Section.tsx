import type { ReactNode } from "react";
import { Container } from "./Container";

type Space = "none" | "tight" | "standard" | "grand";

// Space after the section, before the next section's rule. The rhythm
// is uneven on purpose (tight bands, standard sections, grand around the signature).
const SPACE: Record<Space, string> = {
  none: "",
  tight: "pb-(--section-tight)",
  standard: "pb-(--section-standard)",
  grand: "pb-(--section-grand)",
};

type Props = {
  children: ReactNode;
  space?: Space;
  /** Every section opens with a full-width hairline. Turn it off only for the hero. */
  rule?: boolean;
  /** Ink block with paper text (CTA bands). */
  inverted?: boolean;
  id?: string;
  className?: string;
  "aria-labelledby"?: string;
};

export function Section({
  children,
  space = "standard",
  rule = true,
  inverted = false,
  id,
  className = "",
  ...aria
}: Props) {
  return (
    <section
      id={id}
      data-inverted={inverted || undefined}
      className={`${inverted ? "bg-ink text-paper" : ""} ${SPACE[space]} ${className}`}
      {...aria}
    >
      <Container>
        {rule && <Rule className={inverted ? "bg-paper" : ""} />}
        <div className={rule ? "pt-6 md:pt-8" : ""}>{children}</div>
      </Container>
    </section>
  );
}

/** Structural hairline. Draws in from the left when it scrolls into view. */
export function Rule({
  className = "",
  reveal = true,
}: {
  className?: string;
  reveal?: boolean;
}) {
  return (
    <div
      aria-hidden="true"
      data-reveal={reveal ? "rule" : undefined}
      className={`h-px w-full origin-left bg-line ${className}`}
    />
  );
}
