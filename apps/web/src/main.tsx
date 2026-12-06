// The entry page is complete HTML. Load React and the playground only for its routes.
if (window.location.pathname === "/") {
  const environment = document.querySelector<HTMLSelectElement>("#entry-environment");
  const gateway = document.querySelector<HTMLAnchorElement>(".entry-primary-action");
  const label = document.getElementById("entry-gateway-label");
  const network = document.getElementById("entry-gateway-network");
  const updateGateway = () => {
    if (!environment || !gateway || !label || !network) return;
    const testnet = environment.value === "testnet";
    gateway.href = testnet ? "https://copay-testnet.akuti.xyz/" : "https://copay-mainnet.akuti.xyz/";
    label.textContent = testnet ? "Open testnet gateway" : "Open mainnet gateway";
    network.textContent = testnet ? "Test environment" : "Hedera / USDC";
  };
  environment?.addEventListener("change", updateGateway);
  window.addEventListener("pageshow", updateGateway);
  updateGateway();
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
