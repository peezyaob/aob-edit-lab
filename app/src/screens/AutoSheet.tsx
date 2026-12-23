import { useEffect, useMemo, useState } from "react";
import { sec, ticks, type EditDoc, type Ticks } from "../lib/editModel";
import { MOST, addIdeas, retime, stamp, suggest, type Idea, type Known } from "../lib/autoPlace";
import { Sheet } from "./LayerSheets";
import { Icon } from "./icons";

// The list of suggested effects. Everything that is on shows in the preview, and nothing is in the edit until Add.
export function AutoSheet({ doc, known, head, onTrial, onAccept, onSeek, onClose }: { doc: EditDoc; known: Known; head: () => Ticks; onTrial: (d: EditDoc | null) => void; onAccept: (d: EditDoc, n: number) => void; onSeek: (t: Ticks) => void; onClose: () => void }) {
  const [all] = useState(() => suggest(doc, known, Infinity)), [list, setList] = useState<Idea[]>(() => all.slice(0, MOST)), [found] = useState(list.length), [strength, setStrength] = useState(1), [open, setOpen] = useState("");
  const out = useMemo(() => addIdeas(doc, list, strength, known.burned), [doc, list, strength, known.burned]), on = list.filter(i => i.on).length;
  useEffect(() => { onTrial("doc" in out ? out.doc : null); }, [out]); // eslint-disable-line react-hooks/exhaustive-deps
  const change = (id: string, to: (i: Idea) => Idea) => setList(l => l.map(i => i.id === id ? to(i) : i));
  const move = (i: Idea, t: Ticks) => { const n = retime(doc, i, t); change(i.id, () => n); onSeek(n.start + Math.min(Math.round(n.len / 2), ticks(0.4))); };
  return <Sheet title="Suggested effects" onClose={onClose}>
    <p className="meta">Picked by fixed rules, not AI, from {known.burned || !(known.edits?.length || known.animations?.length) ? "the caption words, your cuts and marked beats" : "the caption words, your cuts, marked beats and the Director's plan"}. The rules can't see the picture. Check that nothing covers a face.</p>
    {all.length > MOST ? <p className="meta">These are the first {MOST} of {all.length}. Add them, then open this again for the rest.</p> : null}
    {!found ? <p className="meta">Nothing to suggest here. The rules look for numbers and strong words in the captions, cuts and marked beats, and skip moments that already have an effect.</p> : !list.length ? <p className="meta">You removed every suggestion.</p> : <>
      <label className="ctl-row" htmlFor="auto-strength"><span>Strength</span><input id="auto-strength" type="range" min={0.4} max={1.6} step={0.1} value={strength} onChange={e => setStrength(Number(e.target.value))} /><output>{Math.round(strength * 100)}%</output></label>
      <ul className="auto">{list.map(i => <li key={i.id} data-off={!i.on || undefined}>
        <label><input type="checkbox" checked={i.on} onChange={e => change(i.id, x => ({ ...x, on: e.target.checked }))} /><span><b>{stamp(i.start)} {i.what}</b><small>{i.why}</small></span></label>
        <button className="ed-icon" aria-label={`Change ${i.what} at ${stamp(i.start)}`} aria-expanded={open === i.id} onClick={() => { const n = open === i.id ? "" : i.id; setOpen(n); if (n) onSeek(i.start + Math.min(Math.round(i.len / 2), ticks(0.4))); }}><Icon n="edit" size={18} /></button>
        {open === i.id ? <div className="auto-more"><button className="chip" aria-label="0.1 seconds earlier" onClick={() => move(i, i.start - ticks(0.1))}>−0.1 s</button><button className="chip" aria-label="0.1 seconds later" onClick={() => move(i, i.start + ticks(0.1))}>+0.1 s</button>
          <button className="chip" onClick={() => move(i, head())}>To the playhead</button><button className="chip" onClick={() => setList(l => l.filter(x => x.id !== i.id))}>Remove</button><small>Lasts {sec(i.len).toFixed(1)} s</small></div> : null}
      </li>)}</ul>
      <button className="btn wide" disabled={!on || "error" in out} onClick={() => { if ("doc" in out) onAccept(out.doc, on); }}>Add {on}</button>
      {"error" in out && on ? <p className="warn" role="alert">{out.error}</p> : null}
      <p className="meta">{known.burned ? "Zooms stay small here, because the captions are already in the picture and grow with it." : "Big words are kept off the captions. Their timing is estimated from each phrase."} Undo takes them all back at once.</p></>}
  </Sheet>;
}
