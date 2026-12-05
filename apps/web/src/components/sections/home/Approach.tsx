import { approach, type JourneyContent } from "@/content/home";
import { Icon } from "@/components/icons/Icon";
import { Heading } from "@/components/ui/Heading";
import { Section } from "@/components/ui/Section";

/** Four steps on a ruled timeline: one hairline, four ticks, the last one open-ended. */
export function Approach({
  content = approach,
}: {
  content?: JourneyContent;
}) {
  return (
    <Section aria-labelledby="approach-heading">
      <div className="grid-page gap-y-6">
        <Heading id="approach-heading" className="col-span-full md:col-span-7">
          {content.heading}
        </Heading>
        <p className="type-lead measure-lead col-span-full text-ink-muted md:col-span-5 md:col-start-8">
          {content.lead}
        </p>
      </div>

      <ol className="mt-(--stack-heading) grid gap-0 md:grid-cols-4">
        {content.steps.map((step, i) => {
          const last = i === content.steps.length - 1;
          return (
            <li
              key={step.name}
              className="relative grid grid-cols-[24px_1fr] gap-x-4 pb-10 md:block md:pr-8 md:pb-0"
            >
              {/* Timeline: vertical on small screens, horizontal from 900px. */}
              <span
                aria-hidden="true"
                className="relative md:mb-8 md:block md:h-6"
              >
                {/* The final segment stays open to further use. */}
                <span
                  className={`absolute top-0 left-[11px] h-full w-px md:top-[11px] md:left-0 md:h-px md:w-[calc(100%+2rem)] ${
                    last ? "bg-line-soft" : "bg-line"
                  }`}
                />
                <span className="absolute top-0 left-[5px] h-[13px] w-[13px] border border-line bg-paper md:top-[5px] md:left-0" />
              </span>
              <div className="grid content-start gap-3">
                <p className="type-small tabular flex justify-between gap-4 text-ink-muted">
                  <span>{String(i + 1).padStart(2, "0")}</span>
                  <span>{step.length}</span>
                </p>
                <h3 className="type-heading flex items-start gap-3">
                  <Icon name={step.icon} size={32} className="mt-px size-6 shrink-0 md:size-8" />
                  <span>{step.name}</span>
                </h3>
                <p className="type-body max-w-[30ch] text-ink-muted">
                  {step.body}
                </p>
              </div>
            </li>
          );
        })}
      </ol>
    </Section>
  );
}
