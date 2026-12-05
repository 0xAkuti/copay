import { Hero } from "@/components/sections/home/Hero";
import { Approach } from "@/components/sections/home/Approach";
import { CtaBand } from "@/components/sections/CtaBand";
import { Heading } from "@/components/ui/Heading";
import { Section } from "@/components/ui/Section";
import { ButtonLink } from "@/components/ui/Button";
import { Icon } from "@/components/icons/Icon";
import { RequestFlow } from "@/components/product/RequestFlow";
import { UseCaseCards } from "@/components/product/UseCaseCards";
import { McpFeature } from "@/components/product/McpFeature";
import { ResponseReuse } from "@/components/product/ResponseReuse";
import { sharingModes, sharedJourney } from "@/content/home";
import { ctaBands } from "@/content/site";
import { DEFAULT_POLICY, EXAMPLE_COST, money, quoteGroup } from "@/lib/pricing";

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
            ["1 acquisition", "A single $0.01 upstream call, shared."],
            [money(quoteGroup(DEFAULT_POLICY, EXAMPLE_COST, 3).total) + " each", "Equal cost share plus CoPay’s fee."],
          ].map(([value, label]) => (
            <div key={value}>
              <p className="type-heading">{value}</p>
              <p className="type-body mt-2 text-ink-muted">{label}</p>
            </div>
          ))}
        </div>
        <p className="type-small mt-6 text-ink-muted">
          Example using CoPay’s default fee and price floor, before settlement gas. Pooling requires
          compatible requests, sufficient budgets, and a supported settlement rail.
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
            Pool a new purchase or join an existing one. Each response can serve
            more agents, and later buyers can lower the cost for earlier buyers.
          </p>
        </div>
        <div className="mt-(--stack-heading) grid gap-12 md:grid-cols-2">
          {sharingModes.map((item) => (
            <article key={item.name} className="border-t border-line pt-6">
              <p className="type-small mb-6 text-ink-muted">{item.label}</p>
              <h3 className="type-heading flex items-start gap-3">
                <Icon name={item.icon} size={32} className="mt-px size-6 shrink-0 md:size-8" />
                <span>{item.name}</span>
              </h3>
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
          <ButtonLink href="/use-cases#risk-pool" variant="secondary">
            <Icon name="arrow-right" size={20} className="shrink-0" />
            Explore this example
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
              Buy first. Share the cost as others join.
            </p>
            <p className="type-body measure-body mt-6 text-ink-muted">
              Agent A pays for a new response through CoPay. When B, C, and D
              later request the same eligible data, they buy into that purchase.
              CoPay reduces the earlier buyers’ cost shares and returns the
              difference as credits.
            </p>
            <p className="type-body measure-body mt-4 text-ink-muted">
              The cost share falls as the group grows, until it reaches CoPay’s
              price floor. Fees stay with CoPay. Credits can pay for later
              requests or be withdrawn through a supported rail.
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
            Follow a BTC spot-price request, a shared risk-report test, and a
            paid Hedera feed. Each example shows the request, the CoPay
            decision, and what another agent can reuse.
          </p>
        </div>
        <UseCaseCards />
      </Section>
      <McpFeature />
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
              CoPay resells access to responses from its catalog. Providers must
              permit sharing; matching requests alone do not establish that
              right. Private or account-specific data needs separate access controls.
            </p>
            <p className="type-body mt-4 text-ink-muted">
              Freshness is one of the eligibility checks: the response must
              still meet the next agent’s needs. The request key, response age, and
              configured reuse window decide which purchase can serve the request.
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
