import type { CtaBandContent } from "@/content/site";
import { ButtonLink } from "@/components/ui/Button";
import { Heading } from "@/components/ui/Heading";
import { Container } from "@/components/ui/Container";

/** Shared closing band using the existing inverted layout. */
export function CtaBand({ content }: { content: CtaBandContent }) {
  return (
    <section
      data-inverted
      aria-labelledby="cta-heading"
      className="bg-ink text-paper"
    >
      <Container className="grid-page gap-y-8 py-(--section-tight)">
        <Heading
          id="cta-heading"
          size="display-l"
          // 8 columns + text-balance: two even lines on desktop, never colliding with the right block.
          className="col-span-full md:col-span-8"
        >
          {content.heading}
        </Heading>
        <div className="col-span-full grid content-end gap-8 md:col-span-4 md:col-start-9">
          <p className="type-body text-paper">{content.body}</p>
          <div className="flex flex-wrap gap-3">
            <ButtonLink href={content.primary.href}>{content.primary.label}</ButtonLink>
            <ButtonLink href={content.secondary.href} variant="secondary">
              {content.secondary.label}
            </ButtonLink>
          </div>
        </div>
      </Container>
    </section>
  );
}
