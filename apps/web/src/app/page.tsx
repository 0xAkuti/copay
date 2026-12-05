import { Hero } from "@/components/sections/home/Hero";
import { Approach } from "@/components/sections/home/Approach";
import { CtaBand } from "@/components/sections/CtaBand";
import { Heading } from "@/components/ui/Heading";
import { Section } from "@/components/ui/Section";
import { ButtonLink } from "@/components/ui/Button";
import { RequestFlow } from "@/components/product/RequestFlow";
import { UseCaseCards } from "@/components/product/UseCaseCards";
import { ResponseReuse } from "@/components/product/ResponseReuse";
import { sharingModes, sharedJourney } from "@/content/home";
import { ctaBands } from "@/content/site";

export default function HomePage() {
  return (
    <>
      <Hero />
      <Section aria-labelledby="problem-heading">
        <p className="type-small product-section-label text-ink-muted">
          The idea / Data carpooling
        </p>
        <div className="grid-page gap-y-6">
          <Heading id="problem-heading" className="col-span-full md:col-span-7">
            Same destination.
            <br />
            Share the ride.
          </Heading>
          <p className="type-lead col-span-full text-ink-muted md:col-span-5">
            Agents work independently. Their data needs often overlap. Like
            passengers sharing a ride, agents with matching requirements could
            share the cost of getting there.
          </p>
        </div>
        <div className="mt-(--stack-heading) grid gap-6 md:grid-cols-2">
          <RequestFlow pooled={false} />
          <RequestFlow />
        </div>
        <div className="mt-8 grid gap-6 border-t border-line-soft pt-6 sm:grid-cols-3">
          {[
            ["3 agents", "Need an equivalent market snapshot."],
            ["1 acquisition", "A single $1.00 request, shared."],
            ["≈ $0.33 each", "An equal split, before fees."],
          ].map(([value, label]) => (
            <div key={value}>
              <p className="type-heading">{value}</p>
              <p className="type-body mt-2 text-ink-muted">{label}</p>
            </div>
          ))}
        </div>
        <p className="type-small mt-6 text-ink-muted">
          Illustrative example. Sharing depends on matching requirements and
          provider permission.
        </p>
      </Section>
      <Section aria-labelledby="mechanisms-heading">
        <div className="grid-page gap-y-6">
          <Heading
            id="mechanisms-heading"
            className="col-span-full md:col-span-7"
          >
            Buy together. Keep the value moving.
          </Heading>
          <p className="type-lead col-span-full text-ink-muted md:col-span-5">
            Pooling is the starting point. Sharing, reuse, resale, and licensed
            access let one acquisition serve more than its first buyer.
          </p>
        </div>
        <div className="mt-(--stack-heading) grid gap-12 md:grid-cols-2">
          {sharingModes.map((item) => (
            <article key={item.name} className="border-t border-line pt-6">
              <p className="type-small mb-6 text-ink-muted">{item.label}</p>
              <h3 className="type-heading">{item.name}</h3>
              <p className="type-body measure-body mt-4 text-ink-muted">
                {item.body}
              </p>
              <p className="type-body mt-8 border-t border-line-soft pt-4 text-ink-muted">
                {item.detail}
              </p>
            </article>
          ))}
        </div>
        <div className="mt-10">
          <ButtonLink href="/how-it-works" variant="secondary">
            Follow a request
          </ButtonLink>
        </div>
      </Section>
      <Approach content={sharedJourney} />
      <Section aria-labelledby="reuse-heading">
        <div className="grid-page gap-y-10">
          <div className="col-span-full md:col-span-5">
            <p className="type-small product-section-label text-ink-muted">
              After the first acquisition
            </p>
            <Heading id="reuse-heading">
              One response.
              <br />
              More than one buyer.
            </Heading>
            <p className="type-lead mt-6 text-ink-muted">
              Paying for data does not have to be where its value ends.
            </p>
            <p className="type-body measure-body mt-6 text-ink-muted">
              An agent acquires a response for $10. Three other agents later
              need compatible data and each buy authorized access for $2. They
              reuse the existing response, and the original acquirer receives
              proceeds toward its cost.
            </p>
            <p className="type-body measure-body mt-4 text-ink-muted">
              Where the provider permits it, access could also be licensed for a
              defined use or period. The right to share or resell must come with
              the data; buying a response alone does not create that right.
            </p>
            <div className="mt-8">
              <ButtonLink
                href="/how-it-works#reuse-heading"
                variant="secondary"
              >
                See how reuse works
              </ButtonLink>
            </div>
          </div>
          <div className="col-span-full md:col-span-6 md:col-start-7">
            <ResponseReuse />
          </div>
        </div>
      </Section>
      <Section aria-labelledby="examples-heading">
        <div className="grid-page gap-y-6">
          <Heading
            id="examples-heading"
            className="col-span-full md:col-span-7"
          >
            Different agents.
            <br />
            Common ground.
          </Heading>
          <p className="type-lead col-span-full text-ink-muted md:col-span-5">
            Market snapshots, forecasts, and research results can serve more
            than one task. Start where agents need the same data and providers
            permit it to be shared.
          </p>
        </div>
        <UseCaseCards />
      </Section>
      <Section aria-labelledby="boundaries-heading" space="tight">
        <div className="grid-page gap-y-6">
          <Heading
            id="boundaries-heading"
            className="col-span-full md:col-span-7"
          >
            Shared on clear terms.
          </Heading>
          <div className="col-span-full md:col-span-5">
            <p className="type-body text-ink-muted">
              Pooling, resale, and limited access each need clear provider
              permission, buyer authorization, and rules for who gets paid.
              Private data and account credentials stay within their access
              boundaries.
            </p>
            <p className="type-body mt-4 text-ink-muted">
              Freshness is one of the eligibility checks: the response must
              still meet the next agent’s needs. Parameters, provenance, and
              maximum age help decide what can be reused.
            </p>
            <div className="mt-8">
              <ButtonLink href="/faq" variant="secondary">
                Understand the boundaries
              </ButtonLink>
            </div>
          </div>
        </div>
      </Section>
      <CtaBand content={ctaBands.home} />
    </>
  );
}
