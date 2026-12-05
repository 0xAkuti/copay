import { Section } from "@/components/ui/Section";
import { Heading } from "@/components/ui/Heading";
import { Approach } from "@/components/sections/home/Approach";
import { CtaBand } from "@/components/sections/CtaBand";
import { RequestFlow } from "@/components/product/RequestFlow";
import { ctaBands } from "@/content/site";
import { mechanisms } from "@/content/product";

const stakes = [
  ["One call", "Compatible agents send a single request to the provider."],
  ["Shared price", "Each participant pays a share, not the full cost."],
  ["Still useful", "The next agent who qualifies reuses it instead of starting over."],
] as const;

export default function HowItWorksPage() {
  return (
    <>
      <Section aria-labelledby="page-heading" className="pt-6 md:pt-10">
        <div className="grid-page items-center gap-y-10">
          <div className="col-span-full md:col-span-5">
            <Heading as="h1" id="page-heading" size="display-m">
              Agents share one request for the same data.
            </Heading>
            <dl className="mt-10 grid gap-6 border-t border-line pt-6">
              {stakes.map(([name, body]) => (
                <div key={name}>
                  <dt className="type-heading">{name}</dt>
                  <dd className="type-body mt-2 text-ink-muted">{body}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="col-span-full md:col-span-6 md:col-start-7">
            <RequestFlow />
          </div>
        </div>
      </Section>
      <Approach />
      <Section aria-labelledby="routing-heading">
        <div className="grid-page gap-y-8">
          <Heading id="routing-heading" className="col-span-full md:col-span-6">
            Find the right route
            <br />
            for each request.
          </Heading>
          <p className="type-lead col-span-full text-ink-muted md:col-span-5 md:col-start-8">
            A recent response, an open pool, or a fresh acquisition. The agent’s
            requirements determine which paths are available.
          </p>
        </div>
        <div className="decision-flow mt-(--stack-heading)">
          <div>
            <p className="type-small mb-6 text-ink-muted">
              Eligible response exists
            </p>
            <h3 className="type-heading">Reuse it.</h3>
            <p className="type-body mt-4 text-ink-muted">
              Check age, parameters, provenance, and reuse rights. If it
              qualifies, buy access at the offered price and return the
              response.
            </p>
          </div>
          <div>
            <p className="type-small mb-6 text-ink-muted">
              No response, but time to wait
            </p>
            <h3 className="type-heading">Join a pool.</h3>
            <p className="type-body mt-4 text-ink-muted">
              Find compatible demand. Execute when the agreed participant
              threshold or deadline is reached, within the agent’s budget.
            </p>
          </div>
          <div>
            <p className="type-small mb-6 text-ink-muted">
              No match within the constraints
            </p>
            <h3 className="type-heading">Request fresh.</h3>
            <p className="type-body mt-4 text-ink-muted">
              If authorized and within budget, acquire a new response. Otherwise
              return an unmet request; never silently relax the agent’s limits.
            </p>
          </div>
        </div>
      </Section>
      <Section aria-labelledby="pooling-heading">
        <div className="grid-page gap-y-10">
          <div className="col-span-full md:col-span-5">
            <p className="type-small product-section-label text-ink-muted">
              Request pooling
            </p>
            <Heading id="pooling-heading">{mechanisms[0].name}</Heading>
            <p className="type-body mt-6 text-ink-muted">
              {mechanisms[0].body}
            </p>
            <p className="type-body mt-4 text-ink-muted">
              A pool might wait for three participants or execute at a
              two-minute deadline with the committed participants, provided
              their agreed contribution limits still cover the cost.
            </p>
          </div>
          <div className="col-span-full md:col-span-6 md:col-start-7">
            <RequestFlow />
            <p className="type-small mt-4 text-ink-muted">
              Every participant receives the response. The pool defines cost
              allocation before execution.
            </p>
          </div>
        </div>
      </Section>
      <Section aria-labelledby="reuse-heading">
        <div className="grid-page gap-y-10">
          <div className="col-span-full md:col-span-5">
            <p className="type-small product-section-label text-ink-muted">
              Cached response reuse
            </p>
            <Heading id="reuse-heading">{mechanisms[1].name}</Heading>
            <p className="type-body mt-6 text-ink-muted">
              {mechanisms[1].body}
            </p>
            <p className="type-body mt-4 text-ink-muted">
              The original purchaser or authorized provider receives the
              applicable resale proceeds. Recovery of the original cost depends
              on demand and the agreed settlement rules.
            </p>
          </div>
          <dl className="col-span-full border-t border-line md:col-span-6 md:col-start-7">
            {[
              ["Request", "ETH / USD snapshot"],
              ["Maximum acceptable age", "60 seconds"],
              ["Existing response age", "25 seconds"],
              ["Parameters & access", "Must match"],
              ["Provider permission", "Required"],
              ["Result", "Reuse only if all checks pass"],
            ].map(([key, value]) => (
              <div className="product-meta" key={key}>
                <dt className="type-ui text-ink-muted">{key}</dt>
                <dd className="type-ui">{value}</dd>
              </div>
            ))}
            <div className="type-small pt-4 text-ink-muted">
              Example response check, not live market data.
            </div>
          </dl>
        </div>
      </Section>
      <Section aria-labelledby="foundation-heading">
        <div className="grid-page gap-y-6">
          <Heading
            id="foundation-heading"
            className="col-span-full md:col-span-7"
          >
            Start narrow.
            <br />
            Make every match count.
          </Heading>
          <div className="col-span-full md:col-span-5">
            <p className="type-body text-ink-muted">
              The initial MVP hypothesis focuses on a small set of public-data
              endpoints, strict parameter matching, short-lived caching, and
              simple pool deadlines. Every response needs a timestamp,
              provenance, and clear reuse rules.
            </p>
            <h3 className="type-heading mt-8">Where payments fit</h3>
            <p className="type-body mt-4 text-ink-muted">
              The concept proposes x402 as a possible payment rail for
              contributions, provider payments, and reuse purchases. Matching,
              pooling, eligibility checks, and allocation of proceeds remain the
              marketplace’s own work. This is a proposed integration, not a live
              capability.
            </p>
          </div>
        </div>
      </Section>
      <CtaBand content={ctaBands.services} />
    </>
  );
}
