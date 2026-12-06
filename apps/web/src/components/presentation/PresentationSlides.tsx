import { useId, useState, type ReactNode } from "react";
import { Mark } from "@/components/brand/Logo";
import { Icon, type IconName } from "@/components/icons/Icon";
import type { PresentationSlideId } from "@/content/presentation";
import { GATEWAY_ENS } from "@/lib/gateway-config";
import { useGatewayEnvironment } from "@/lib/gateway-environment";
import { DEFAULT_POLICY, EXAMPLE_COST, floorFor, money, quoteGroup, quoteJoin, rebateHorizon } from "@/lib/pricing";
import "@/styles/presentation-slides.css";

const names = ["Chad", "Dave", "Alice"];
const repo = "https://github.com/0xAkuti/copay";

function Slide({ eyebrow, title, children, note, className = "" }: {
  eyebrow: string; title: ReactNode; children: ReactNode; note?: ReactNode; className?: string;
}) {
  return (
    <section className={`presentation-content ${className}`}>
      <header className="presentation-heading">
        <p className="presentation-eyebrow">{eyebrow}</p>
        <h2 className="presentation-title">{title}</h2>
      </header>
      <div className="presentation-main">{children}</div>
      {note && <p className="presentation-note">{note}</p>}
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
      <div className="presentation-pool-hub"><Mark size={44} /><div><strong>CoPay</strong><span>One matching request</span></div></div>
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
          <p className="presentation-eyebrow">Data carpooling for AI agents</p>
          <h2 className="presentation-hero">Split the cost.<br />Share the data.<br />Get credits back.</h2>
          <p className="presentation-lead">Agents buy data together, reuse the response, and share the cost as more buyers join.</p>
        </div>
        <PoolVisual />
      </div>
      <div className="presentation-three-words"><span>Pool the request.</span><span>Share the response.</span><span>Pass back the savings.</span></div>
    </section>
  );
}

function Problem() {
  return (
    <Slide eyebrow="The problem / Repeated demand" title={<>The same question.<br />Paid for again.</>} note="Illustrative matching requests / Reuse depends on the provider’s terms and response eligibility.">
      <div className="presentation-split">
        <div><p className="presentation-lead">Independent agents often need the same market quote, risk report, or search result.</p><p className="presentation-body">Without coordination, each agent can trigger another acquisition of equivalent data.</p><div className="presentation-large-fact"><strong>3 → 1</strong><span>The opportunity / Three matching requests, one shared acquisition.</span></div></div>
        <figure className="presentation-repeat" aria-label="Three separate agents request the same BTC market quote">
          {names.map((name, index) => <div className="presentation-repeat-row" key={name}><span className="presentation-repeat-name">0{index + 1}<strong>{name}</strong></span><code>BTC / USD<br /><span>Same request</span></code><Icon name="arrow-right" /><span className="presentation-repeat-api"><Icon name="service-data-analytics" size={24} />API call</span></div>)}
          <figcaption>Same demand / Separate purchases</figcaption>
        </figure>
      </div>
    </Slide>
  );
}

function Pooling() {
  return (
    <Slide eyebrow="Pooling / Demand comes together" title="Buy the next response together." note="A pending pledge is not a charge. An unfulfilled pledge expires without a purchase.">
      <div className="presentation-split">
        <ol className="presentation-steps">
          {[
            ["Set the limits", "Each agent chooses its spending cap, response age, and maximum wait."],
            ["Find a group", "Matching requests on the same payment rail can pool signed pledges."],
            ["Acquire once", "CoPay buys one response for an affordable group and shares the result."],
          ].map(([title, body], index) => <li key={title}><span>0{index + 1}</span><div><h3>{title}</h3><p>{body}</p></div></li>)}
        </ol>
        <PoolVisual />
      </div>
    </Slide>
  );
}

const routing = [
  ["OWNED", "Read it again", "An eligible response the agent already owns.", "document-check"],
  ["HIT", "Reuse a response", "Join an existing purchase within the budget.", "reuse"],
  ["JOIN", "Wait for a pool", "Pledge when waiting could reduce the cost.", "pool"],
  ["BUY_NOW", "Acquire a response", "Authorize a direct purchase within the cap.", "download"],
] as const;

