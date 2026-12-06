import { Icon } from "@/components/icons/Icon";
import { GATEWAY_ENS, ensProfileUrl, ensVerifyUrl, environmentLabel } from "@/lib/gateway-config";
import { useGatewayEnvironment } from "@/lib/gateway-environment";
import { ensReportState } from "@/lib/gateway-ens";
import { CopyText } from "./CopyText";
import { useGatewayEns } from "./GatewayEnsProvider";
import "@/styles/ens-identity.css";

export function EnsIdentity() {
  const { environment, gateway } = useGatewayEnvironment();
  const { report, loading, error, refresh } = useGatewayEns();
  const name = GATEWAY_ENS[environment];
  const state = ensReportState(report);
  const status = loading ? "Checking ENS…" : ({ unavailable: "ENS status unavailable", stale: "ENS check is out of date", passed: "Gateway checks passed", attention: "ENS checks need attention" })[state];
  return <section className="ens-identity" aria-label="Gateway ENS identity">
    <div className="ens-identity-bar">
      <div><p className="type-small text-ink-muted">ENS identity / {environmentLabel(environment)} gateway</p><a className="ens-identity-name" href={ensProfileUrl(name)} target="_blank" rel="noopener noreferrer">{name}<Icon name="external" /></a></div>
      <div className="ens-identity-actions"><span className="ens-identity-status type-small" data-state={loading ? "loading" : state} role="status"><Icon name={!loading && state === "passed" ? "check" : "clock"} />{status}</span><button type="button" className="catalog-small-button" onClick={refresh} disabled={loading} aria-label="Refresh ENS status" title="Refresh ENS status"><Icon name="reuse" /></button><CopyText text={name} label="Copy ENS name" /></div>
    </div>
    <details>
      <summary>How this name connects to CoPay</summary>
      <div className="ens-identity-details">
        <p className="type-body text-ink-muted">ENS lets an agent find this gateway and check who it pays. Both CoPay names live on Ethereum mainnet; this gateway accepts {environment === "mainnet" ? "Hedera mainnet payments" : "Hedera testnet and Tachi Signet payments"}.</p>
        <dl><div><dt>Gateway</dt><dd><a href={gateway}>{gateway.replace("https://", "")}</a></dd></div><div><dt>Pool approvals</dt><dd><a href={ensProfileUrl(`pool.${name}`)}>pool.{name}</a></dd></div><div><dt>API service names</dt><dd>{report ? `${report.services.length} published names` : "Status unavailable"}</dd></div></dl>
        {error && <p className="catalog-feedback" role="alert">{error} You can still browse APIs and retry the identity check.</p>}
        {report?.checkedAt && <p className="type-small text-ink-muted">Gateway checked <time dateTime={new Date(report.checkedAt).toISOString()}>{new Date(report.checkedAt).toLocaleString()}</time>. Status refreshes each minute while visible; gateway checks may be cached for five minutes.</p>}
        {report && <ul className="ens-identity-checks">{report.checks.map((check, index) => <li key={`${check.check}-${index}`}><Icon name={check.ok ? "check" : "alert"} /><span><strong>{check.ok ? "Passed" : "Needs attention"} / {check.check}</strong>{check.detail && <small>{check.detail}</small>}</span></li>)}</ul>}
        <div className="catalog-links"><a href={ensVerifyUrl(environment)} target="_blank" rel="noopener noreferrer">Full verification report <Icon name="external" /></a><a href={`${gateway}/v1/ens`} target="_blank" rel="noopener noreferrer">Gateway ENS records <Icon name="external" /></a></div>
      </div>
    </details>
  </section>;
}

export function ResourceEns({ resourceId }: { resourceId: string }) {
  const { report } = useGatewayEns();
  const service = report?.services.find(item => item.resource === resourceId);
  if (!service) return null;
  return <div className="ens-resource">
    <div className="catalog-code-heading"><h3 className="type-ui">This API’s ENS name</h3><CopyText text={service.name} label="Copy API ENS name" /></div>
    <a href={ensProfileUrl(service.name)} target="_blank" rel="noopener noreferrer">{service.name} <Icon name="external" /></a>
    <p className="type-small text-ink-muted">CoPay publishes this API’s endpoint through a signed ENS service record. Payment addresses belong to the gateway’s ENS name; this listing name carries no payee.</p>
  </div>;
}

export function ResourceEnsLink({ resourceId }: { resourceId: string }) {
  const { report } = useGatewayEns();
  const service = report?.services.find(item => item.resource === resourceId);
  if (!service) return null;
  return <a className="ens-listing-link" href={ensProfileUrl(service.name)} title={service.name} aria-label={`ENS name: ${service.name}`} target="_blank" rel="noopener noreferrer"><span className="ens-listing-name">{service.name}</span><Icon name="external" size={20} /></a>;
}
