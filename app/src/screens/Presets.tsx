import { useEffect, useMemo, useState } from "react";
import { COLORS, FONTS, type FontId } from "../lib/brands";
import { KINDS, make, newKey, rebrand, TEMPLATES, type Design, type Kind, type Look } from "../lib/design";
import { keepDesign, savedDesigns } from "../lib/designStore";
import { dropLook, keepLook, savedLooks, type SavedLook } from "../lib/library.ts";
import { lookFor, Preview, useBrands } from "./DesignPreview";
import { ColorLooks } from "./ColorLooks";
import { Icon } from "./icons";
import type { DesignStart } from "./Design";
import "./library.css";

const NOROOM = "This browser has no room to keep that. Delete a design first.";
type Edit = { id: string; name: string; look: Look };
/** Assets, Presets: a design look (colors, fonts, handle, logo) with a name, put on any design. */
export function Presets({ onDesign }: { onDesign: (start?: DesignStart) => void }) {
  const { brands, state } = useBrands(), [looks, setLooks] = useState(savedLooks), [designs, setDesigns] = useState(() => savedDesigns().list);
  const [edit, setEdit] = useState<Edit | null>(null), [warn, setWarn] = useState(""), [undo, setUndo] = useState<{ label: string; run: () => boolean; open?: string } | null>(null);
  useEffect(() => { if (!undo) return; const t = setTimeout(() => setUndo(null), 30000); return () => clearTimeout(t); }, [undo]);
  const reload = () => { setLooks(savedLooks()); setDesigns(savedDesigns().list); };
  const from = (v: string) => { const b = brands.find(x => "b" + x.id === v), d = designs.find(x => "d" + x.id === v), look = b ? lookFor(b) : d?.look; if (look) { setWarn(""); setEdit({ id: newKey(), name: b ? b.name + " look" : d!.name + " look", look }); } };
  const save = (e: React.FormEvent) => { e.preventDefault(); if (!edit?.name.trim()) return; const { plain: _, ...look } = edit.look; if (!keepLook({ id: edit.id, name: edit.name.trim().slice(0, 60), look, at: Date.now() })) { setWarn(NOROOM); return; } setWarn(""); setEdit(null); reload(); };
  const drop = (l: SavedLook) => { if (!dropLook(l.id)) { setWarn("This browser would not delete that look."); return; } setUndo({ label: `${l.name} was deleted. Designs that use it keep their look.`, run: () => keepLook(l) }); reload(); };
  function start(l: SavedLook, kind: Kind) {
    const d = make(kind, l.look, Date.now(), { template: TEMPLATES.find(t => t.kind === kind)?.id, brand: brands.find(b => b.id === l.look.brand) });
    if (keepDesign(d)) onDesign({ open: d.id }); else setWarn(NOROOM);
  }
  function apply(l: SavedLook, id: string) {
    const was = savedDesigns().list.find(d => d.id === id); if (!was) { setWarn("That design is no longer in this browser."); reload(); return; }
    if (!keepDesign({ ...rebrand(was, l.look), at: Date.now() })) { setWarn(NOROOM); return; }
    setWarn(""); setUndo({ label: `${was.name} now has ${l.name}.`, run: () => keepDesign(was), open: id }); reload();
  }
  const look = (p: Partial<Look>) => setEdit(e => e && { ...e, look: { ...e.look, ...p } });
  return <><section className="lib"><h2>Design looks</h2>
    <p className="meta">Colors, fonts, handle and logo under one name, to put on any design. Kept in this browser only.</p>
    {warn ? <p className="warn" role="alert">{warn}</p> : null}
    {undo ? <p className="say undo-row" role="status"><span>{undo.label}</span><span className="lib-acts">{undo.open ? <button className="btn ghost" onClick={() => onDesign({ open: undo.open! })}>Open</button> : null}<button className="btn ghost" onClick={() => { if (undo.run()) setUndo(null); else setWarn(NOROOM); reload(); }}>Undo</button></span></p> : null}
    {edit ? <form className="lib-form" onSubmit={save}>
      <label>Name<input maxLength={60} value={edit.name} onChange={e => setEdit({ ...edit, name: e.target.value })} /></label>
      <Swatch look={edit.look} />
      <div className="lib-duo">{COLORS.map(([k, name]) => <label key={k}>{name}<input type="color" value={edit.look.palette[k].toLowerCase()} onChange={e => look({ palette: { ...edit.look.palette, [k]: e.target.value.toUpperCase() } })} /></label>)}</div>
      <div className="lib-duo">{(["title", "body"] as const).map(k => <label key={k}>{k === "title" ? "Headline font" : "Body font"}<select value={edit.look[k]} onChange={e => look({ [k]: e.target.value as FontId })}>{FONTS.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>)}</div>
      <div className="chips"><button className="btn" disabled={!edit.name.trim()}>Save look</button><button type="button" className="btn ghost" onClick={() => setEdit(null)}>Cancel</button></div>
    </form> : <label className="lib-pick">Make a look from<select value="" disabled={state === "loading"} onChange={e => from(e.target.value)}><option value="">{state === "loading" ? "Loading your brands…" : "Choose a brand or a design"}</option>
      <optgroup label="Brands">{brands.map(b => <option key={b.id} value={"b" + b.id}>{b.name}</option>)}</optgroup>{designs.length ? <optgroup label="Your designs">{designs.map(d => <option key={d.id} value={"d" + d.id}>{d.name}</option>)}</optgroup> : null}</select></label>}
    {state === "bad" ? <p className="meta">Your saved brands didn't load, so only the starting ones are listed.</p> : null}
    {!looks.length ? edit ? null : <p className="empty">No looks saved yet.</p> : <ul className="lib-looks">{looks.map(l => <li key={l.id}>
      <div className="lib-name"><b>{l.name}</b><button className="icon-btn" aria-label={`Change ${l.name}`} onClick={() => setEdit({ id: l.id, name: l.name, look: l.look })}><Icon n="edit" size={20} /></button><button className="icon-btn" aria-label={`Delete ${l.name}`} onClick={() => drop(l)}><Icon n="trash" size={20} /></button></div>
      <Swatch look={l.look} />
      <label className="lib-pick">New design with it<select value="" onChange={e => start(l, e.target.value as Kind)}><option value="">Choose a kind</option>{KINDS.map(k => <option key={k.id} value={k.id}>{k.name}</option>)}</select></label>
      {designs.length ? <label className="lib-pick">Put it on a design<select value="" onChange={e => apply(l, e.target.value)}><option value="">Choose a design</option>{designs.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label> : null}
    </li>)}</ul>}
  </section><ColorLooks /></>;
}
function Swatch({ look }: { look: Look }) {
  const sig = JSON.stringify(look), d = useMemo((): Design => make("quote", look, 0, { template: "quote-plain" }), [sig]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="lib-sample ds-thumb"><Preview d={d} /></div>;
}
