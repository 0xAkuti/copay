import { faqGroups, faqPage } from "@/content/faq";
import { ctaBands } from "@/content/site";
import { CtaBand } from "@/components/sections/CtaBand";
import { Accordion } from "@/components/ui/Accordion";
import { Heading } from "@/components/ui/Heading";
import { PageIntro } from "@/components/ui/PageIntro";
import { Section } from "@/components/ui/Section";

export default function FaqPage() {
  return (
    <>
      <PageIntro heading={faqPage.heading} lead={faqPage.lead} />
      {faqGroups.map((group, i) => {
        const id = `faq-${group.title.toLowerCase()}`;
        return (
          <Section
            key={group.title}
            aria-labelledby={id}
            space={i === faqGroups.length - 1 ? "standard" : "tight"}
          >
            <div className="grid-page gap-y-6">
              <Heading
                id={id}
                size="heading"
                className="col-span-full md:col-span-4"
              >
                {group.title}
              </Heading>
              <div className="col-span-full md:col-span-8 md:col-start-5">
                <Accordion items={group.items} />
              </div>
            </div>
          </Section>
        );
      })}
      <CtaBand content={ctaBands.faq} />
    </>
  );
}
