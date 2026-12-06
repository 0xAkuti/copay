import { GATEWAYS, environmentLabel, environmentPath, isGatewayEnvironment, type GatewayEnvironment } from "./lib/gateway-config";
import { readGatewayPreference, saveGatewayPreference } from "./lib/gateway-preference";

// The entry page is complete HTML. Load React and the playground only for its routes.
if (window.location.pathname === "/") {
  const environment = document.getElementById("entry-environment");
  const trigger = document.querySelector<HTMLButtonElement>("#entry-network-trigger");
  const popup = document.getElementById("entry-network-popup");
  const choices = environment?.querySelectorAll<HTMLInputElement>('input[name="entry-network"]');
  const choiceLabel = document.getElementById("entry-network-label");
  const dot = document.getElementById("entry-network-dot");
  const payment = document.getElementById("entry-network-payment");
  const gateway = document.querySelector<HTMLAnchorElement>(".entry-primary-action");
  const humans = document.querySelector<HTMLAnchorElement>("#entry-humans-link");
  const label = document.getElementById("entry-gateway-label");
  const network = document.getElementById("entry-gateway-network");
  const updateChoices = (selected: GatewayEnvironment) => {
    if (choiceLabel) choiceLabel.textContent = environmentLabel(selected);
    trigger?.setAttribute("aria-label", `Network: ${environmentLabel(selected)}`);
    if (dot) dot.dataset.network = selected;
    if (payment) payment.textContent = selected === "testnet" ? "You pay on Hedera or Tachi." : "You pay on Hedera.";
    choices?.forEach(choice => {
      choice.checked = choice.value === selected;
      choice.closest("label")?.setAttribute("data-selected", String(choice.checked));
    });
    if (gateway) gateway.href = `${GATEWAYS[selected]}/`;
    if (humans) humans.href = environmentPath("/welcome", selected);
    if (label) label.textContent = `Open ${selected} gateway`;
    if (network) network.textContent = selected === "testnet" ? "Hedera / Tachi" : "Hedera / USDC";
  };
  const setOpen = (open: boolean) => {
    if (!popup || !trigger) return;
    popup.hidden = !open;
    trigger.setAttribute("aria-expanded", String(open));
    if (open) environment?.querySelector<HTMLInputElement>("input:checked")?.focus({ preventScroll: true });
  };
  const restorePreference = () => {
    const selected = readGatewayPreference(window.location.search);
    saveGatewayPreference(selected);
    updateChoices(selected);
    setOpen(false);
  };
  choices?.forEach(choice => choice.addEventListener("change", () => {
    if (!choice.checked || !isGatewayEnvironment(choice.value)) return;
    const selected = choice.value;
    saveGatewayPreference(selected);
    const path = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    window.history.replaceState(window.history.state, "", environmentPath(path, selected));
    updateChoices(selected);
  }));
  trigger?.addEventListener("click", () => setOpen(popup?.hidden ?? false));
  trigger?.addEventListener("keydown", event => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
    }
  });
  let pointerInside = false;
  document.addEventListener("pointerdown", event => {
    pointerInside = event.target instanceof Node && !!environment?.contains(event.target);
    if (!pointerInside) setOpen(false);
  });
  document.addEventListener("pointerup", () => { pointerInside = false; });
  document.addEventListener("pointercancel", () => { pointerInside = false; });
  document.addEventListener("focusin", event => {
    if (!pointerInside && event.target instanceof Node && !environment?.contains(event.target)) setOpen(false);
  });
  environment?.addEventListener("keydown", event => {
    pointerInside = false;
    if (event.key === "Escape" && popup && !popup.hidden) {
      event.preventDefault();
      setOpen(false);
      trigger?.focus({ preventScroll: true });
    }
  });
  window.addEventListener("pageshow", restorePreference);
  restorePreference();
  if (trigger) trigger.disabled = false;
} else {
  import("./bootstrap").catch(() => {
    const message = document.getElementById("boot-message");
    const error = document.getElementById("boot-error");
    const track = document.querySelector<HTMLElement>(".boot-track");
    if (message) message.textContent = "CoPay could not finish loading";
    if (error) error.style.display = "block";
    if (track) track.hidden = true;
  });
}
