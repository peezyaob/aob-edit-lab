import { useEffect, useMemo, useState } from "react";
import { sec, ticks, type EditDoc, type Ticks } from "../lib/editModel";
import { MOST, addIdeas, retime, stamp, suggest, type Idea, type Known } from "../lib/autoPlace";
import { chooseReelAlternative, reelAlternatives, suggestReel } from "../lib/suggestReel";
import { ADVISOR_CATALOG, bestReelAt, REEL_FOCUS, REEL_MOODS, type ReelFocus, type ReelMood } from "../lib/reelAdvisor";
import { bestFinishAt, chooseFinishAlternative, isFinishCopy, suggestFinish, visibleFinishCount } from "../lib/finishAdvisor";
import { effectBudget } from "../lib/reelSpeech";
import { Sheet } from "./LayerSheets";
import { Icon } from "./icons";

// The list of suggested effects. Everything that is on shows in the preview, and nothing is in the edit until Add.
export function AutoSheet({ doc, known, head, onTrial, onAccept, onSeek, onClose, onBrowse }: { doc: EditDoc; known: Known; head: () => Ticks; onTrial: (d: EditDoc | null) => void; onAccept: (d: EditDoc, n: number) => void; onSeek: (t: Ticks) => void; onClose: () => void; onBrowse: () => void }) {
  const finished = isFinishCopy(doc, known);
  const plan = (mood: ReelMood = "clean") => finished ? suggestFinish(doc, known, mood) : suggestReel(doc, known, mood);
  const [standard] = useState(() => suggest(doc, { ...known, burned: finished }, Infinity)), [reel, setReel] = useState(() => plan());
  const [standardList, setStandardList] = useState<Idea[]>(() => standard.slice(0, MOST)), [reelList, setReelList] = useState<Idea[]>(() => reel);
  const [mode, setMode] = useState<"standard" | "reel" | "best">("reel"), [strength, setStrength] = useState(1), [open, setOpen] = useState("");
  const [planMood, setPlanMood] = useState<ReelMood>("clean"), [bestMood, setBestMood] = useState<ReelMood>("clean");
  const [focus, setFocus] = useState<ReelFocus>("auto"), [bestAt, setBestAt] = useState<Ticks>(0), [bestList, setBestList] = useState<Idea[]>([]);
  const isReel = mode === "reel", isBest = mode === "best";
  const budget = useMemo(() => finished ? { limit: 0, existing: 0, remaining: 0, pace: "unknown" as const } : effectBudget(doc, planMood), [doc, finished, planMood]), finishCount = visibleFinishCount(doc);
  const all = isBest ? bestList : isReel ? reel : standard, list = isBest ? bestList : isReel ? reelList : standardList;
  const setList = isBest ? setBestList : isReel ? setReelList : setStandardList, found = all.length;
  const showBest = (at: Ticks, f: ReelFocus, mood: ReelMood) => {
    const next = finished ? bestFinishAt(doc, known, at, mood) : bestReelAt(doc, known, at, f, mood);
    setBestAt(at); setBestList(next); setOpen("");
    if (next[0]) onSeek(next[0].start + Math.round(next[0].len / 2));
  };
  const changePlan = (mood: ReelMood) => {
    const next = plan(mood);
    setPlanMood(mood); setReel(next); setReelList(next); setOpen("");
  };
  const out = useMemo(() => addIdeas(doc, list, strength, finished), [doc, list, strength, finished]), on = list.filter(i => i.on).length;
  useEffect(() => { onTrial("doc" in out ? out.doc : null); }, [out]); // eslint-disable-line react-hooks/exhaustive-deps
  const change = (id: string, to: (i: Idea) => Idea) => setList(l => l.map(i => i.id === id ? to(i) : i));
  const move = (i: Idea, t: Ticks) => { const n = retime(doc, i, t); change(i.id, () => n); onSeek(n.start + Math.min(Math.round(n.len / 2), ticks(0.4))); };
  return <Sheet title="Suggested effects" onClose={onClose}>
    <div className="lib-tabs" role="group" aria-label="Suggestion style"><button aria-pressed={!isReel && !isBest} onClick={() => { setMode("standard"); setOpen(""); }}>Standard</button><button aria-pressed={isReel} onClick={() => { setMode("reel"); setOpen(""); }}>{finished ? "Finish polish" : "Reel effects"}</button><button aria-pressed={isBest} onClick={() => { setMode("best"); showBest(head(), focus, bestMood); }}>Best 3</button></div>
    <p className="meta">{finished && (isReel || isBest) ? "Gentle color only. Framing stays the same; check caption contrast before adding to this copy." : isBest ? "Ranked using the timeline and timed words. Pick one to preview; check the picture." : isReel ? "Based on the timed words, cuts, marked beats and Director notes. Preview before adding." : "This can't see the picture, so check that nothing covers a face."}</p>
    {isReel ? <label className="ctl-row"><span>Plan style</span><select className="auto-advisor-select" aria-label="Plan style" value={planMood} onChange={e => changePlan(e.target.value as ReelMood)}>{REEL_MOODS.map(([id, name]) => <option value={id} key={id}>{name}</option>)}</select></label> : null}
    {isReel ? <p className="meta auto-budget" role="status" aria-label="Effect plan count">{finished
      ? <><b>{on} selected</b> · {finishCount} color treatments on this copy. At most one is suggested automatically.</>
      : <><b>{on} selected</b> · {budget.existing} on timeline · up to {budget.limit} total.{budget.pace === "quick" ? " Quick caption pace." : budget.pace === "measured" ? " Measured caption pace." : ""}</>}</p> : null}
    {isBest ? <div className="auto-advisor">
      <div className="auto-moment"><b>At {stamp(bestAt)}</b><button className="chip" onClick={() => showBest(head(), focus, bestMood)}>Use playhead</button></div>
      {!finished ? <label className="ctl-row"><span>Effect type</span><select className="auto-advisor-select" aria-label="Effect type" value={focus} onChange={e => { const f = e.target.value as ReelFocus; setFocus(f); showBest(bestAt, f, bestMood); }}>{REEL_FOCUS.map(([id, name]) => <option value={id} key={id}>{name}</option>)}</select></label> : null}
      <label className="ctl-row"><span>Style</span><select className="auto-advisor-select" aria-label="Recommendation style" value={bestMood} onChange={e => { const m = e.target.value as ReelMood; setBestMood(m); showBest(bestAt, focus, m); }}>{REEL_MOODS.map(([id, name]) => <option value={id} key={id}>{name}</option>)}</select></label>
    </div> : null}
    {all.length > MOST ? <p className="meta">First {MOST} of {all.length}. Add them, then open this again for the rest.</p> : null}
    {!found ? <p className="meta">{finished && isBest ? "No clear stretch here. Move the playhead to try again." : finished && isReel ? finishCount ? "This copy already has a color treatment. No more are needed automatically." : "No clear stretch for finish polish. Try Best 3 at another moment or browse effects." : isBest ? "No suitable effect at this moment. Try a different time or effect type." : isReel ? budget.remaining === 0 ? "The automatic effect budget is already used. You can still choose Best 3 or browse effects." : "No clear moments for Reel effects. You can still add any effect from the editor." : "Nothing to suggest here."}</p> : !list.length ? <p className="meta">You removed every suggestion.</p> : <>
      <label className="ctl-row" htmlFor="auto-strength"><span>Strength</span><input id="auto-strength" type="range" min={0.4} max={1.6} step={0.1} value={strength} onChange={e => setStrength(Number(e.target.value))} /><output>{Math.round(strength * 100)}%</output></label>
      {isBest ? <ul className="auto auto-best" role="radiogroup" aria-label="Best effect recommendations">{list.map((i, index) => <li key={i.id}><label><input type="radio" name="best-reel" checked={i.on} onChange={() => { setBestList(l => l.map(x => ({ ...x, on: x.id === i.id }))); onSeek(i.start + Math.round(i.len / 2)); }} /><span><b>{i.what}{index === 0 ? " · Recommended" : ""}</b><small>{i.why}</small>{i.layer.text ? <small className="auto-words">“{i.layer.text}”</small> : null}</span></label></li>)}</ul> : <ul className="auto">{list.map(i => <li key={i.id} data-off={!i.on || undefined}>
        <label><input type="checkbox" checked={i.on} onChange={e => change(i.id, x => ({ ...x, on: e.target.checked }))} /><span><b>{stamp(i.start)} {i.what}</b><small>{i.why}</small></span></label>
        <button className="ed-icon" aria-label={`Change ${i.what} at ${stamp(i.start)}`} aria-expanded={open === i.id} onClick={() => { const n = open === i.id ? "" : i.id; setOpen(n); if (n) onSeek(i.start + Math.min(Math.round(i.len / 2), ticks(0.4))); }}><Icon n="edit" size={18} /></button>
        {open === i.id ? <div className="auto-more">{isReel && reelAlternatives(i).length > 1 ? <label className="auto-style"><span>Effect style</span><select aria-label={`Effect style at ${stamp(i.start)}`} value={i.layer.effect} onChange={e => { const id = e.target.value; change(i.id, x => finished ? chooseFinishAlternative(x, id) : chooseReelAlternative(x, id)); onSeek(i.start + Math.min(Math.round(i.len / 2), ticks(0.4))); }}>{reelAlternatives(i).map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label> : null}{!finished || !isReel ? <><button className="chip" aria-label="0.1 seconds earlier" onClick={() => move(i, i.start - ticks(0.1))}>−0.1 s</button><button className="chip" aria-label="0.1 seconds later" onClick={() => move(i, i.start + ticks(0.1))}>+0.1 s</button>
          <button className="chip" onClick={() => move(i, head())}>To the playhead</button></> : null}<button className="chip" onClick={() => setList(l => l.filter(x => x.id !== i.id))}>Remove</button><small>Lasts {sec(i.len).toFixed(1)} s</small></div> : null}
      </li>)}</ul>}
      <button className="btn wide" disabled={!on || "error" in out} onClick={() => { if ("doc" in out) onAccept(out.doc, on); }}>{isBest ? "Add selected effect" : isReel ? finished ? "Add finish" : `Apply plan · ${on}` : `Add ${on}`}</button>
      {"error" in out && on ? <p className="warn" role="alert">{out.error}</p> : null}
      {finished || isReel || isBest ? null : <p className="meta">The timing of big words is an estimate.</p>}</>}
    {isReel || isBest ? <button className="chip wide" onClick={onBrowse}>Browse all {ADVISOR_CATALOG.length} effects</button> : null}
  </Sheet>;
}

