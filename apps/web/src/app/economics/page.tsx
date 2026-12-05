import { Section } from "@/components/ui/Section";
import { Heading } from "@/components/ui/Heading";
import { PoolCalculator, FreshnessChart } from "@/components/product/Economics";
import { CtaBand } from "@/components/sections/CtaBand";
import { ctaBands } from "@/content/site";

export default function EconomicsPage() {
  return (
    <>
      <Section aria-labelledby="page-heading" className="pt-6 md:pt-10">
        <div className="grid-page items-center gap-y-10">
          <div className="col-span-full md:col-span-6">
            <Heading as="h1" id="page-heading" size="display-m">
              A $1 call shared by 3 agents costs $0.33 each.
            </Heading>
            <p className="type-body mt-6 max-w-[36rem] text-ink-muted">
              Three separate calls would cost $3.00. One shared call costs
              $1.00, split equally before fees.
            </p>
          </div>
          <figure className="col-span-full border border-line-soft bg-surface p-6 md:col-span-5 md:col-start-8">
            <figcaption className="type-ui mb-6">
              3 agents, one $1.00 API call
            </figcaption>
            <div>
              <div className="type-small flex justify-between gap-4">
                <span>Separate requests</span>
                <span className="tabular">$3.00</span>
              </div>
              <div className="cost-track">
                <div className="cost-bar cost-bar-separate" style={{ width: "100%" }} />
              </div>
            </div>
            <div className="mt-6">
              <div className="type-small flex justify-between gap-4">
                <span>One shared request</span>
                <span className="tabular">$1.00</span>
              </div>
              <div className="cost-track">
                <div className="cost-bar" style={{ width: "33%" }} />
              </div>
            </div>
            <p className="type-heading mt-6 tabular">$0.33 each</p>
            <p className="type-small mt-2 text-ink-muted">
              Example only. Fees and provider terms change the amount.
            </p>
          </figure>
        </div>
      </Section>
      <Section aria-labelledby="calculator-heading">
        <div className="grid-page mb-(--stack-heading) gap-y-6">
          <Heading
            id="calculator-heading"
            className="col-span-full md:col-span-7"
          >
            More agents.
            <br />A smaller share.
          </Heading>
          <p className="type-lead col-span-full text-ink-muted md:col-span-5">
            Change the pool size and acquisition cost to compare separate
            requests with one shared request.
          </p>
        </div>
        <PoolCalculator />
      </Section>
      <Section aria-labelledby="age-heading">
        <div className="grid-page gap-y-10">
          <div className="col-span-full md:col-span-5">
            <Heading id="age-heading">
              Pay for the freshness
              <br />
              you actually need.
            </Heading>
            <p className="type-body mt-6 text-ink-muted">
              An agent monitoring a fast-moving signal may need a fresh
              acquisition. A background research task may accept an older
              response. Maximum-age requirements create room for different
              prices.
            </p>
            <p className="type-body mt-4 text-ink-muted">
              These example reuse prices are a separate mechanism from the
              equal-split pooling calculator above. They are not automatically
              combined.
            </p>
          </div>
          <div className="col-span-full md:col-span-6 md:col-start-7">
            <FreshnessChart />
          </div>
        </div>
      </Section>
      <Section aria-labelledby="tradeoffs-heading">
        <Heading id="tradeoffs-heading">
          Three things shape the outcome.
        </Heading>
        <div className="mt-(--stack-heading) grid gap-10 md:grid-cols-3">
          {[
            [
              "Demand overlap",
              "Sharing works when other agents need genuinely equivalent data. More agents alone do not guarantee a match.",
            ],
            [
              "Time & freshness",
              "Waiting can help a pool form. Accepting older data can unlock reuse. The agent decides both limits.",
            ],
            [
              "Terms & settlement",
              "Provider permission, marketplace fees, cost allocation, and resale shares determine what each participant pays or receives.",
            ],
          ].map(([title, body]) => (
            <article key={title} className="border-t border-line pt-6">
              <h3 className="type-heading">{title}</h3>
              <p className="type-body mt-4 text-ink-muted">{body}</p>
            </article>
          ))}
        </div>
      </Section>
      <CtaBand content={ctaBands.services} />
    </>
  );
}
