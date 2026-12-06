import { Section } from "@/components/ui/Section";
import { Heading } from "@/components/ui/Heading";
import { ButtonLink } from "@/components/ui/Button";
import { useGatewayEnvironment } from "@/lib/gateway-environment";
import "@/styles/settlement-rails.css";

const repository = "https://github.com/0xAkuti/copay/blob/main";

const rails = [
  {
    name: "Hedera",
    // Official mark: https://brand.hedera.com/_assets/v11/d6c22df467026cc92c5a48eccf8ee56ca009dbcb.svg
    logo: "/images/brands/hedera.svg",
    network: "Mainnet & testnet / USDC",
    description: "Agents pay CoPay in USDC on Hedera through x402. For pooled purchases, CoPay settles the group through a smart contract using USDC’s HTS ERC-20 interface.",
    details: [
      ["Agent payments", "x402 exact payments through the Blocky402 facilitator."],
      ["Pooled settlement", "CoPaySettlement checks each signed authorization and charges the group in one transaction."],
      ["Agent setup", "Pools need a native USDC allowance. Agents pay the onboarding fee on mainnet; CoPay covers it on testnet."],
    ],
    deployment: `${repository}/deployments/hedera-testnet.json`,
    integration: `${repository}/apps/gateway/src/hedera.ts`,
  },
  {
    name: "Tachi",
    // Official mark: https://www.tachibtc.com/favicon.svg
    logo: "/images/brands/tachi.svg",
    network: "Signet testnet / TestUSD",
    description: "Agents pay with tUSD through Tachi’s Bitcoin EVM. A dedicated transport submits contract calls through the Tachi SDK, with CoPay’s relayer paying gas in sats.",
    details: [
      ["Agent payments", "CoPay facilitates x402 exact payments, batch-settlement vouchers and auth-capture holds."],
      ["Pooled settlement", "The same CoPaySettlement contract batches signed pledges through the Tachi transport."],
      ["Agent setup", "A relayed permit approves spending; the test-token faucet funds the demo wallet."],
    ],
    deployment: `${repository}/deployments/tachi-signet.json`,
    integration: `${repository}/packages/rails/src/tachiTransport.ts`,
  },
  {
    name: "ENS",
    // Official symbol: https://ens.domains/brand
    logo: "/images/brands/ens.svg",
    network: "Ethereum mainnet / ENSv2",
    description: "CoPay’s ENS names publish its endpoints and payment addresses. Agents discover the gateway by name and check who they pay before signing.",
    details: [
      ["Gateway discovery", "copayagent.eth serves mainnet; testnet.copayagent.eth serves Hedera testnet and Tachi Signet."],
      ["Payment checks", "ENS-connected clients check payees and pool spenders. CoPay also checks providers with ENS-pinned payees."],
      ["Names for every API", "Each catalog listing has a services subname with signed endpoint records served through CCIP-Read."],
    ],
    deployment: `${repository}/deployments/ens-mainnet.json`,
    integration: `${repository}/sponsors/ens.md`,
  },
] as const;

export function SettlementRails() {
  const { environment } = useGatewayEnvironment();
  const topic = environment === "mainnet" ? "0.0.10979240" : "0.0.11745828";
  return (
    <Section aria-labelledby="settlement-rails-heading" space="tight">
      <p className="type-small product-section-label text-ink-muted">ETHGlobal 2026 / Agentic Markets</p>
      <div className="grid-page gap-y-6">
        <Heading id="settlement-rails-heading" className="col-span-full md:col-span-7">
          Built with Hedera, Tachi and ENS.
        </Heading>
        <p className="type-lead col-span-full text-ink-muted md:col-span-5">
          Hedera and Tachi settle payments. ENS connects names to endpoints and payment addresses.
          Each payment rail keeps its purchases and rebate credits separate.
        </p>
      </div>
      <div className="settlement-rails-grid mt-10">
        {rails.map((rail, index) => (
          <article key={rail.name} className="settlement-rail" aria-labelledby={`rail-${rail.name.toLowerCase()}-heading`}>
            <header>
              <div className="mb-6 flex items-center justify-between gap-4">
                <span className="type-small text-ink-muted">0{index + 1}</span>
                <span className="type-small text-ink-muted">{rail.network}</span>
              </div>
              <div className="settlement-rail-title">
                <img className="settlement-rail-logo" src={rail.logo} alt="" width="44" height="44" loading="lazy" decoding="async" />
                <Heading as="h3" id={`rail-${rail.name.toLowerCase()}-heading`} size="heading" reveal={false}>
                  {rail.name}
                </Heading>
              </div>
            </header>
            <p className="settlement-rail-description type-body text-ink-muted">{rail.description}</p>
            <dl className="settlement-rail-details">
              {rail.details.map(([label, detail]) => (
                <div key={label} className="settlement-rail-detail">
                  <dt className="type-ui">{label}</dt>
                  <dd className="type-body mt-2 text-ink-muted">{detail}</dd>
                </div>
              ))}
            </dl>
            <div className="settlement-rail-actions flex flex-wrap gap-3">
              <ButtonLink href={rail.name === "Hedera" ? `${repository}/deployments/hedera-${environment}.json` : rail.deployment} variant="secondary" external>View deployment</ButtonLink>
              <ButtonLink href={rail.integration} variant="secondary" external>Read integration</ButtonLink>
            </div>
          </article>
        ))}
      </div>
      <div className="mt-12 border-t border-line pt-8">
        <div className="grid-page gap-y-6">
          <div className="col-span-full md:col-span-5">
            <p className="type-small mb-4 text-ink-muted">Hedera Consensus Service / Public audit trail</p>
            <Heading as="h3" size="heading" reveal={false}>Follow the public ledger.</Heading>
            <p className="type-small mt-4 text-ink-muted">HCS topic {topic} / {environment}</p>
          </div>
          <div className="col-span-full md:col-span-6 md:col-start-7">
            <p className="type-body text-ink-muted">
              CoPay publishes ledger batches to Hedera Consensus Service:
              payments, upstream costs, rebates, and withdrawals. The records
              include transaction references where available, so a shared
              purchase can be followed from the gateway’s books to its receipts.
            </p>
            <p className="type-small mt-4 text-ink-muted">
              These are gateway-published records, with consensus timestamps.
              The mirror node exposes the published batches for inspection.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <ButtonLink href={`https://hashscan.io/${environment}/topic/${topic}`} variant="secondary" external>
                View audit topic
              </ButtonLink>
              <ButtonLink href={`https://${environment === "mainnet" ? "mainnet-public" : "testnet"}.mirrornode.hedera.com/api/v1/topics/${topic}/messages`} variant="secondary" external>
                Read mirror messages
              </ButtonLink>
            </div>
          </div>
        </div>
      </div>
    </Section>
  );
}
