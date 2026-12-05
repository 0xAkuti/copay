import { Section } from "@/components/ui/Section";
import { Heading } from "@/components/ui/Heading";
import { Approach } from "@/components/sections/home/Approach";
import { CtaBand } from "@/components/sections/CtaBand";
import { RequestFlow } from "@/components/product/RequestFlow";
import { ctaBands } from "@/content/site";
import { mechanisms } from "@/content/product";

const stakes = [
  ["One call", "Compatible agents send a single request to the provider."],
  ["Shared price", "Each buyer pays a cost share plus CoPay’s service fee."],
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
            Already paid for this eligible purchase? Retrieve it again for free.
            Otherwise, CoPay checks for reuse, pooling, or a new acquisition
            within your agent’s limits.
          </p>
        </div>
        <div className="decision-flow mt-(--stack-heading)">
          <div>
            <p className="type-small mb-6 text-ink-muted">
              HIT / Eligible response exists
            </p>
            <h3 className="type-heading">Reuse it.</h3>
            <p className="type-body mt-4 text-ink-muted">
              Match the request key and accepted age. Buy into the existing
              response at its current cost share plus fee. Earlier buyers get
              rebate credits when their shares fall.
            </p>
          </div>
          <div>
            <p className="type-small mb-6 text-ink-muted">
              JOIN / Time to wait
            </p>
            <h3 className="type-heading">Join a pool.</h3>
            <p className="type-body mt-4 text-ink-muted">
              On a supported rail, sign a capped pledge and wait for matching
              requests. CoPay finds a group whose budgets cover the shared price.
              A pledge that expires without a purchase is not charged.
            </p>
          </div>
          <div>
            <p className="type-small mb-6 text-ink-muted">
              BUY_NOW / Acquire now
            </p>
            <h3 className="type-heading">Request fresh.</h3>
            <p className="type-body mt-4 text-ink-muted">
              If no eligible response exists and your agent will not wait,
              acquire a new one within its budget. It can receive credits from
              later reuse. Requests above the spending limit are rejected.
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
              The pool solver selects an affordable group. Execution starts
              when the pool is full or shortly before its earliest deadline.
              CoPay fetches the data first, then settles the participants’
              charges together. An infeasible pool expires uncharged.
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
              CoPay receives the payment and credits earlier consumers when
              the new cost share is lower. Fees are not rebated. The original
              buyer does not set a resale price or receive every later payment.
            </p>
          </div>
          <dl className="col-span-full border-t border-line md:col-span-6 md:col-start-7">
            {[
              ["Request", "ETH / USD snapshot"],
              ["Maximum acceptable age", "60 seconds"],
              ["Existing response age", "25 seconds"],
              ["Request key & payment rail", "Must match"],
              ["Configured reuse window", "Must not be expired"],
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
            Built for agents.
            <br />
            Running on testnets.
          </Heading>
          <div className="col-span-full md:col-span-5">
            <p className="type-body text-ink-muted">
              Connect through x402, the TypeScript SDK, or the copay-mcp
              server. MCP clients can discover resources, request
              quotes, fetch data, inspect credits, and withdraw. Wallet keys
              stay with the local client.
            </p>
            <h3 className="type-heading mt-8">What the current setup supports</h3>
            <p className="type-body mt-4 text-ink-muted">
              Hedera testnet supports USDC purchases, response reuse, and credit
              withdrawals. Tachi Signet also supports pooled settlement using
              TestUSD. Hedera pooling needs a configured settlement contract.
              This website explains those flows; it does not submit paid requests.
            </p>
            <p className="type-body mt-4 text-ink-muted">
              CoPay records purchases, fees, and rebates in its ledger and can
              mirror entries to a public Hedera audit topic. Credits are held
              by CoPay until spent or withdrawn. Provider permission and data
              accuracy still need assessment; the gateway does not verify either.
            </p>
          </div>
        </div>
      </Section>
      <CtaBand content={ctaBands.services} />
    </>
  );
}
