import { Section } from "@/components/ui/Section";
import { Heading } from "@/components/ui/Heading";
import { Icon } from "@/components/icons/Icon";
import { PoolCalculator, RebateTable } from "@/components/product/Economics";
import { CtaBand } from "@/components/sections/CtaBand";
import { ctaBands } from "@/content/site";
import { DEFAULT_POLICY, EXAMPLE_COST, money, quoteGroup, quoteJoin } from "@/lib/pricing";

export default function EconomicsPage() {
  const pooled = quoteGroup(DEFAULT_POLICY, EXAMPLE_COST, 3);
  const separate = quoteJoin(DEFAULT_POLICY, EXAMPLE_COST, 1);
  return (
    <>
      <Section aria-labelledby="page-heading">
        <div className="grid-page items-center gap-y-10">
          <div className="col-span-full md:col-span-6">
            <Heading as="h1" id="page-heading" size="display-m">
              One purchase.
              A cost shared by many.
            </Heading>
            <p className="type-body mt-6 max-w-[36rem] text-ink-muted">
              For a $0.01 upstream call, three agents buying together each pay
              {" "}{money(pooled.total)}, including CoPay’s fee and excluding settlement gas. Buying alone
              through CoPay costs {money(separate.total)}.
            </p>
          </div>
          <figure className="col-span-full border border-line-soft bg-surface p-6 md:col-span-5 md:col-start-8">
            <figcaption className="type-ui mb-6">
              3 agents, one $0.01 API call
            </figcaption>
            <div>
              <div className="type-small flex justify-between gap-4">
                <span>Separate purchases with fees</span>
                <span className="tabular">{money(separate.total * 3n)}</span>
              </div>
              <div className="cost-track">
                <div className="cost-bar cost-bar-separate" style={{ width: "100%" }} />
              </div>
            </div>
            <div className="mt-6">
              <div className="type-small flex justify-between gap-4">
                <span>Pooled purchase with fees</span>
                <span className="tabular">{money(pooled.total * 3n)}</span>
              </div>
              <div className="cost-track">
                <div className="cost-bar" style={{ width: `${Number(pooled.total) / Number(separate.total) * 100}%` }} />
              </div>
            </div>
            <p className="type-heading mt-6 tabular">{money(pooled.total)} each</p>
            <p className="type-small mt-2 text-ink-muted">
              Default policy example, excluding settlement gas. Amounts are rounded in micro-USD; this is not a live quote.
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
      <Section aria-labelledby="rebates-heading">
        <div className="grid-page gap-y-10">
          <div className="col-span-full md:col-span-5">
            <Heading id="rebates-heading">
              Later buyers.
              <br />
              Credits for earlier buyers.
            </Heading>
            <p className="type-body mt-6 text-ink-muted">
              A response can attract buyers after its first purchase. Each new
              buyer pays a share of the acquisition cost plus a fee. When that
              share falls, earlier buyers receive the difference as credits.
            </p>
            <p className="type-body mt-4 text-ink-muted">
              The cost-share floor is the higher of {money(DEFAULT_POLICY.priceFloor)} or
              {" "}{(DEFAULT_POLICY.floorBps ?? 0) / 100}% of acquisition cost, capped at that cost.
              Fees are {DEFAULT_POLICY.feeBps / 100}% of the share, with a {money(DEFAULT_POLICY.feeMin)} minimum.
              Rebates reduce acquisition costs; fees and settlement gas are not rebated.
              Once the next share would fall below the floor, further rebates stop.
            </p>
          </div>
          <div className="col-span-full md:col-span-6 md:col-start-7">
            <RebateTable />
          </div>
        </div>
      </Section>
      <Section aria-labelledby="tradeoffs-heading">
        <Heading id="tradeoffs-heading">
          Three things shape the outcome.
        </Heading>
        <div className="mt-(--stack-heading) grid gap-10 md:grid-cols-3">
          {([
            [
              "overlap",
              "Demand overlap",
              "Sharing works when other agents need genuinely equivalent data. More agents alone do not guarantee a match.",
            ],
            [
              "clock",
              "Time & freshness",
              "Waiting can help a pool form. Maximum age determines which existing responses qualify; CoPay does not apply a fixed age-based discount schedule.",
            ],
            [
              "document-check",
              "Terms & settlement",
              "Provider permission, CoPay’s fee and floor, and the available settlement rail determine what can be shared and charged.",
            ],
          ] as const).map(([icon, title, body]) => (
            <article key={title} className="border-t border-line pt-6">
              <h3 className="type-heading flex items-start gap-3">
                <Icon name={icon} size={32} className="mt-px size-6 shrink-0 md:size-8" />
                <span>{title}</span>
              </h3>
              <p className="type-body mt-4 text-ink-muted">{body}</p>
            </article>
          ))}
        </div>
      </Section>
      <CtaBand content={ctaBands.economics} />
    </>
  );
}
