import { Icon } from "@/components/icons/Icon";
import { integrationPrompt } from "@/lib/gateway";
import { useGatewayEnvironment } from "@/lib/gateway-environment";
import { CopyText } from "./CopyText";

export function AgentConnect() {
  const { environment, gateway } = useGatewayEnvironment();
  const prompt = integrationPrompt(undefined, environment);
  const mcpConfig = JSON.stringify({ mcpServers: { copay: { type: "http", url: `${gateway}/mcp` } } }, null, 2);
  return <div className="catalog-connect">
    <div>
      <p className="catalog-eyebrow">01 / Give your agent the brief</p>
      <h2 className="type-heading">Start with a conversation.</h2>
      <p className="type-body text-ink-muted">Give your AI agent this prompt. It can read CoPay’s skill, discover APIs and help you set the limits for a purchase.</p>
      <div className="catalog-code-heading"><span className="type-ui">Agent prompt</span><CopyText text={prompt} label="Copy prompt" /></div>
      <pre className="catalog-code">{prompt}</pre>
      <a className="catalog-text-link" href={`${gateway}/SKILL.md`}>Read the agent skill <Icon name="arrow-right" /></a>
    </div>
    <div>
      <p className="catalog-eyebrow">02 / Connect the tools</p>
      <h2 className="type-heading">Add CoPay to your MCP client.</h2>
      <p className="type-body text-ink-muted">Add a remote MCP server using Streamable HTTP. Browse the catalog, get quotes and check gateway activity from your AI client.</p>
      <div className="catalog-code-heading"><span className="type-ui">MCP configuration</span><CopyText text={mcpConfig} label="Copy config" /></div>
      <pre className="catalog-code">{mcpConfig}</pre>
      <p className="type-small text-ink-muted">Purchases use an x402 payment-capable client. For pooling and credits with local signing, use the copay-mcp package.</p>
      <div className="catalog-links"><a href="https://www.npmjs.com/package/copay-mcp">MCP package <Icon name="external" /></a><a href={`${gateway}/openapi.json`}>API reference <Icon name="external" /></a></div>
    </div>
  </div>;
}
