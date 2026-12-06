import { useEffect, useRef, useState, type FormEvent } from "react";
import { Icon } from "@/components/icons/Icon";
import { dollars, duration, gatewayJson, integrationPrompt, isRecord, providerHost, railName, resourceUrl, type CatalogResource } from "@/lib/gateway";
import { useGatewayEnvironment } from "@/lib/gateway-environment";
import { providerNetwork } from "@/lib/provider-network";
import { ChoiceField } from "./ChoiceField";
import { CopyText } from "./CopyText";
import { NetworkMark, PaymentRouteBadge } from "./PaymentRouteBadge";
import { ResourceEns } from "./EnsIdentity";
import { useGatewayEns } from "./GatewayEnsProvider";

type RailQuote = { rail: string; decision: string; explain?: string; due?: string; quote?: { total?: string }; reason?: string };

function LiveQuote({ resource }: { resource: CatalogResource }) {
  const { environment } = useGatewayEnvironment();
  const provider = providerNetwork(resource);
  const [query, setQuery] = useState(JSON.stringify(resource.example.query ?? {}, null, 2));
  const [age, setAge] = useState(String(resource.defaultMaxAgeSeconds));
  const [wait, setWait] = useState("0");
  const [cap, setCap] = useState(resource.buyNowPriceUsd);
  const [quotes, setQuotes] = useState<RailQuote[] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    request.current?.abort();
    setLoading(false); setQuotes(null); setError("");
    return () => request.current?.abort();
  }, [environment]);
  function invalidate() { request.current?.abort(); setLoading(false); setQuotes(null); setError(""); }
  async function quote(event: FormEvent) {
    event.preventDefault();
    request.current?.abort();
    const controller = new AbortController(); request.current = controller;
    setLoading(true); setError(""); setQuotes(null);
    try {
      const params: unknown = JSON.parse(query);
      if (!isRecord(params) || !Object.values(params).every(v => ["string", "number", "boolean"].includes(typeof v))) throw new Error("Use a JSON object with simple query values.");
      if (Object.keys(params).some(k => k.startsWith("copay_"))) throw new Error("Set CoPay limits in the fields below, separate from the API parameters.");
      const search = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
      search.set("copay_max_age", age); search.set("copay_max_wait", wait); search.set("copay_max_price", cap);
      const result = await gatewayJson(`/v1/quote/${encodeURIComponent(resource.id)}?${search}`, { signal: controller.signal }, environment);
      if (!isRecord(result) || !Array.isArray(result.rails) || !result.rails.length || !result.rails.every(r => isRecord(r) && typeof r.rail === "string" && typeof r.decision === "string")) throw new Error("No payment routes were returned for this request.");
      if (!controller.signal.aborted) setQuotes(result.rails as RailQuote[]);
    } catch (e) { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "The quote could not be loaded."); }
    finally { if (!controller.signal.aborted) setLoading(false); }
  }
  return <form className="catalog-quote" onSubmit={quote} onChange={invalidate}>
    <h3 className="type-heading">Preview your request.</h3>
    <p className="type-small text-ink-muted">Get a current route and price from the gateway. Quotes are free and do not make a purchase.</p>
    <label className="catalog-field">Query parameters / JSON<textarea rows={4} value={query} onChange={e => setQuery(e.target.value)} spellCheck={false} /></label>
    <div className="catalog-form-grid">
      <label className="catalog-field">Maximum age / seconds<input type="number" min="0" max={resource.ttlSeconds} step="1" required value={age} onChange={e => setAge(e.target.value)} /></label>
      <ChoiceField label="Wait for a pool" value={wait} options={[{ value: "0", label: "Buy now" }, { value: "15", label: "Up to 15 seconds" }, { value: "30", label: "Up to 30 seconds" }, { value: "60", label: "Up to 60 seconds" }]} onChange={(next) => { setWait(next); invalidate(); }} />
      <label className="catalog-field">Spending cap / USD<input type="number" min="0" step="0.000001" required value={cap} onChange={e => setCap(e.target.value)} /></label>
    </div>
    <button className="btn btn-primary type-ui" type="submit" disabled={loading}>{loading ? "Getting quote…" : "Get live quote"}</button>
    {error && <p className="catalog-feedback" role="alert">{error}</p>}
    <div aria-live="polite">{quotes?.map(q => {
      const micros = q.due ?? q.quote?.total;
      const buyerNetwork = q.rail.startsWith("hedera") ? "hedera" : q.rail.startsWith("tachi") ? "tachi" : "unknown";
      const reusesResponse = q.decision === "HIT" || q.decision === "OWNED";
      const acquiresResponse = q.decision === "BUY_NOW" || q.decision === "JOIN";
      return <div className="catalog-quote-result" key={q.rail}>
        <div><strong>{railName(q.rail)}</strong><span>{q.decision.replaceAll("_", " ")}</span><strong>{micros !== undefined ? dollars(Number(micros) / 1_000_000) : q.decision === "OWNED" ? dollars(0) : "No offer"}</strong></div>
        <p className="type-small">{q.explain ?? q.reason}</p>
        {q.decision !== "REJECT" && <p className="catalog-quote-payment-route">
          <span className="catalog-quote-route-endpoint"><NetworkMark network={buyerNetwork} /><span>{q.decision === "OWNED" ? "No new payment" : "You pay CoPay"} / {railName(q.rail)}</span></span>
          {acquiresResponse && provider && provider.key !== "unknown" && <>
            <Icon name="arrow-right" size={20} className="catalog-quote-route-arrow" />
            <span className="catalog-quote-route-endpoint"><NetworkMark network={provider.key} /><span>CoPay pays provider / {provider.label}</span></span>
          </>}
        </p>}
        {reusesResponse && <p className="type-small text-ink-muted">Reuses an existing response. No new provider purchase.</p>}
        {acquiresResponse && provider && provider.key !== "unknown" && <p className="type-small text-ink-muted">These are separate payments. CoPay pays the provider only if a new response is acquired.</p>}
      </div>;
    })}</div>
  </form>;
}

