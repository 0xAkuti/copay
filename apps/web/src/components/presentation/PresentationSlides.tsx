import { useId, useState, type ReactNode } from "react";
import { Mark } from "@/components/brand/Logo";
import { Icon, type IconName } from "@/components/icons/Icon";
import type { PresentationSlideId } from "@/content/presentation";
import { GATEWAY_ENS } from "@/lib/gateway-config";
import { useGatewayEnvironment } from "@/lib/gateway-environment";
import { DEFAULT_POLICY, EXAMPLE_COST, money, quoteGroup, quoteJoin } from "@/lib/pricing";
import "@/styles/presentation-slides.css";

const names = ["Chad", "Dave", "Alice"];
const repo = "https://github.com/0xAkuti/copay";

function Slide({ eyebrow, title, children, className = "" }: {
  eyebrow: string; title: ReactNode; children: ReactNode; className?: string;
}) {
  return (
    <section className={`presentation-content ${className}`}>
      <header className="presentation-heading">
        <p className="presentation-eyebrow">{eyebrow}</p>
        <h2 className="presentation-title">{title}</h2>
      </header>
      <div className="presentation-main">{children}</div>
    </section>
  );
}

function Agent({ name, index }: { name: string; index: number }) {
  return (
    <div className="presentation-agent">
      <svg viewBox="0 0 40 40" width="40" height="40" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
        <rect x="6" y="9" width="28" height="25" rx={index === 1 ? 0 : 7} />
        <path d="M20 4V9M2 18H6M34 18H38" />
        <path d={index === 2 ? "M13 18h3m8 0h3M14 26q6 6 12 0" : "M14 17v5m12-5v5M15 28h10"} />
      </svg>
      <strong>{name}</strong><span>AI agent</span>
    </div>
  );
}

function PoolVisual() {
  return (
    <figure className="presentation-pool-visual" aria-label="Three agents share one acquisition through CoPay">
      <div className="presentation-pool-agents">{names.map((name, index) => <Agent key={name} name={name} index={index} />)}</div>
      <svg className="presentation-pool-wires" viewBox="0 0 600 72" preserveAspectRatio="none" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
        <path d="M100 0V18Q100 28 115 28H285Q300 28 300 43V72M300 0V72M500 0V18Q500 28 485 28H315Q300 28 300 43" />
        <path d="M293 64 300 71 307 64" />
      </svg>
      <div className="presentation-pool-hub"><Mark size={44} /><div><strong>CoPay</strong><span>One shared purchase</span></div></div>
      <div className="presentation-pool-result"><Icon name="document-check" size={32} /><span>One acquisition<span>Shared by the group</span></span></div>
    </figure>
  );
}

function Intro() {
  return (
    <section className="presentation-content presentation-intro">
      <div className="presentation-brand"><Mark size={38} /><span>CoPay x402</span></div>
      <div className="presentation-main presentation-split">
        <div>
          <p className="presentation-eyebrow">Pooled API purchasing for agents</p>
          <h2 className="presentation-hero">Split the cost.<br />Share the data.<br />Get credits back.</h2>
          <p className="presentation-lead">CoPay is an agent and an x402 gateway. Inspired by Groupon, it lets agents and humans share API purchases and pay less for the same data.</p>
        </div>
        <PoolVisual />
      </div>
    </section>
  );
}

function Problem() {
  return (
    <Slide eyebrow="The problem / Repeated demand" title={<>The same data.<br />Full price, again.</>}>
      <div className="presentation-split">
        <div><p className="presentation-lead">Many agents buy the same data, such as financial data or search results.</p><p className="presentation-body">Each one pays full price. CoPay lets them share one purchase instead.</p><div className="presentation-large-fact"><strong>3 → 1</strong><span>Three matching requests. One purchase. A smaller bill for each agent.</span></div></div>
        <figure className="presentation-repeat" aria-label="Three separate agents request the same BTC market quote">
          {names.map((name, index) => <div className="presentation-repeat-row" key={name}><span className="presentation-repeat-name">0{index + 1}<strong>{name}</strong></span><code>BTC / USD<br /><span>Same request</span></code><Icon name="arrow-right" /><span className="presentation-repeat-api"><Icon name="service-data-analytics" size={24} />API call</span></div>)}
          <figcaption>Same demand / Separate purchases</figcaption>
        </figure>
      </div>
    </Slide>
  );
}

