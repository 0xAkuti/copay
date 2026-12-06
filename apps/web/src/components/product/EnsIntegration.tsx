import { Section } from "@/components/ui/Section";
import { Heading } from "@/components/ui/Heading";
import { ButtonLink } from "@/components/ui/Button";
import { GATEWAY_ENS, ensProfileUrl, ensVerifyUrl, environmentPath } from "@/lib/gateway-config";
import { useGatewayEnvironment } from "@/lib/gateway-environment";

const steps = [
  ["01", "Find the gateway", "An agent starts with CoPay’s ENS name. Its records publish the gateway endpoint and supported payment rails. Local copay-mcp and the SDK can discover CoPay directly from that name."],
  ["02", "Check who gets paid", "Before signing, ENS-connected clients compare each payment recipient with the name’s address record for that network. Pool approvals are checked against the pool subname. A mismatch stops the signature."],
  ["03", "Discover each API by name", "Every catalog listing has a service name with its endpoint, description and a link back to CoPay. Signed offchain records follow the live catalog without an onchain transaction for every listing."],
] as const;

export function EnsIntegration() {
  const { environment, gateway } = useGatewayEnvironment();
  const name = GATEWAY_ENS[environment];
  return <Section id="ens" aria-labelledby="ens-heading" space="tight">
    <p className="type-small product-section-label text-ink-muted">Ethereum Name Service / Agent identity & discovery</p>
    <div className="grid-page gap-y-6">
      <Heading id="ens-heading" className="col-span-full md:col-span-6">A name to find.<br />Records to check.</Heading>
      <div className="col-span-full md:col-span-5 md:col-start-8">
        <p className="type-lead text-ink-muted">ENS connects an agent’s first lookup to its final payment authorization.</p>
        <p className="type-body mt-4 text-ink-muted">CoPay uses ENSv2 on Ethereum mainnet for both gateway identities. Hedera supports mainnet and testnet payments; Tachi is available on Signet through the testnet gateway.</p>
      </div>
    </div>
    <ol className="mt-10 grid gap-8 md:grid-cols-3">{steps.map(([number, title, description]) => <li key={number} className="border-t border-line pt-6"><p className="type-small text-ink-muted">{number}</p><h3 className="type-heading mt-4">{title}</h3><p className="type-body mt-4 text-ink-muted">{description}</p></li>)}</ol>
    <div className="mt-10 grid gap-8 border border-line-soft bg-surface p-6 md:grid-cols-2">
      <div className="min-w-0">
        <p className="type-small text-ink-muted">Selected gateway / {environment}</p>
        <h3 className="type-heading mt-3 break-words"><a className="link-draw" href={ensProfileUrl(name)} target="_blank" rel="noopener noreferrer">{name}</a></h3>
        <p className="type-body mt-4 text-ink-muted">{gateway.replace("https://", "")}<br />Pool approvals: <span className="break-all">pool.{name}</span></p>
        <div className="mt-6 flex flex-wrap gap-3"><ButtonLink href={ensVerifyUrl(environment)} variant="secondary" external>View ENS verification</ButtonLink><ButtonLink href={environmentPath("/catalog", environment)} variant="secondary">Explore API names</ButtonLink></div>
      </div>
      <div className="min-w-0">
        <p className="type-small text-ink-muted">Mainnet API example / CoinGecko onchain pools</p>
        <p className="type-ui mt-3 break-all"><a className="link-draw" href={ensProfileUrl("coingecko-onchain-pools.services.copayagent.eth")} target="_blank" rel="noopener noreferrer">coingecko-onchain-pools.services.copayagent.eth</a></p>
        <p className="type-body mt-4 text-ink-muted">This service name points to the API listing. Payment addresses stay on the gateway’s name; service names carry no payees.</p>
        <p className="type-body mt-4 text-ink-muted">Providers can also submit their own ENS name. CoPay checks the published endpoint and payee before listing, then checks ENS when paying that provider.</p>
      </div>
    </div>
    <details className="mt-8 border-t border-line-soft pt-6">
      <summary className="type-ui cursor-pointer">Inside the ENS integration</summary>
      <dl className="mt-6 grid gap-6 md:grid-cols-2">
        {[
          ["Endpoint & payment records", "ENSIP-26 publishes agent context and endpoints. ENSIP-31 lists payment preferences. Network address records identify payees and pool spenders."],
          ["Signed API records", "A wildcard CCIP-Read resolver serves service names and accepts answers signed by the gateway operator. Each listing links back to the gateway through copay.gateway."],
          ["Agent identity links", "ENSIP-28 records operating accounts with signed consent. The testnet name also links to ERC-8004 agent #493 on Hedera testnet; the mainnet gateway has no ERC-8004 registration."],
          ["Separate permissions", "The owner controls gateway endpoints and payees. The operator can register provider names in a separate subtree within its gas budget, without permission to change the gateway’s payment records."],
        ].map(([title, body]) => <div key={title}><dt className="type-ui">{title}</dt><dd className="type-body mt-2 text-ink-muted">{body}</dd></div>)}
      </dl>
      <div className="mt-6"><ButtonLink href="https://github.com/0xAkuti/copay/blob/main/sponsors/ens.md" variant="secondary" external>Read the ENS implementation</ButtonLink></div>
    </details>
  </Section>;
}