export function ResourceDetails({ resource, onClose }: { resource: CatalogResource; onClose: () => void }) {
  const { environment } = useGatewayEnvironment();
  const { report } = useGatewayEns();
  const provider = providerNetwork(resource);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  const serviceName = report?.services.find(service => service.resource === resource.id)?.name;
  const prompt = `${integrationPrompt(resource, environment)}${serviceName ? `\nThis API’s service name is ${serviceName}. Resolve its agent-endpoint[x402] and copay.gateway records for discovery; payment addresses are on the gateway name.` : ""}`;
  const request = `${resource.method} ${resourceUrl(resource, resource.example.query, environment)}${resource.example.body !== undefined ? `\nContent-Type: application/json\n\n${JSON.stringify(resource.example.body, null, 2)}` : ""}`;
  return <dialog ref={dialog} onClose={onClose} className="catalog-dialog" data-lenis-prevent aria-labelledby="resource-title">
    <div className="catalog-dialog-bar"><span className="type-small">API details / {resource.method}</span><button type="button" className="catalog-small-button" onClick={() => dialog.current?.close()} aria-label="Close API details"><Icon name="close" /> Close</button></div>
    <div className="catalog-dialog-content">
      <p className="catalog-eyebrow">{providerHost(resource.upstream)}</p>
      <h2 id="resource-title" className="type-display-m">{resource.title}</h2>
      <p className="type-body text-ink-muted">{resource.description}</p>
      <p className="catalog-quote-payment-route">
        <span>You pay CoPay on</span>
        <span className="catalog-quote-route-endpoint"><NetworkMark network="hedera" /><span>Hedera {environment}</span></span>
        {environment === "testnet" && <><span>or</span><span className="catalog-quote-route-endpoint"><NetworkMark network="tachi" /><span>Tachi Signet</span></span></>}
      </p>
      <PaymentRouteBadge resource={resource} />
      {provider && provider.key !== "unknown" && <p className="type-small text-ink-muted">CoPay pays for new acquisitions from its own wallet. Reusing a response does not require another provider purchase.</p>}
      <dl className="catalog-facts">
        <div><dt>Buy-now price / includes fee</dt><dd>{dollars(resource.buyNowPriceUsd)}</dd></div>
        <div><dt>Upstream price</dt><dd>{dollars(resource.upstreamPriceUsd)}</dd></div>
        <div><dt>Default freshness</dt><dd>{duration(resource.defaultMaxAgeSeconds)}</dd></div>
        <div><dt>Maximum response age</dt><dd>{duration(resource.ttlSeconds)}</dd></div>
      </dl>
      <ResourceEns resourceId={resource.id} />
      <div className="catalog-code-heading"><h3 className="type-ui">Example request</h3><CopyText text={request} label="Copy request" /></div>
      <pre className="catalog-code">{request}</pre>
      {resource.method === "GET" ? <LiveQuote resource={resource} /> : <p className="catalog-feedback">Send the JSON body with your agent’s request. The buy-now price above includes the service fee; matching and reuse depend on the request body.</p>}
      <div className="catalog-code-heading"><h3 className="type-heading">Use this API with your agent.</h3><CopyText text={prompt} label="Copy agent prompt" /></div>
      <pre className="catalog-code">{prompt}</pre>
    </div>
  </dialog>;
}