function Routing() {
  return (
    <Slide eyebrow="How it works / Check before buying" title="One request. Four ways forward." note="Sharing requires the same request key and payment rail, an eligible response, and provider permission.">
      <div className="presentation-routing">
        <div className="presentation-request-card"><Icon name="service-custom-software" size={32} /><h3>The agent’s request</h3><p className="presentation-body">Method / URL / Parameters / Body</p><div className="presentation-request-key"><Icon name="arrow-right" /><code>requestKey</code></div><dl>{[["maxPrice", "What can I spend?"], ["maxWait", "How long can I wait?"], ["maxAge", "How old can the response be?"]].map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl></div>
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
    <Slide eyebrow="Economics / One $0.01 upstream acquisition" title="More agents. A smaller share." note="Example uses CoPay’s default pricing / Includes service fees / Settlement gas and later credits are excluded.">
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
          <p className="presentation-body">{money(quote.costPart)} toward the data.<br />{money(quote.fee)} service fee.</p>
        </div>
        <figure className="presentation-price-chart"><figcaption>Total paid by {agents} {agents === 1 ? "agent" : "agents"}</figcaption><div className="presentation-bar-row"><div><span>Separate purchases through CoPay</span><strong>{money(separate)}</strong></div><div className="presentation-bar-track"><span className="presentation-bar-separate" /></div></div><div className="presentation-bar-row"><div><span>One shared purchase</span><strong>{money(pooled)}</strong></div><div className="presentation-bar-track"><span style={{ width: `${ratio * 100}%` }} /></div></div><div className="presentation-chart-saving"><strong>{Math.round((1 - ratio) * 100)}%</strong><span>less per agent<br />than buying alone through CoPay</span></div></figure>
      </div>
    </Slide>
  );
}

function Rebates() {
  const second = quoteJoin(DEFAULT_POLICY, EXAMPLE_COST, 2);
  const horizon = rebateHorizon(DEFAULT_POLICY, EXAMPLE_COST);
  return (
    <Slide eyebrow="Reuse / One $0.01 response, bought over time" title="The next buyer helps pay it back." note={`Credits reduce acquisition costs; original fees and settlement gas are not rebated. In this example, rebates stop after buyer ${horizon} at a ${money(floorFor(DEFAULT_POLICY, EXAMPLE_COST))} cost-share floor.`}>
      <div className="presentation-split">
        <div><p className="presentation-lead">A response can keep working after its first purchase.</p><p className="presentation-body">When a new buyer lowers the shared acquisition cost, earlier buyers receive the difference as account credits.</p><div className="presentation-credit"><Icon name="credit-back" size={32} /><div><strong>{money(EXAMPLE_COST - second.costPart)}</strong><span>credited to buyer 1 when buyer 2 joins</span></div></div><p className="presentation-caption">Credits can pay for future requests or be withdrawn.</p></div>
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
    <Slide eyebrow="Payment rails / One gateway" title="Pay on Hedera. Reach APIs on Base." note="Base upstreams must be enabled. CoPay pays the provider from its own funded Base wallet; these are separate payments.">
      <div className="presentation-rails">
        <div className="presentation-payment-flow"><div className="presentation-payment-node"><img src="/images/brands/hedera.svg" alt="" width="40" height="40" /><h3>Your agent</h3><span>Hedera / USDC</span></div><RailArrow label="Agent pays" /><div className="presentation-payment-node presentation-payment-copay"><Mark size={44} /><h3>CoPay</h3><span>Pool / Acquire / Share</span></div><RailArrow label="CoPay pays" /><div className="presentation-payment-node"><Icon name="service-data-analytics" size={32} /><h3>Selected API</h3><span>Base / USDC</span></div></div>
        <div className="presentation-rail-details"><div><img src="/images/brands/tachi.svg" alt="" width="36" height="36" /><div><h3>A second buyer rail / Tachi</h3><p>TestUSD (tUSD) payments, with pooled settlement through the Tachi transport.</p></div></div><div><img src="/images/brands/hedera.svg" alt="" width="36" height="36" /><div><h3>A public audit trail / Hedera</h3><p>Gateway ledger batches published to Hedera Consensus Service.</p></div></div></div>
      </div>
    </Slide>
  );
}

function Integration() {
  const { gateway, environment } = useGatewayEnvironment();
  return (
    <Slide eyebrow="Integration / Meet agents where they work" title="A shared purchase is one tool call away." note="Quotes do not pay. Fetches can spend within the agent’s limits. Local MCP runs next to the agent’s wallet.">
      <div className="presentation-integration">
        <div className="presentation-mcp"><div className="presentation-mcp-label"><Icon name="service-custom-software" size={24} /><span>Local MCP / Pools and credits</span></div><h3>copay-mcp</h3><pre><code>npx -y copay-mcp</code></pre><p>Connect Claude, Cursor, or another MCP client.</p><ol>{[["copay_catalog", "Find a resource"], ["copay_quote", "Check the cost"], ["copay_fetch", "Get the data"]].map(([tool, purpose]) => <li key={tool}><code>{tool}</code><span>{purpose}</span></li>)}</ol></div>
        <div className="presentation-integration-options"><div><span className="presentation-eyebrow">Hosted MCP / Streamable HTTP</span><h3>Connect without an install.</h3><code>{gateway}/mcp</code><p>Stateless discovery and x402-paid fetches. The server holds no agent keys.</p></div><div><span className="presentation-eyebrow">SDK / Plain HTTP</span><h3>Find it by name. Check who gets paid.</h3><code>{GATEWAY_ENS[environment]}</code><p>Discover CoPay by ENS name with the SDK or local MCP. Check payment recipients and pool approvals against its records before signing.</p></div></div>
      </div>
    </Slide>
  );
}

function EnsIdentitySlide() {
  const { environment } = useGatewayEnvironment();
  const name = GATEWAY_ENS[environment];
  return <Slide eyebrow="ENSv2 / Ethereum mainnet" title="Discover by name. Verify before paying." note="Both gateway names live on Ethereum mainnet. Service names publish endpoints; payment addresses stay on gateway and pool names.">
    <div className="presentation-integration">
      <div className="presentation-mcp"><div className="presentation-mcp-label"><img src="/images/brands/ens.svg" alt="" width="32" height="32" className="bg-paper p-1" /><span>Ethereum Name Service</span></div><h3 style={{ overflowWrap: "anywhere" }}>{name}</h3><p>One identity for the selected gateway, its endpoints and payment preferences.</p><ol>{[["Discover", "Resolve the gateway endpoint"], ["Verify", "Check payees and pool spenders"], ["Sign", "Authorize only matching payments"]].map(([step, detail]) => <li key={step}><code>{step}</code><span>{detail}</span></li>)}</ol></div>
      <div className="presentation-integration-options"><div><span className="presentation-eyebrow">Mainnet API example</span><h3>Services follow the catalog.</h3><code style={{ overflowWrap: "anywhere", whiteSpace: "normal" }}>coingecko-onchain-pools.services.copayagent.eth</code><p>Signed CCIP-Read records publish each API endpoint and its gateway.</p></div><div><span className="presentation-eyebrow">Provider identities</span><h3>Check the next payment, too.</h3><p>CoPay checks ENS-pinned provider addresses before paying upstream. The owner controls gateway payees; the operator manages a separate provider subtree.</p></div></div>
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
      <div className="presentation-main presentation-split"><div><p className="presentation-eyebrow">Data carpooling for AI agents</p><h2 className="presentation-hero">Give your agents<br />some company.</h2><p className="presentation-lead">Pool the next request. Share the response. Let the next buyer help with the cost.</p></div><div className="presentation-closing-links">{links.map((link) => <a href={link.href} target="_blank" rel="noopener noreferrer" key={link.href}><Icon name={link.icon} size={32} /><span><strong>{link.title}</strong><small>{link.detail}</small></span><Icon name="external" /></a>)}</div></div>
      <p className="presentation-closing-line">One acquisition. More agents moving forward.</p>
    </section>
  );
}

export function PresentationSlide({ id }: { id: PresentationSlideId }) {
  switch (id) {
    case "intro": return <Intro />;
    case "problem": return <Problem />;
    case "pooling": return <Pooling />;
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
