import { useEffect, useId, useRef, useState } from "react";
import { useLocation } from "react-router";
import { Icon } from "@/components/icons/Icon";
import { GATEWAY_ENS, ensProfileUrl, environmentLabel, type GatewayEnvironment } from "@/lib/gateway-config";
import { useGatewayEnvironment } from "@/lib/gateway-environment";
import "@/styles/gateway-switcher.css";

export function GatewaySwitcher() {
  const { environment, setEnvironment } = useGatewayEnvironment();
  const { pathname, hash } = useLocation();
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const pointerInside = useRef(false);

  useEffect(() => { setOpen(false); }, [pathname, hash]);
  useEffect(() => {
    if (!open) return;
    root.current?.querySelector<HTMLInputElement>("input:checked")?.focus({ preventScroll: true });
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) {
        pointerInside.current = false;
        setOpen(false);
      }
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  return <div
    ref={root}
    className="gateway-switcher"
    onPointerDownCapture={() => { pointerInside.current = true; }}
    onPointerUpCapture={() => { pointerInside.current = false; }}
    onPointerCancelCapture={() => { pointerInside.current = false; }}
    onBlur={event => {
      if (!pointerInside.current && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}
    onKeyDown={event => {
      pointerInside.current = false;
      if (open && event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        trigger.current?.focus({ preventScroll: true });
      }
    }}
  >
    <button
      ref={trigger}
      type="button"
      className="gateway-switcher-trigger"
      aria-label={`Network: ${environmentLabel(environment)}`}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-controls={`${id}-popup`}
      onClick={() => setOpen(value => !value)}
      onKeyDown={event => {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          if (open) root.current?.querySelector<HTMLInputElement>("input:checked")?.focus({ preventScroll: true });
          else setOpen(true);
        }
      }}
    >
      <span className="gateway-switcher-dot" data-network={environment} aria-hidden="true" />
      <span>{environmentLabel(environment)}</span>
      <Icon name="chevron-down" size={20} />
    </button>
    {open && <div id={`${id}-popup`} className="gateway-switcher-popup" role="dialog" aria-labelledby={`${id}-title`} aria-describedby={`${id}-scope`}>
      <fieldset className="gateway-switcher-choice">
        <legend id={`${id}-title`}>Network</legend>
        <div>{(["mainnet", "testnet"] as GatewayEnvironment[]).map(value => <label key={value} data-selected={environment === value}>
          <input type="radio" name={`${id}-network`} value={value} checked={environment === value} onChange={() => setEnvironment(value)} />
          <span>{environmentLabel(value)}</span>
        </label>)}</div>
      </fieldset>
      <p className="gateway-switcher-payment" aria-live="polite">{environment === "mainnet" ? "You pay on Hedera." : "You pay on Hedera or Tachi."}</p>
      <p className="gateway-switcher-scope"><a className="link-draw" href={ensProfileUrl(GATEWAY_ENS[environment])} target="_blank" rel="noopener noreferrer">{GATEWAY_ENS[environment]}</a><br />ENS records on Ethereum mainnet</p>
      <p id={`${id}-scope`} className="gateway-switcher-scope">Applies to catalog, activity and agent setup.</p>
    </div>}
  </div>;
}
