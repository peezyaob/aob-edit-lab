import { useState } from "react";
import { updateOrSet, type Doc } from "../lib/studioDocs";
import { BASE_LAYOUTS, layouts } from "../lib/videoCard";

// The classic Style mixer (index.html #mixform, fillMix / mixParts / saveMix). Same choices and the same write:
// styles/mix<8 chars> {name, what, from: "mix", parts: {layout, captions, extras}, film, rules, madeAt}.
const newCode = () => { const a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; let o = ""; for (let i = 0; i < 4; i++) o += a.charAt(Math.floor(Math.random() * a.length)); return o; };
type Part = { name: string; film: unknown[]; rules: unknown[] };

export function mixParts(id: string, styles: Doc[]): Part {
  const st = styles.find(x => x.id === id);
  if (st) return { name: String(st.name || id), film: Array.isArray(st.film) ? st.film : [], rules: Array.isArray(st.rules) ? st.rules : [] };
  return { name: (BASE_LAYOUTS.find(l => l[0] === id) || ["", id])[1], film: [], rules: [] };
}

/** Returns the error message, or the document to save. */
export function buildMix(nameIn: string, a: string, b: string, c: string, styles: Doc[]): string | Record<string, unknown> {
  const nm = nameIn.trim().slice(0, 40);
  if (!nm) return "Give your style a name first.";
  if (a === b && (!c || c === a)) return "Pick at least two different styles to mix.";
  const A = mixParts(a, styles), B = mixParts(b, styles), C = c ? mixParts(c, styles) : null, film: string[] = [];
  A.film.concat(C ? C.film : []).forEach(t => { const x = String(t); if (film.indexOf(x) < 0 && film.length < 6) film.push(x); });
  const rules = ["This is Peezy's own mix. Layout, framing and where things sit on screen: follow the style \"" + A.name + "\"."].concat(A.rules.slice(0, 3).map(r => "Layout: " + String(r)));
  rules.push("Captions, their look and where they sit: follow the style \"" + B.name + "\"."); B.rules.slice(0, 3).forEach(r => rules.push("Captions, from " + B.name + ": " + String(r)));
  if (C) { rules.push("Graphics, pop-ups and extras: follow the style \"" + C.name + "\"."); C.rules.slice(0, 3).forEach(r => rules.push("Extras, from " + C.name + ": " + String(r))); }
  rules.push("Where two of these disagree, the layout style wins on placement and the caption style wins on text. AOB colors, fonts and hard rules always stay. If a part can't work with this footage, say which part and why.");
  return { name: nm, what: "Your mix: layout from " + A.name + ", captions from " + B.name + (C ? ", extras from " + C.name : "") + ".", from: "mix", parts: { layout: a, captions: b, extras: c || "" }, film, rules, madeAt: new Date().toISOString() };
}

export function StyleMixer({ styles, onSaved }: { styles: Doc[]; onSaved: () => void }) {
  const opts = layouts(styles.map(x => ({ id: x.id, name: x.name as string }))).filter(l => !styles.some(x => x.id === l[0] && x.from === "mix"));
  const [name, setName] = useState(""), [a, setA] = useState(opts[0]?.[0] || "full"), [b, setB] = useState(opts[0]?.[0] || "full"), [c, setC] = useState("");
  const [say, setSay] = useState(""), [busy, setBusy] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const out = buildMix(name, a, b, c, styles);
    if (typeof out === "string") { setSay(out); return; }
    setBusy(true);
    try { await updateOrSet("styles", "mix" + newCode().toLowerCase() + newCode().toLowerCase(), out); setName(""); setSay("Saved. Pick \"" + out.name + "\" in the Style list on any video."); onSaved(); }
    catch { setSay("That did not save. Check your connection and try again."); }
    finally { setBusy(false); }
  }
  const sel = (v: string, set: (s: string) => void, extra = false) => <select value={v} onChange={e => set(e.target.value)}>
    {extra ? <option value="">Nothing extra</option> : null}{opts.map(l => <option key={l[0]} value={l[0]}>{l[1]}</option>)}</select>;
  return <form className="mixer" onSubmit={save}>
    <h3>Mix your own style</h3>
    <p className="meta">Take the layout from one style, the captions from another and the extras from a third. It saves as a new style you can pick on any video.</p>
    <label>Name your style<input maxLength={40} placeholder="Like Peezy street glass" value={name} onChange={e => setName(e.target.value)} /></label>
    <label>Layout from{sel(a, setA)}</label>
    <label>Captions from{sel(b, setB)}</label>
    <label>Graphics and extras from{sel(c, setC, true)}</label>
    <button className="btn" type="submit" disabled={busy}>Save my style</button>
    <p className="meta" role="status">{say}</p>
  </form>;
}
