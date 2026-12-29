import { useEffect, useState } from "react";
import { Icon } from "./icons";

/** Copies text for Claude. Nothing is sent from here. When copying is blocked, the text shows so it can be selected. */
export function CopyPrompt({ label, text, icon = "copy", disabled }: { label: string; text: () => string; icon?: string; disabled?: boolean }) {
  const [did, setDid] = useState(""), [shown, setShown] = useState("");
  useEffect(() => { if (did !== "ok") return; const t = setTimeout(() => setDid(""), 4000); return () => clearTimeout(t); }, [did]);
  async function go() { const t = text(); try { await navigator.clipboard.writeText(t); setDid("ok"); setShown(""); } catch { setDid("no"); setShown(t); } }
  return <div className="kit-copy"><button className="btn ghost" disabled={disabled} onClick={() => void go()}><Icon n={did === "ok" ? "check" : icon} size={20} />{did === "ok" ? "Copied" : label}</button>
    <span className={did === "no" ? "warn" : "sr-only"} role="status">{did === "ok" ? "Copied" : did === "no" ? "Copy didn't work here. Press and hold the text below." : ""}</span>
    {shown ? <textarea readOnly rows={6} aria-label={label} value={shown} onFocus={e => e.target.select()} /> : null}</div>;
}