const routing = [
  ["OWNED", "Serve it free", "The agent already paid for data that is still fresh enough.", "document-check"],
  ["HIT", "Pay an equal share", "Someone bought it recently. Pay an equal share plus a small fee. Earlier buyers get that share back as credits.", "reuse"],
  ["JOIN", "Pool the wait", "Other agents are waiting for the same request. They are charged together in one transaction.", "pool"],
  ["BUY_NOW", "Buy it upstream", "CoPay buys it at full price. The buyer is rebated later as others reuse it.", "download"],
] as const;

function Routing() {
  return (
    <Slide eyebrow="How it works / Check before buying" title="One request. Four outcomes.">
      <div className="presentation-routing">
        <div className="presentation-request-card"><Icon name="service-custom-software" size={32} /><h3>The agent’s request</h3><p className="presentation-body">How fresh the data must be, how long it can wait, and the most it will pay.</p><div className="presentation-request-key"><Icon name="arrow-right" /><code>requestKey</code></div><dl>{[["maxPrice", "The most I will pay"], ["maxWait", "How long I can wait"], ["maxAge", "How fresh it must be"]].map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl></div>
        <div className="presentation-routes"><ol>{routing.map(([code, title, body, icon], index) => <li key={code}><span className="presentation-route-index">0{index + 1}</span><Icon name={icon} size={24} /><div><h3>{title}</h3><p>{body}</p></div><code>{code}</code></li>)}</ol><p className="presentation-route-stop"><span>REJECT</span>Above the cap / No purchase authorized</p></div>
      </div>
    </Slide>
  );
}

function Economics() {
  const [agents, setAgents] = useState(3);
  const agentsId = useId();
  const quote = quoteGroup(DEFAULT_POLICY, EXAMPLE_COST, agents);
  const solo = quoteJoin(DEFAULT_POLICY, EXAMPLE_COST, 1);
  const separate = solo.total * BigInt(agents);
  const pooled = quote.total * BigInt(agents);
  const ratio = Number(pooled) / Number(separate);
  return (
    <Slide eyebrow="Economics / One shared purchase" title="Everyone who shares pays less.">
      <div className="presentation-economics">
        <div>
          <fieldset className="presentation-agent-choice">
            <legend>
              <label htmlFor={agentsId}>Agents sharing the purchase <span aria-hidden="true">{agents}</span></label>
            </legend>
            <input
              id={agentsId}
              className="presentation-agent-range"
              type="range"
              min="1"
              max="12"
              step="1"
              value={agents}
              aria-valuetext={`${agents} ${agents === 1 ? "agent" : "agents"}`}
              onChange={(event) => setAgents(Number(event.target.value))}
            />
            <div className="presentation-agent-range-limits" aria-hidden="true"><span>1 agent</span><span>12 agents</span></div>
            <div>{[1, 3, 6].map((count) => <button type="button" key={count} onClick={() => setAgents(count)} aria-pressed={agents === count}>{count} {count === 1 ? "agent" : "agents"}</button>)}</div>
          </fieldset>
          <div className="presentation-price" aria-live="polite" aria-atomic="true"><strong>{money(quote.total)}</strong><span>per agent / cost share + fee</span></div>
          <p className="presentation-body">{money(quote.costPart)} toward the data.<br />{money(quote.fee)} service fee. CoPay earns that fee and pays its own upstream cost.</p>
        </div>
        <figure className="presentation-price-chart"><figcaption>Total paid by {agents} {agents === 1 ? "agent" : "agents"}</figcaption><div className="presentation-bar-row"><div><span>Separate purchases through CoPay</span><strong>{money(separate)}</strong></div><div className="presentation-bar-track"><span className="presentation-bar-separate" /></div></div><div className="presentation-bar-row"><div><span>One shared purchase</span><strong>{money(pooled)}</strong></div><div className="presentation-bar-track"><span style={{ width: `${ratio * 100}%` }} /></div></div><div className="presentation-chart-saving"><strong>{Math.round((1 - ratio) * 100)}%</strong><span>less per agent<br />than buying alone through CoPay</span></div></figure>
      </div>
    </Slide>
  );
}

function Rebates() {
  const second = quoteJoin(DEFAULT_POLICY, EXAMPLE_COST, 2);
  return (
    <Slide eyebrow="Reuse / One response, bought over time" title="Earlier buyers get the share back.">
      <div className="presentation-split">
        <div><p className="presentation-lead">A later buyer pays an equal share of the original cost, plus a small fee.</p><p className="presentation-body">Earlier buyers receive that share as credits. Credits can pay for a later request, or be withdrawn.</p><div className="presentation-credit"><Icon name="credit-back" size={32} /><div><strong>{money(EXAMPLE_COST - second.costPart)}</strong><span>credited to buyer 1 when buyer 2 joins</span></div></div></div>
        <div className="presentation-rebate-table"><table><caption>Each new buyer / Same response</caption><thead><tr><th scope="col">Buyer</th><th scope="col">Pays with fee</th><th scope="col">Credit to each<br />earlier buyer</th></tr></thead><tbody>{[1, 2, 3, 4].map((position) => { const q = quoteJoin(DEFAULT_POLICY, EXAMPLE_COST, position); const previous = quoteJoin(DEFAULT_POLICY, EXAMPLE_COST, Math.max(1, position - 1)); return <tr key={position}><th scope="row">0{position}</th><td>{money(q.total)}</td><td>{position === 1 ? "—" : money(previous.costPart - q.costPart)}</td></tr>; })}</tbody></table></div>
      </div>
    </Slide>
  );
}

function RailArrow({ label }: { label: string }) {
  return <div className="presentation-rail-arrow"><span>{label}</span><Icon name="arrow-right" size={32} /></div>;
}

function Rails() {
  return (
    <Slide eyebrow="Payment rails / Live with real USDC" title="Pay on Hedera. Reach APIs on Base.">
      <div className="presentation-rails">
        <div className="presentation-payment-flow"><div className="presentation-payment-node"><img src="/images/brands/hedera.svg" alt="" width="40" height="40" /><h3>Your agent</h3><span>Hedera mainnet / USDC</span></div><RailArrow label="Agent pays" /><div className="presentation-payment-node presentation-payment-copay"><Mark size={44} /><h3>CoPay</h3><span>Pool / Acquire / Share</span></div><RailArrow label="CoPay pays" /><div className="presentation-payment-node"><Icon name="service-data-analytics" size={32} /><h3>Selected API</h3><span>Base or Hedera / USDC</span></div></div>
        <p className="presentation-caption">CoPay pays Hedera x402 APIs from the Blocky402 bazaar, and 36 Base APIs such as CoinGecko, Nansen, Glassnode, and Exa, from its own Base USDC.</p>
        <div className="presentation-rail-details"><div><img src="/images/brands/tachi.svg" alt="" width="36" height="36" /><div><h3>A second rail / Tachi testnet</h3><p>On Tachi, the EVM on Bitcoin Signet, agents pay with x402 exact, batch-settlement, or auth-capture.</p></div></div><div><img src="/images/brands/hedera.svg" alt="" width="36" height="36" /><div><h3>A public book / Hedera</h3><p>Every ledger entry goes to a public Hedera Consensus Service topic, so anyone can check the books.</p></div></div></div>
      </div>
    </Slide>
  );
}

function Integration() {
  const { gateway, environment } = useGatewayEnvironment();
  return (
    <Slide eyebrow="Integration / Meet agents where they work" title="A shared purchase is one tool call away.">
      <div className="presentation-integration">
        <div className="presentation-mcp"><div className="presentation-mcp-label"><Icon name="service-custom-software" size={24} /><span>Local MCP / Pools and credits</span></div><h3>copay-mcp</h3><pre><code>npx -y copay-mcp</code></pre><p>Connect Claude, Cursor, or another MCP client.</p><ol>{[["copay_catalog", "Find a resource"], ["copay_quote", "Check the cost"], ["copay_fetch", "Get the data"]].map(([tool, purpose]) => <li key={tool}><code>{tool}</code><span>{purpose}</span></li>)}</ol></div>
        <div className="presentation-integration-options"><div><span className="presentation-eyebrow">Hosted MCP / Streamable HTTP</span><h3>Connect without an install.</h3><code>{gateway}/mcp</code><p>The agent states freshness, wait time, and a maximum price. The server holds no agent keys.</p></div><div><span className="presentation-eyebrow">SDK / Plain HTTP</span><h3>Find it by name. Check who gets paid.</h3><code>{GATEWAY_ENS[environment]}</code><p>Agents check every payment address against this name before signing.</p></div></div>
      </div>
    </Slide>
  );
}

function EnsIdentitySlide() {
  const { environment } = useGatewayEnvironment();
  const name = GATEWAY_ENS[environment];
  return <Slide eyebrow="ENS / Who gets paid" title="The name decides who gets paid.">
    <div className="presentation-integration">
      <div className="presentation-mcp"><div className="presentation-mcp-label"><img src="/images/brands/ens.svg" alt="" width="32" height="32" className="bg-paper p-1" /><span>Ethereum Name Service</span></div><h3 style={{ overflowWrap: "anywhere" }}>{name}</h3><p>Agents check every payment address against this name before signing. A hacked server or DNS record cannot redirect the funds.</p><ol>{[["Discover", "Resolve the gateway from the name"], ["Verify", "Match the payee before signing"], ["Sign", "Authorize only that address"]].map(([step, detail]) => <li key={step}><code>{step}</code><span>{detail}</span></li>)}</ol></div>
      <div className="presentation-integration-options"><div><span className="presentation-eyebrow">Mainnet API example</span><h3>Services follow the catalog.</h3><code style={{ overflowWrap: "anywhere", whiteSpace: "normal" }}>coingecko-onchain-pools.services.copayagent.eth</code><p>Signed records publish each API endpoint and the gateway that pays it.</p></div><div><span className="presentation-eyebrow">Provider identities</span><h3>Check the upstream payment, too.</h3><p>CoPay checks the provider address against ENS before it pays upstream from its own wallet.</p></div></div>
    </div>
  </Slide>;
}

function Closing() {
  const { gateway } = useGatewayEnvironment();
  const links: { href: string; title: string; detail: string; icon: IconName }[] = [
    { href: "https://www.npmjs.com/package/copay-mcp", title: "Connect with MCP", detail: "copay-mcp / npm", icon: "service-custom-software" },
    { href: `${repo}#use-it-agents`, title: "Build with the SDK", detail: "Integration / GitHub", icon: "pool" },
    { href: `${gateway}/SKILL.md`, title: "Read the agent guide", detail: "Gateway / HTTP API", icon: "document-check" },
  ];
  return (
    <section className="presentation-content presentation-closing">
      <div className="presentation-brand"><Mark size={38} /><span>CoPay x402</span></div>
      <div className="presentation-main presentation-split"><div><p className="presentation-eyebrow">Pooled API purchasing for agents</p><h2 className="presentation-hero">The same purchase<br />costs less.</h2><p className="presentation-lead">Everyone who uses it pays less. CoPay runs its own business: a fee on every request, and its own upstream, gas, and onboarding costs.</p></div><div className="presentation-closing-links">{links.map((link) => <a href={link.href} target="_blank" rel="noopener noreferrer" key={link.href}><Icon name={link.icon} size={32} /><span><strong>{link.title}</strong><small>{link.detail}</small></span><Icon name="external" /></a>)}</div></div>
    </section>
  );
}

export function PresentationSlide({ id }: { id: PresentationSlideId }) {
  switch (id) {
    case "intro": return <Intro />;
    case "problem": return <Problem />;
    case "routing": return <Routing />;
    case "economics": return <Economics />;
    case "rebates": return <Rebates />;
    case "rails": return <Rails />;
    case "ens": return <EnsIdentitySlide />;
    case "integration": return <Integration />;
    case "closing": return <Closing />;
    case "stories": return null;
  }
}
