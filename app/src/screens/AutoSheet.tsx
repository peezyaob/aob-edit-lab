import { useEffect, useMemo, useState } from "react";
import { sec, ticks, type EditDoc, type Ticks } from "../lib/editModel";
import { MOST, addIdeas, retime, stamp, suggest, type Idea, type Known } from "../lib/autoPlace";
import { chooseReelAlternative, reelAlternatives, suggestReel } from "../lib/suggestReel";
import { Sheet } from "./LayerSheets";
import { Icon } from "./icons";

// The list of suggested effects. Everything that is on shows in the preview, and nothing is in the edit until Add.
export function AutoSheet({ doc, known, head, onTrial, onAccept, onSeek, onClose }: { doc: EditDoc; known: Known; head: () => Ticks; onTrial: (d: EditDoc | null) => void; onAccept: (d: EditDoc, n: number) => void; onSeek: (t: Ticks) => void; onClose: () => void }) {
  const [standard] = useState(() => suggest(doc, known, Infinity)), [reel] = useState(() => suggestReel(doc, known));
  const [standardList, setStandardList] = useState<Idea[]>(() => standard.slice(0, MOST)), [reelList, setReelList] = useState<Idea[]>(() => reel);
  const [mode, setMode] = useState<"standard" | "reel">("standard"), [strength, setStrength] = useState(1), [open, setOpen] = useState("");
  const canReel = !known.burned && doc.base.kind === "source", isReel = mode === "reel";
  const all = isReel ? reel : standard, list = isReel ? reelList : standardList, setList = isReel ? setReelList : setStandardList, found = all.length;
  const out = useMemo(() => addIdeas(doc, list, strength, known.burned), [doc, list, strength, known.burned]), on = list.filter(i => i.on).length;
  useEffect(() => { onTrial("doc" in out ? out.doc : null); }, [out]); // eslint-disable-line react-hooks/exhaustive-deps
  const change = (id: string, to: (i: Idea) => Idea) => setList(l => l.map(i => i.id === id ? to(i) : i));
  const move = (i: Idea, t: Ticks) => { const n = retime(doc, i, t); change(i.id, () => n); onSeek(n.start + Math.min(Math.round(n.len / 2), ticks(0.4))); };
  return <Sheet title="Suggested effects" onClose={onClose}>
    {canReel ? <div className="lib-tabs" role="group" aria-label="Suggestion style"><button aria-pressed={!isReel} onClick={() => { setMode("standard"); setOpen(""); }}>Standard</button><button aria-pressed={isReel} onClick={() => { setMode("reel"); setOpen(""); }}>Reel effects</button></div> : null}
    <p className="meta">{isReel ? "Suggested from your opening line, cuts and marked beats. Preview before adding." : "This can't see the picture, so check that nothing covers a face."}</p>
    {all.length > MOST ? <p className="meta">First {MOST} of {all.length}. Add them, then open this again for the rest.</p> : null}
    {!found ? <p className="meta">{isReel ? "No clear moments for Reel effects. You can still add any effect from the editor." : "Nothing to suggest here."}</p> : !list.length ? <p className="meta">You removed every suggestion.</p> : <>
      <label className="ctl-row" htmlFor="auto-strength"><span>Strength</span><input id="auto-strength" type="range" min={0.4} max={1.6} step={0.1} value={strength} onChange={e => setStrength(Number(e.target.value))} /><output>{Math.round(strength * 100)}%</output></label>
      <ul className="auto">{list.map(i => <li key={i.id} data-off={!i.on || undefined}>
        <label><input type="checkbox" checked={i.on} onChange={e => change(i.id, x => ({ ...x, on: e.target.checked }))} /><span><b>{stamp(i.start)} {i.what}</b><small>{i.why}</small></span></label>
        <button className="ed-icon" aria-label={`Change ${i.what} at ${stamp(i.start)}`} aria-expanded={open === i.id} onClick={() => { const n = open === i.id ? "" : i.id; setOpen(n); if (n) onSeek(i.start + Math.min(Math.round(i.len / 2), ticks(0.4))); }}><Icon n="edit" size={18} /></button>
        {open === i.id ? <div className="auto-more">{isReel && reelAlternatives(i).length > 1 ? <label className="auto-style"><span>Effect style</span><select aria-label={`Effect style at ${stamp(i.start)}`} value={i.layer.effect} onChange={e => { const id = e.target.value; change(i.id, x => chooseReelAlternative(x, id)); onSeek(i.start + Math.min(Math.round(i.len / 2), ticks(0.4))); }}>{reelAlternatives(i).map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label> : null}<button className="chip" aria-label="0.1 seconds earlier" onClick={() => move(i, i.start - ticks(0.1))}>−0.1 s</button><button className="chip" aria-label="0.1 seconds later" onClick={() => move(i, i.start + ticks(0.1))}>+0.1 s</button>
          <button className="chip" onClick={() => move(i, head())}>To the playhead</button><button className="chip" onClick={() => setList(l => l.filter(x => x.id !== i.id))}>Remove</button><small>Lasts {sec(i.len).toFixed(1)} s</small></div> : null}
      </li>)}</ul>
      <button className="btn wide" disabled={!on || "error" in out} onClick={() => { if ("doc" in out) onAccept(out.doc, on); }}>Add {on}</button>
      {"error" in out && on ? <p className="warn" role="alert">{out.error}</p> : null}
      {known.burned || isReel ? null : <p className="meta">The timing of big words is an estimate.</p>}</>}
  </Sheet>;
}
