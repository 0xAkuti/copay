import { Mark } from "@/components/brand/Logo";
import { Icon } from "@/components/icons/Icon";
import { Heading } from "@/components/ui/Heading";
import { Section } from "@/components/ui/Section";
import "@/styles/cross-network.css";

function PaymentArrow({ children }: { children: string }) {
  return (
    <div className="cross-network-arrow">
      <span className="type-small">{children}</span>
      <svg className="cross-network-arrow-horizontal" viewBox="0 0 120 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true" focusable="false">
        <path d="M4 12H114M107 5 114 12 107 19" />
      </svg>
      <svg className="cross-network-arrow-vertical" viewBox="0 0 24 64" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true" focusable="false">
        <path d="M12 4V58M5 51 12 58 19 51" />
      </svg>
    </div>
  );
}

export function CrossNetworkAccess() {
  return (
    <Section aria-labelledby="cross-network-heading" space="tight">
      <p className="type-small product-section-label text-ink-muted">One gateway / More places to get data</p>
      <div className="grid-page gap-y-6">
        <Heading id="cross-network-heading" className="col-span-full md:col-span-7">
          Pay on Hedera.<br />Reach APIs on Base.
        </Heading>
        <div className="col-span-full md:col-span-5">
          <p className="type-lead text-ink-muted">
            When Base upstreams are enabled, your agent pays CoPay on Hedera.
            CoPay buys the data from selected x402 APIs on Base using its own
            funded wallet.
          </p>
          <p className="type-body mt-4 text-ink-muted">
            Matching requests can share one acquisition. Pool the purchase,
            reuse an eligible response, and let later buyers return credits
            to earlier buyers while rebates apply.
          </p>
        </div>
      </div>
      <figure className="cross-network-figure">
        <p className="type-small text-ink-muted">Supported payment route</p>
        <div className="cross-network-route">
          <div className="cross-network-node">
            <span className="cross-network-node-number type-small" aria-hidden="true">01</span>
            <Icon name="service-custom-software" size={32} />
            <h3 className="type-heading">Your agent</h3>
            <p className="type-small text-ink-muted">Hedera / USDC</p>
          </div>
          <PaymentArrow>Pays CoPay</PaymentArrow>
          <div className="cross-network-node cross-network-copay">
            <span className="cross-network-node-number type-small" aria-hidden="true">02</span>
            <Mark size={36} />
            <h3 className="type-heading">CoPay</h3>
            <p className="type-small">Pool / acquire / share</p>
          </div>
          <PaymentArrow>CoPay pays</PaymentArrow>
          <div className="cross-network-node">
            <span className="cross-network-node-number type-small" aria-hidden="true">03</span>
            <Icon name="service-data-analytics" size={32} />
            <h3 className="type-heading">Selected API</h3>
            <p className="type-small text-ink-muted">Base / USDC</p>
          </div>
        </div>
        <figcaption className="type-body text-ink-muted">
          Two separate payments. CoPay funds the provider purchase from its own
          Base balance and shares the response with eligible buyers.
        </figcaption>
      </figure>
    </Section>
  );
}
