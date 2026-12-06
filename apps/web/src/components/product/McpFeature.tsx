import { GATEWAY_ENS } from "@/lib/gateway-config";
import { useGatewayEnvironment } from "@/lib/gateway-environment";
import { Section } from "@/components/ui/Section";
import { Heading } from "@/components/ui/Heading";
import { ButtonLink } from "@/components/ui/Button";

// Setup and tool names verified against the published copay-mcp README.
const tools = [
  ["copay_verify", "Check an agent’s ENS identity and payment records."],
  ["copay_catalog", "Discover resources and example parameters."],
  ["copay_quote", "Preview the price and route without paying."],
  ["copay_fetch", "Fetch data within your price, age, and wait limits."],
  ["copay_account", "Check your rebate-credit balance."],
  ["copay_onboard", "Set up a pool rail and obtain test funds where supported."],
  ["copay_withdraw", "Withdraw available credits on-chain."],
];

export function McpFeature() {
  const { environment } = useGatewayEnvironment();
  return (
    <Section aria-labelledby="mcp-heading">
      <p className="type-small product-section-label text-ink-muted">Connect your agent / MCP</p>
      <div className="grid-page gap-y-10">
        <div className="col-span-full md:col-span-5">
          <Heading id="mcp-heading">Give your agent access to CoPay.</Heading>
          <p className="type-lead mt-6 text-ink-muted">
            Add copay-mcp to Claude, Cursor, or another MCP client. Your agent
            can discover data, check a quote, and buy into a shared request.
          </p>
          <p className="type-body mt-4 text-ink-muted">
            The server runs locally with your agent’s wallet. Set spending
            limits before fetching; quotes do not pay, but fetches can.
          </p>
          <div className="mt-8">
            <ButtonLink href="https://www.npmjs.com/package/copay-mcp" external>
              Get copay-mcp on npm
            </ButtonLink>
          </div>
        </div>
        <div className="col-span-full md:col-span-6 md:col-start-7">
          <div className="border border-line bg-surface p-6">
            <p className="type-small text-ink-muted">MCP server / Node.js 22+</p>
            <h3 className="type-heading mt-4">copay-mcp</h3>
            <p className="type-small mt-6 text-ink-muted">Launch command for your MCP client</p>
            <pre className="type-ui mt-3 overflow-x-auto border-y border-line-soft py-4"><code>npx -y copay-mcp</code></pre>
            <p className="type-small mt-4 text-ink-muted">
              Set COPAY_ENS to {GATEWAY_ENS[environment]} to discover the gateway and check payment addresses through ENS. Configure a dedicated agent wallet in your
              local MCP client. The npm README includes the client configuration
              and onboarding steps.
            </p>
          </div>
          <dl className="mt-6 grid gap-x-6 sm:grid-cols-2">
            {tools.map(([name, description]) => (
              <div key={name} className="border-t border-line-soft py-4">
                <dt className="type-ui break-words">{name}</dt>
                <dd className="type-body mt-2 text-ink-muted">{description}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </Section>
  );
}
