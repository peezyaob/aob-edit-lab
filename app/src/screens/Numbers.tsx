import { useState } from "react";
import { changeDoc } from "../lib/studioDocs";
import { numbersOf, viewsText } from "../lib/postKit.ts";
import "./postKit.css";

/** Home, "Your numbers". Counts come from the Lab. Views are only what Peezy types: profile/numbers {views30, views30At, updatedAt}. */
export function Numbers({ videos, scripts, saved, onScripts, onVideos, onKit }: { videos: Record<string, unknown>[]; scripts: Record<string, unknown>[]; saved: Record<string, unknown> | null | "failed"; onScripts: () => void; onVideos: () => void; onKit: () => void }) {
  const n = numbersOf(videos, scripts), [doc, setDoc] = useState(saved), [open, setOpen] = useState(false), [typed, setTyped] = useState(""), [say, setSay] = useState(""), failed = doc === "failed", d = failed ? null : doc as Record<string, unknown> | null;
  const views = String(d?.views30 || ""), at = new Date(String(d?.views30At || ""));
  async function save() {
    const v = viewsText(typed); if (!v) { setSay("Type a number, like 12,400 or 12.4K."); return; }
    const t = new Date().toISOString();
    try { setDoc(await changeDoc("profile", "numbers", () => ({ views30: v, views30At: t, updatedAt: t }))); setOpen(false); setSay(""); } catch { setSay("That did not save. Check your connection and try again."); }
  }
  return <><h3 className="rail-h">Your numbers</h3>
    <div className="nums">
      <button onClick={onScripts}><span>Scripts</span><b>{n.film}</b><small>ready to film</small></button>
      <button onClick={onVideos}><span>Edits</span><b>{n.edits}</b><small>{n.approved} approved</small></button>
      <button onClick={onKit}><span>Trial hooks</span><b>{n.hooks}</b><small>{n.captions} {n.captions === 1 ? "caption" : "captions"} approved</small></button>
      <button aria-expanded={open} disabled={failed} onClick={() => { setTyped(views); setOpen(!open); setSay(""); }}><span>Views, last 30 days</span><b>{failed ? "?" : views || "Add"}</b><small>{failed ? "Didn't load" : views && !isNaN(+at) ? "You typed this " + at.toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "From your Instagram insights"}</small></button>
    </div>
    {open ? <form className="qi" onSubmit={e => { e.preventDefault(); void save(); }}><label className="sr-only" htmlFor="views-in">Views in the last 30 days</label>
      <input id="views-in" autoFocus autoComplete="off" maxLength={12} placeholder="12.4K" value={typed} onChange={e => setTyped(e.target.value)} /><button className="btn" type="submit" disabled={!typed.trim()}>Save views</button></form> : null}
    {say ? <p className="warn" role="alert">{say}</p> : null}</>;
}
