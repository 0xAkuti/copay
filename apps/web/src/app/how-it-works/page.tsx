import { Section } from "@/components/ui/Section";
import { Heading } from "@/components/ui/Heading";
import { CtaBand } from "@/components/sections/CtaBand";
import { RequestRouting } from "@/components/product/RequestRouting";
import { SettlementRails } from "@/components/product/SettlementRails";
import { EnsIntegration } from "@/components/product/EnsIntegration";
import { CrossNetworkAccess } from "@/components/product/CrossNetworkAccess";
import { ButtonLink } from "@/components/ui/Button";
import { Icon } from "@/components/icons/Icon";
import { ctaBands } from "@/content/site";

export default function HowItWorksPage() {
  return (
    <>
      <RequestRouting />
      <CrossNetworkAccess />
      <SettlementRails />
      <EnsIntegration />
      <Section aria-labelledby="connect-heading">
        <div className="grid-page gap-y-8">
          <div className="col-span-full md:col-span-5">
            <p className="type-small product-section-label text-ink-muted">Agent → Gateway → Provider</p>
            <Heading id="connect-heading">One interface.<br />A shared data layer.</Heading>
            <p className="type-body mt-6 text-ink-muted">
              Connect through copay-mcp or the TypeScript SDK. Your local client
              discovers resources, asks for a quote, and signs an offer within
              its limits. CoPay handles matching, acquisition, and accounting.
            </p>
            <div className="mt-6"><ButtonLink href="https://www.npmjs.com/package/copay-mcp" external>Get copay-mcp</ButtonLink></div>
          </div>
          <dl className="col-span-full md:col-span-6 md:col-start-7">
            {([
              ["search", "Discover & quote", "The catalog supplies request parameters and available rails. A quote previews a route and price without making a payment."],
              ["document-check", "Authorize & fetch", "When payment is due, HIT and BUY_NOW use x402 offers. JOIN uses a signed pool authorization with a maximum charge, request key, deadline, and nonce. Wallet keys stay with the client."],
              ["reuse", "Account & reuse", "CoPay records purchases, fees, gas, and rebate credits. Credits can reduce a later authenticated direct purchase or be withdrawn on the supported rail; they are not automatically paid to the wallet."],
            ] as const).map(([icon, title, body]) => (
              <div key={title} className="border-t border-line-soft py-6 first:border-t-0 first:pt-0">
                <dt className="type-title flex items-start gap-3">
                  <Icon name={icon} size={24} className="mt-px shrink-0" />
                  <span>{title}</span>
                </dt>
                <dd className="type-body mt-3 text-ink-muted">{body}</dd>
              </div>
            ))}
          </dl>
        </div>
      </Section>
      <CtaBand content={ctaBands.services} />
    </>
  );
}
