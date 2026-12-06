import { useState } from "react";

export function CopyText({ text, label = "Copy" }: { text: string; label?: string }) {
  const [status, setStatus] = useState("");
  return <span className="catalog-copy">
    <button type="button" className="catalog-small-button" onClick={async () => {
      try { await navigator.clipboard.writeText(text); setStatus("Copied"); }
      catch { setStatus("Select and copy the text below."); }
    }}>{label}</button>
    <span role="status" className="type-small">{status}</span>
  </span>;
}
