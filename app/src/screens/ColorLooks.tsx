import { useEffect, useState } from "react";
import { hasCurve, hasLut, hasTone, keepLooks, savedLooks, type Look } from "../lib/color";
import { COLOR_KEYS } from "../lib/editModel";
import { Icon } from "./icons";

const FULL = 40, NO = "This browser would not save that. Nothing changed."; // the editor keeps at most 40
/** What is in it, in the words of the editor's Color sheet. */
function inside({ fx }: Look): string {
  const has = [fx.look && fx.look !== "original" && (fx.amount ?? 1) > 0 ? "a ready-made look" : "", COLOR_KEYS.some(k => fx.color?.[k]) ? "sliders" : "", hasCurve(fx.curve) ? "curve" : "", hasTone(fx.tone) ? "color balance" : "", hasLut(fx) ? `LUT ${String(fx.lut?.name || "").slice(0, 60)}`.trim() : ""].filter(Boolean).join(", ");
  return has ? has[0].toUpperCase() + has.slice(1) : "No color change";
}
/** Assets, Presets: the clip color saved in the video editor. The same list as "Your looks" in its Color sheet, read again before every change. */
export function ColorLooks() {
  const [list, setList] = useState(savedLooks), [edit, setEdit] = useState<{ id: string; name: string } | null>(null), [warn, setWarn] = useState(""), [undo, setUndo] = useState<{ look: Look; at: number } | null>(null);
  useEffect(() => { if (!undo) return; const t = setTimeout(() => setUndo(null), 30000); return () => clearTimeout(t); }, [undo]);
  const put = (l: Look[]) => { const ok = keepLooks(l); setWarn(ok ? "" : NO); setList(savedLooks()); return ok; };
  const rename = () => { const name = edit?.name.trim().slice(0, 40); if (edit && name && put(savedLooks().map(l => l.id === edit.id ? { ...l, name } : l))) setEdit(null); };
  const drop = (l: Look) => { const now = savedLooks(), at = now.findIndex(x => x.id === l.id); if (put(now.filter(x => x.id !== l.id)) && at >= 0) setUndo({ look: now[at], at }); };
  const back = () => { if (!undo) return; const now = savedLooks(); if (now.length >= FULL) { setWarn(`There is room for ${FULL} color looks. Delete one, then undo.`); return; } if (now.some(x => x.id === undo.look.id) || put([...now.slice(0, undo.at), undo.look, ...now.slice(undo.at)])) setUndo(null); setList(savedLooks()); };
  return <section className="lib" id="color-looks"><h2>Color looks</h2>
    <p className="meta">Clip color you saved in the video editor. Use one there under Color, on any clip. Kept in this browser only.</p>
    {warn ? <p className="warn" role="alert">{warn}</p> : null}
    {undo ? <p className="say undo-row" role="status"><span>{undo.look.name} was deleted. Clips that use it keep their color.</span><button className="btn ghost" onClick={back}>Undo</button></p> : null}
    {!list.length ? <p className="empty">No color looks saved yet.</p> : <ul className="lib-looks">{list.map(l => <li key={l.id}>
      {edit?.id === l.id ? <form className="lib-re" onSubmit={e => { e.preventDefault(); rename(); }}><label>Name<input autoFocus maxLength={40} value={edit.name} onChange={e => setEdit({ id: l.id, name: e.target.value })} /></label>
        <div className="chips"><button className="btn" disabled={!edit.name.trim()}>Save name</button><button type="button" className="btn ghost" onClick={() => setEdit(null)}>Cancel</button></div></form>
        : <div className="lib-name"><span><b>{l.name}</b><small>{inside(l)}</small></span><button className="icon-btn" aria-label={`Rename color look ${l.name}`} onClick={() => setEdit({ id: l.id, name: l.name })}><Icon n="edit" size={20} /></button><button className="icon-btn" aria-label={`Delete color look ${l.name}`} onClick={() => drop(l)}><Icon n="trash" size={20} /></button></div>}
    </li>)}</ul>}
  </section>;
}
