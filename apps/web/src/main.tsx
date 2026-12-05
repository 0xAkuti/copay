import { createRoot } from "react-dom/client";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root");
createRoot(root).render(<main><h1>Centipact</h1><p>Data carpooling for AI agents.</p></main>);
