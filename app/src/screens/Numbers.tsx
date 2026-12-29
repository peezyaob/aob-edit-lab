import { useState } from "react";
import { changeDoc } from "../lib/studioDocs";
import { numbersOf, viewsText } from "../lib/postKit.ts";
import { Icon } from "./icons";
import "./postKit.css";

const Head = ({ n, children }: { n: string; children: string }) => <div className="nm-h"><Icon n={n} size={16} /><span>{children}</span><Icon n="right" size={16} /></div>;
/** How much of the whole is done. Shown only where the Lab knows the whole. */
const Bar = ({ part, of }: { part: number; of: number }) => <i className="nm-bar" aria-hidden="true"><i style={{ width: (of ? Math.min(100, Math.round(part / of * 100)) : 0) + "%" }} /></i>;

/** Home, "Your numbers". Counts come from the Lab. Views are only what Peezy types: profile/numbers {views30, views30At, updatedAt}. */
export function Numbers({ videos, scripts, saved, onScripts, onVideos, onKit }: { videos: Record<string, unknown>[]; scripts: Record<string, unknown>[]; saved: Record<string, unknown> | null | "failed"; onScripts: () => void; onVideos: () => void; onKit: () => void }) {
  const n = numbersOf(videos, scripts), [doc, setDoc] = useState(saved), [open, setOpen] = useState(false), [typed, setTyped] = useState(""), [say, setSay] = useState(""), failed = doc === "failed", d = failed ? null : doc as Record<string, unknown> | null;
  const views = String(d?.views30 || ""), at = new Date(String(d?.views30At || ""));
  async function save() {
    const v = viewsText(typed); if (!v) { setSay("Type a number, like 12,400 or 12.4K."); return; }
    const t = new Date().toISOString();
    try { setDoc(await changeDoc("profile", "numbers", () => ({ views30: v, views30At: t, updatedAt: t }))); setOpen(false); setSay(""); } catch { setSay("That did not save. Check your connection and try again."); }
  }
  return <div className="day-nums"><h3 className="rail-h">Your numbers</h3>
    <div className="nums">
      <button onClick={onScripts}><Head n="script">Scripts</Head><b>{n.film}</b><small>ready to film</small><Bar part={n.film} of={scripts.filter(x => x.status !== "filmed" && x.status !== "skipped").length} /></button>
      <button onClick={onVideos}><Head n="play">Edits</Head><b>{n.edits}</b><small>{n.approved} approved</small><Bar part={n.approved} of={n.edits} /></button>
      <button onClick={onKit}><Head n="effects">Trial hooks</Head><b>{n.hooks}</b><small>{n.captions} {n.captions === 1 ? "caption" : "captions"} approved</small></button>
      <button aria-expanded={open} disabled={failed} onClick={() => { setTyped(views); setOpen(!open); setSay(""); }}><Head n="eye">Views</Head><b>{failed ? "?" : views || "Add"}</b><small>{failed ? "Didn't load" : views && !isNaN(+at) ? "You typed this " + at.toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "last 30 days, tap to add"}</small></button>
    </div>
    {open ? <form className="qi" onSubmit={e => { e.preventDefault(); void save(); }}><label className="sr-only" htmlFor="views-in">Views in the last 30 days</label>
      <input id="views-in" autoFocus autoComplete="off" maxLength={12} placeholder="12.4K" value={typed} onChange={e => setTyped(e.target.value)} /><button className="btn" type="submit" disabled={!typed.trim()}>Save views</button></form> : null}
    {say ? <p className="warn" role="alert">{say}</p> : null}</div>;
}
