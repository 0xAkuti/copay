import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons/Icon";
import { environmentLabel } from "@/lib/gateway-config";
import { useGatewayEnvironment } from "@/lib/gateway-environment";
import { EnvironmentChoice } from "./EnvironmentChoice";
import "@/styles/catalog-environment.css";

// The same choice remains available on Activity, agent setup and submissions.
export function EnvironmentMenu() {
  const { environment } = useGatewayEnvironment();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const pointerInside = useRef(false);
  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  return <div ref={root} className="catalog-environment-menu" onPointerDownCapture={() => { pointerInside.current = true; }} onPointerUpCapture={() => { pointerInside.current = false; }} onPointerCancelCapture={() => { pointerInside.current = false; }} onBlur={event => {
    if (!pointerInside.current && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }} onKeyDown={event => {
    pointerInside.current = false;
    if (event.key === "Escape") { event.preventDefault(); setOpen(false); trigger.current?.focus(); }
  }}>
    <button ref={trigger} className="catalog-environment-trigger" type="button" aria-label={`Environment: ${environmentLabel(environment)}`} aria-expanded={open} onClick={() => setOpen(value => !value)}>
      <span className="catalog-environment-dot" data-network={environment} />{environmentLabel(environment)}<Icon name="chevron-down" size={20} />
    </button>
    {open && <div className="catalog-environment-popup"><EnvironmentChoice /></div>}
  </div>;
}
