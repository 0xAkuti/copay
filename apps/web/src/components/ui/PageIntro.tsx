import type { ReactNode } from "react";
import { Heading } from "./Heading";
import { Section } from "./Section";

/** Inner-page opener: display heading, lead set on the editorial offset, optional extra row. */
export function PageIntro({
  heading,
  lead,
  children,
}: {
  heading: string;
  lead: ReactNode;
  children?: ReactNode;
}) {
  return (
    <Section aria-labelledby="page-heading" className="pt-6 md:pt-10">
      <div className="grid-page gap-y-8">
        <Heading
          as="h1"
          id="page-heading"
          size="display-l"
          className="col-span-full lg:col-span-10"
        >
          {heading}
        </Heading>
        <p className="type-lead measure-lead col-span-full text-ink-muted md:col-span-6 md:col-start-7">
          {lead}
        </p>
        {children && <div className="col-span-full">{children}</div>}
      </div>
    </Section>
  );
}
