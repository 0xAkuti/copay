import { PageIntro } from "@/components/ui/PageIntro";
import { Section } from "@/components/ui/Section";
import { Heading } from "@/components/ui/Heading";
import { ButtonLink } from "@/components/ui/Button";
import { UseCaseArt } from "@/components/product/UseCaseCards";
import { CtaBand } from "@/components/sections/CtaBand";
import { useCases } from "@/content/product";
import { ctaBands } from "@/content/site";

export default function UseCasesPage() {
  return (
    <>
      <PageIntro
        heading="Different jobs. A shared need for data."
        lead="Public, frequently requested data is a useful place to begin. These hypothetical scenarios show how agents could share acquisitions while keeping their own tasks and decisions independent."
      >
        <nav aria-label="Use case topics" className="mt-6 flex flex-wrap gap-3">
          {useCases.map((item) => (
            <ButtonLink key={item.id} href={`#${item.id}`} variant="secondary">
              {item.category}
            </ButtonLink>
          ))}
        </nav>
      </PageIntro>
      {useCases.map((item) => (
        <Section
          key={item.id}
          id={item.id}
          aria-labelledby={`${item.id}-heading`}
          className="scroll-mt-8"
        >
          <p className="type-small product-section-label text-ink-muted">
            {item.category} / {item.mode}
          </p>
          <div className="grid-page gap-y-10">
            <div className="col-span-full md:col-span-5">
              <Heading id={`${item.id}-heading`}>{item.name}</Heading>
              <p className="type-body mt-6 text-ink-muted">{item.body}</p>
              <h3 className="type-heading mt-10">What needs to line up</h3>
              <p className="type-body mt-4 text-ink-muted">{item.boundary}</p>
            </div>
            <div className="col-span-full md:col-span-6 md:col-start-7">
              <UseCaseArt kind={item.visual} />
              <dl>
                {[
                  ["Example request", item.request],
                  ["Accepted response age", item.age],
                  ["Maximum wait", item.wait],
                ].map(([key, value]) => (
                  <div key={key} className="product-meta">
                    <dt className="type-ui text-ink-muted">{key}</dt>
                    <dd className="type-ui">{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </Section>
      ))}
      <Section aria-labelledby="limits-heading">
        <div className="grid-page gap-y-6">
          <Heading id="limits-heading" className="col-span-full md:col-span-7">
            Some data should
            <br />
            travel alone.
          </Heading>
          <div className="col-span-full md:col-span-5">
            <p className="type-body text-ink-muted">
              Personal records, private analytics, and account-specific
              responses are not candidates for open sharing merely because
              requests look alike. A provider may also prohibit caching or
              redistribution of otherwise public data.
            </p>
            <p className="type-body mt-4 text-ink-muted">
              CoPay works with catalogued endpoints and matching request keys.
              Its catalog heuristics are not proof of reuse rights. These
              examples do not imply a provider partnership or an available
              endpoint; check the catalog and provider terms.
            </p>
            <div className="mt-8">
              <ButtonLink href="/faq" variant="secondary">
                Read the FAQ
              </ButtonLink>
            </div>
          </div>
        </div>
      </Section>
      <CtaBand content={ctaBands.home} />
    </>
  );
}
