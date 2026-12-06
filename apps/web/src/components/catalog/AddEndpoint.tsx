import { useEffect, useRef, useState, type FormEvent } from "react";
import { dollars, gatewayJson, isRecord } from "@/lib/gateway";
import { useGatewayEnvironment } from "@/lib/gateway-environment";
import { ChoiceField } from "./ChoiceField";
import { CopyText } from "./CopyText";

type Submission = { id: string; endpoint: string; method: string; buyNowPriceUsd: string; upstreamPriceUsd: string; ttlSeconds: number; payee?: { ens: string; by: string } };
type Payload = { url: string; method: string; description?: string; ttlSeconds: number; ens?: string; example?: { body: unknown } };

export function AddEndpoint({ onListed }: { onListed: () => void }) {
  const { environment } = useGatewayEnvironment();
  const [url, setUrl] = useState("");
  const [method, setMethod] = useState("GET");
  const [description, setDescription] = useState("");
  const [ens, setEns] = useState("");
  const [ttl, setTtl] = useState("60");
  const [body, setBody] = useState("{}");
  const [preview, setPreview] = useState<{ resource: Submission; payload: Payload } | null>(null);
  const [listed, setListed] = useState(false);
  const [already, setAlready] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"preview" | "publish" | null>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    request.current?.abort();
    setBusy(null); setPreview(null); setListed(false); setAlready(false); setError("");
    return () => request.current?.abort();
  }, [environment]);
  function invalidate() { request.current?.abort(); setBusy(null); setPreview(null); setListed(false); setError(""); }
  async function submit(event?: FormEvent) {
    event?.preventDefault();
    const publish = !event;
    if (publish && !preview) return;
    request.current?.abort();
    const controller = new AbortController(); request.current = controller;
    setBusy(publish ? "publish" : "preview"); setError("");
    try {
      const endpoint = new URL(url.trim());
      if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password || endpoint.hash) throw new Error("Enter a public HTTPS endpoint without credentials or a fragment.");
      const payload: Payload = publish ? preview!.payload : {
        url: endpoint.toString(), method, description: description.trim() || undefined, ens: ens.trim() || undefined,
        ttlSeconds: Number(ttl), ...(method === "POST" ? { example: { body: JSON.parse(body) } } : {}),
      };
      const result = await gatewayJson("/v1/upstreams", { method: "POST", signal: controller.signal,
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...payload, dryRun: !publish }),
      }, environment);
      if (!isRecord(result) || !isRecord(result.resource) || !["id", "endpoint", "buyNowPriceUsd", "upstreamPriceUsd"].every(k => typeof result.resource === "object" && typeof (result.resource as Record<string, unknown>)[k] === "string") || (publish ? result.listed !== true : result.dryRun !== true)) throw new Error("The gateway did not confirm this endpoint. Please try again.");
      if (!controller.signal.aborted) {
        setPreview({ resource: result.resource as Submission, payload });
        setListed(publish); setAlready(result.already === true);
      }
    } catch (e) { if (!controller.signal.aborted) setError(e instanceof SyntaxError ? "Check the URL and JSON body, then try again." : e instanceof Error ? e.message : "The endpoint could not be checked."); }
    finally { if (!controller.signal.aborted) setBusy(null); }
  }
  const payee = preview?.resource.payee;
  const confirmedEns = isRecord(payee) && typeof payee.ens === "string" && payee.by === "ens" ? payee.ens : null;
  return <div className="catalog-submit-layout">
    <div><p className="catalog-eyebrow">Bring your own x402</p><h2 className="type-display-m">Your API.<br />A shared audience.</h2><p className="type-body text-ink-muted">Have an x402 endpoint that isn’t in the catalog? CoPay can check its payment terms and add compatible, reusable data for agents to discover.</p><ol className="catalog-steps"><li><span>01</span>Enter a public endpoint and an example request.</li><li><span>02</span>Preview compatibility and pricing.</li><li><span>03</span>Add the endpoint to the live catalog.</li></ol><p className="type-small text-ink-muted">The preview calls your endpoint without payment. Listing makes the endpoint and example publicly discoverable. Use public examples without API keys or private data.</p></div>
    <div><form onSubmit={submit} onChange={invalidate} className="catalog-submit-form"><fieldset disabled={busy === "publish"}>
      <label className="catalog-field">Public x402 endpoint<input type="url" required placeholder="https://your-api.com/v1/data?symbol=BTC" value={url} onChange={e => setUrl(e.target.value)} /></label>
      <label className="catalog-field">Provider ENS name / optional<input maxLength={255} autoCapitalize="none" spellCheck={false} placeholder="your-api.eth" value={ens} onChange={e => setEns(e.target.value)} aria-describedby="provider-ens-help" /><span id="provider-ens-help" className="type-small text-ink-muted">Use a name you control. Its agent-endpoint[x402] record must cover this URL, and its address record must match the endpoint’s payee. CoPay checks both before listing; verified providers may qualify for a higher cost cap.</span></label>
      <div className="catalog-form-grid">
        <ChoiceField label="Request method" value={method} options={[{ value: "GET", label: "GET" }, { value: "POST", label: "POST" }]} onChange={(next) => { setMethod(next); invalidate(); }} />
        <label className="catalog-field">Reuse window / seconds<input type="number" min="5" max="86400" step="1" required value={ttl} onChange={e => setTtl(e.target.value)} /></label>
      </div>
      <label className="catalog-field">Description / optional<input maxLength={500} value={description} onChange={e => setDescription(e.target.value)} placeholder="What does your endpoint provide?" /></label>
      {method === "POST" && <label className="catalog-field">Example body / JSON<textarea rows={6} spellCheck={false} value={body} onChange={e => setBody(e.target.value)} required /></label>}
      <button className="btn btn-primary type-ui" type="submit" disabled={!!busy}>{busy === "preview" ? "Checking endpoint…" : "Preview endpoint"}</button>
      {error && <p className="catalog-feedback" role="alert">{error}</p>}
    </fieldset></form>
    {preview && <div className="catalog-submission-result" role="status"><p className="catalog-eyebrow">{listed ? already ? "Already in the catalog" : "Added to the catalog" : "Compatible / Ready to list"}</p><h3 className="type-heading">{preview.resource.id}</h3><dl className="catalog-facts"><div><dt>Upstream price</dt><dd>{dollars(preview.resource.upstreamPriceUsd)}</dd></div><div><dt>Buy-now price / includes fee</dt><dd>{dollars(preview.resource.buyNowPriceUsd)}</dd></div></dl><pre className="catalog-code">{preview.resource.endpoint}</pre>{confirmedEns && <p className="catalog-feedback">Provider ENS verified: <strong>{confirmedEns}</strong>. The gateway confirmed that its endpoint and payment address match.</p>}{listed ? <div className="catalog-links"><button className="btn btn-primary type-ui" type="button" onClick={onListed}>View updated catalog</button><CopyText text={preview.resource.endpoint} label="Copy endpoint" /></div> : <button className="btn btn-primary type-ui" type="button" disabled={!!busy} onClick={() => void submit()}>{busy === "publish" ? "Adding endpoint…" : "Add to live catalog"}</button>}</div>}
    </div>
  </div>;
}
