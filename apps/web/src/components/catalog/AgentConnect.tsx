import { Icon } from "@/components/icons/Icon";
import { integrationPrompt } from "@/lib/gateway";
import { useGatewayEnvironment } from "@/lib/gateway-environment";
import { CopyText } from "./CopyText";
import { GATEWAY_ENS, ensVerifyUrl } from "@/lib/gateway-config";
import { ensMcpConfig } from "@/lib/gateway-ens";

export function AgentConnect() {
  const { environment, gateway } = useGatewayEnvironment();
  const prompt = integrationPrompt(undefined, environment);
  const mcpConfig = JSON.stringify({ mcpServers: { copay: { type: "http", url: `${gateway}/mcp` } } }, null, 2);
  const localConfig = ensMcpConfig(environment);
  return <div className="catalog-connect">
    <section className="catalog-connect-brief" aria-labelledby="agent-brief-heading">
      <div>
        <p className="catalog-eyebrow">01 / Give your agent the brief</p>
        <h2 id="agent-brief-heading" className="type-heading">Start with a conversation.</h2>
        <p className="type-body text-ink-muted">Give your AI agent this prompt. It can read CoPay’s skill, discover APIs and help you set the limits for a purchase.</p>
        <a className="catalog-text-link" href={`${gateway}/SKILL.md`}>Read the agent skill <Icon name="arrow-right" /></a>
      </div>
      <div>
        <div className="catalog-code-heading"><span className="type-ui">Agent prompt</span><CopyText text={prompt} label="Copy prompt" /></div>
        <pre className="catalog-code">{prompt}</pre>
      </div>
    </section>
    <section className="catalog-connect-tools" aria-labelledby="agent-tools-heading">
      <p className="catalog-eyebrow">02 / Connect the tools</p>
      <h2 id="agent-tools-heading" className="type-heading">Choose your MCP setup.</h2>
      <div className="catalog-connect-methods">
        <section className="catalog-connect-method" aria-labelledby="agent-remote-heading">
          <div>
            <h3 id="agent-remote-heading" className="type-heading">Connect to the remote server.</h3>
            <p className="type-body text-ink-muted">Add a remote MCP server using Streamable HTTP. Browse the catalog, get quotes and check gateway activity from your AI client.</p>
          </div>
          <div className="catalog-code-heading"><span className="type-ui">MCP configuration</span><CopyText text={mcpConfig} label="Copy config" /></div>
          <pre className="catalog-code">{mcpConfig}</pre>
          <p className="type-small text-ink-muted">Purchases use an x402 payment-capable client. For pooling and credits with local signing, use the copay-mcp package.</p>
          <div className="catalog-links"><a href="https://www.npmjs.com/package/copay-mcp">MCP package <Icon name="external" /></a><a href={`${gateway}/openapi.json`}>API reference <Icon name="external" /></a></div>
        </section>
        <section className="catalog-connect-method" aria-labelledby="agent-ens-heading">
          <div>
            <h3 id="agent-ens-heading" className="type-heading">Connect locally with ENS.</h3>
            <p className="type-body text-ink-muted">Local copay-mcp resolves {GATEWAY_ENS[environment]} to find the gateway and checks payment recipients and pool approvals against its records before signing.</p>
          </div>
          <div className="catalog-code-heading"><span className="type-ui">Local MCP / ENS discovery</span><CopyText text={localConfig} label="Copy ENS config" /></div>
          <pre className="catalog-code">{localConfig}</pre>
          <p className="type-small text-ink-muted">Requires Node.js 22+. Both identities use ENS on Ethereum mainnet. Remove any existing COPAY_URL override to enable ENS checks. Configure your dedicated wallet and spending limits locally before purchases.</p>
          <div className="catalog-links"><a href={ensVerifyUrl(environment)}>Verify {GATEWAY_ENS[environment]} <Icon name="external" /></a></div>
        </section>
      </div>
    </section>
  </div>;
}
