// The entry page is complete HTML. Load React and the playground only for its routes.
if (window.location.pathname !== "/") {
  import("./bootstrap").catch(() => {
    const message = document.getElementById("boot-message");
    const error = document.getElementById("boot-error");
    const track = document.querySelector<HTMLElement>(".boot-track");
    if (message) message.textContent = "CoPay could not finish loading";
    if (error) error.style.display = "block";
    if (track) track.hidden = true;
  });
}
