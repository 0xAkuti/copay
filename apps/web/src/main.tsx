import { createRoot } from "react-dom/client";
import "./app/globals.css";
import "./styles/product.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root");
createRoot(root).render(<main><h1>Centipact</h1><p>Data carpooling for AI agents.</p></main>);
