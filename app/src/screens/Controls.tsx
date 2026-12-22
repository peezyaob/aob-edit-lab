import { useState } from "react";
import {
  TB, CAP_DEFAULT, setFx, sampleKeys, keyAt, setCapStyle, motionPreset, sec, clipStart,
  type Clip, type ClipFx, type EditDoc, type Key, type Ticks,
} from "../lib/editModel";
import { REVISIONS, propose, type Proposal, type RevisionId } from "../lib/revisions";
import { tool } from "../lib/registry";

// Batch 3: one bottom sheet with Frame, Motion, Captions, Layers, Audio and Color.
// Every change goes through the edit model, so Undo, Reset and the export all see it.

type Result = ReturnType<typeof setFx>;
type Edit = { live: (r: Result) => void; begin: () => void; end: () => void; apply: (r: Result, say?: string) => void };
const TABS = ["Frame", "Motion", "Captions", "Layers", "Audio", "Color", "Transitions"] as const;
type Tab = typeof TABS[number];

function Slider(p: { label: string; min: number; max: number; step: number; value: number; fmt?: (v: number) => string;
  onLive: (v: number) => void; e: Edit; disabled?: boolean }) {
  const id = "s-" + p.label.replace(/\W+/g, "-").toLowerCase();
  return <label className="ctl-row" htmlFor={id}>
    <span>{p.label}</span>
    <input id={id} type="range" min={p.min} max={p.max} step={p.step} value={p.value} disabled={p.disabled}
      onPointerDown={p.e.begin} onKeyDown={p.e.begin} onPointerUp={p.e.end} onKeyUp={p.e.end} onBlur={p.e.end}
      onChange={ev => p.onLive(Number(ev.target.value))} />
    <output>{p.fmt ? p.fmt(p.value) : p.value}</output>
  </label>;
}
function Seg<T extends string>(p: { value: T; options: { v: T; label: string; off?: string }[]; onPick: (v: T) => void; label: string }) {
  return <div className="seg" role="radiogroup" aria-label={p.label}>
    {p.options.map(o => <button key={o.v} role="radio" aria-checked={p.value === o.v} className={p.value === o.v ? "on" : ""}
      disabled={!!o.off} title={o.off} onClick={() => p.onPick(o.v)}>{o.label}</button>)}
  </div>;
}
const Off = ({ why }: { why: string }) => <p className="meta off">{why}</p>;
const pct = (v: number) => Math.round(v * 100) + "%";

export function ControlSheet(p: { doc: EditDoc; sel?: Clip; peaks: number[] | null; e: Edit; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>("Frame");
  const [all, setAll] = useState(false);
  const { doc, sel, e } = p;
  const target: string[] | "all" = all ? "all" : sel ? [sel.id] : [];
  const fx: ClipFx = sel?.fx || {};
  const none = !all && !sel;
  const fxSet = (patch: Partial<ClipFx>) => setFx(doc, target, patch);
  // Start/end values are the motion at the clip's own first and last frame.
  const keys: Key[] = sel ? [{ t: sel.in, ...sampleKeys(fx, sel.in) }, { t: sel.out, ...sampleKeys(fx, sel.out) }] : [];
  const editKey = (which: 0 | 1, patch: Partial<Key>) => {
    if (!sel) return { error: "Pick a clip first." } as Result;
    return setFx(doc, [sel.id], { keys: keyAt(fx, which === 0 ? sel.in : sel.out, patch) });
  };
  const resetTab = () => {
    if (tab === "Captions") return e.apply(setCapStyle(doc, null), "Captions back to the default style.");
    const patch: Record<Tab, Partial<ClipFx>> = {
      Frame: { fit: undefined, focalX: undefined, focalY: undefined }, Motion: { keys: undefined, ease: undefined },
      Audio: { gain: undefined, mute: undefined, fadeIn: undefined, fadeOut: undefined }, Color: { look: undefined, amount: undefined },
      Captions: {}, Layers: {}, Transitions: {},
    };
    e.apply(fxSet(patch[tab]), `${tab} reset${all ? " on every clip" : " on this clip"}.`);
  };
  const peakIn = (c?: Clip) => {
    if (!c || !p.peaks?.length) return 0;
    let m = 0; for (let i = Math.floor(sec(c.in) * 20); i < Math.ceil(sec(c.out) * 20) && i < p.peaks.length; i++) m = Math.max(m, p.peaks[i]);
    return m;
  };
  const clipping = sel && !fx.mute && peakIn(sel) * (fx.gain ?? 1) > 0.99;
  const grade = tool("color", "grade");

  return <div className="sheet" role="dialog" aria-label="Edit controls">
    <div className="sheet-head">
      <div className="tabs6" role="tablist">{TABS.map(t =>
        <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>{t}</button>)}</div>
      <button className="ed-icon" aria-label="Close controls" onClick={p.onClose}>✕</button>
    </div>
    {tab !== "Captions" && tab !== "Layers" && tab !== "Transitions" ? <div className="scope">
      <Seg label="Apply to" value={all ? "all" : "one"} onPick={v => setAll(v === "all")}
        options={[{ v: "one", label: "This clip", off: sel ? undefined : "Tap a clip on the timeline first" }, { v: "all", label: "All clips" }]} />
      <button className="chip" onClick={resetTab} disabled={none}>Reset</button>
    </div> : null}
    {none && tab !== "Captions" && tab !== "Layers" && tab !== "Transitions" ? <p className="meta">Tap a clip on the timeline, or choose All clips.</p> : null}

    {tab === "Frame" ? <div className="ctl">
      <Seg label="Frame" value={fx.fit || "fill"} onPick={v => e.apply(fxSet({ fit: v }))}
        options={[{ v: "fill", label: "Fill" }, { v: "fit", label: "Fit" }]} />
      <Slider label="Focus left–right" min={0} max={1} step={0.01} value={fx.focalX ?? 0.5} fmt={pct} e={e} disabled={none || fx.fit === "fit"}
        onLive={v => e.live(fxSet({ focalX: v }))} />
      <Slider label="Focus top–bottom" min={0} max={1} step={0.01} value={fx.focalY ?? 0.5} fmt={pct} e={e} disabled={none || fx.fit === "fit"}
        onLive={v => e.live(fxSet({ focalY: v }))} />
      <Off why="Face tracking isn't available yet, so set the focus by hand." />
    </div> : null}

    {tab === "Motion" ? <div className="ctl">
      <div className="chips">{(["none", "push", "pull", "pan-left", "pan-right"] as const).map(k =>
        <button key={k} className="chip" disabled={none} onClick={() => {
          if (all) { e.apply(applyEach(doc, k)); return; }
          if (sel) e.apply(setFx(doc, [sel.id], { keys: motionPreset(sel, k) }));
        }}>{{ none: "No motion", push: "Push in", pull: "Pull out", "pan-left": "Pan left", "pan-right": "Pan right" }[k]}</button>)}</div>
      <Seg label="Easing" value={fx.ease || "linear"} onPick={v => e.apply(fxSet({ ease: v }))}
        options={[{ v: "linear", label: "Linear" }, { v: "ease", label: "Ease" }]} />
      {sel && !all ? <>
        <h4>Start of clip</h4>
        <Slider label="Scale" min={0.5} max={2} step={0.01} value={keys[0]?.s ?? 1} fmt={pct} e={e} onLive={v => e.live(editKey(0, { s: v }))} />
        <Slider label="Left–right" min={-0.5} max={0.5} step={0.01} value={keys[0]?.x ?? 0} fmt={pct} e={e} onLive={v => e.live(editKey(0, { x: v }))} />
        <Slider label="Up–down" min={-0.5} max={0.5} step={0.01} value={keys[0]?.y ?? 0} fmt={pct} e={e} onLive={v => e.live(editKey(0, { y: v }))} />
        <Slider label="Opacity" min={0} max={1} step={0.01} value={keys[0]?.o ?? 1} fmt={pct} e={e} onLive={v => e.live(editKey(0, { o: v }))} />
        <h4>End of clip</h4>
        <Slider label="Scale " min={0.5} max={2} step={0.01} value={keys[keys.length - 1]?.s ?? 1} fmt={pct} e={e} onLive={v => e.live(editKey(1, { s: v }))} />
        <Slider label="Left–right " min={-0.5} max={0.5} step={0.01} value={keys[keys.length - 1]?.x ?? 0} fmt={pct} e={e} onLive={v => e.live(editKey(1, { x: v }))} />
        <Slider label="Up–down " min={-0.5} max={0.5} step={0.01} value={keys[keys.length - 1]?.y ?? 0} fmt={pct} e={e} onLive={v => e.live(editKey(1, { y: v }))} />
        <Slider label="Opacity " min={0} max={1} step={0.01} value={keys[keys.length - 1]?.o ?? 1} fmt={pct} e={e} onLive={v => e.live(editKey(1, { o: v }))} />
      </> : <Off why="Pick one clip to set its start and end positions." />}
    </div> : null}

    {tab === "Captions" ? (!doc.captions.length ? <Off why="This version has no caption timings to style." /> : <div className="ctl">
      <Slider label="Size" min={0.6} max={1.8} step={0.05} value={(doc.capStyle || CAP_DEFAULT).size} fmt={pct} e={e} onLive={v => e.live(setCapStyle(doc, { size: v }))} />
      <Slider label="Height on screen" min={0.1} max={0.9} step={0.01} value={(doc.capStyle || CAP_DEFAULT).anchor} fmt={pct} e={e} onLive={v => e.live(setCapStyle(doc, { anchor: v }))} />
      <Seg label="Lines" value={String((doc.capStyle || CAP_DEFAULT).lines) as "1" | "2"} onPick={v => e.apply(setCapStyle(doc, { lines: v === "1" ? 1 : 2 }))}
        options={[{ v: "2", label: "Two lines" }, { v: "1", label: "One line" }]} />
      <Seg label="Background" value={(doc.capStyle || CAP_DEFAULT).bg ? "on" : "off"} onPick={v => e.apply(setCapStyle(doc, { bg: v === "on" }))}
        options={[{ v: "on", label: "Dark box" }, { v: "off", label: "Outline" }]} />
      <div className="chips" aria-label="Emphasis color">{[["#C9AA62", "Gold"], ["#8A2E48", "Burgundy"], ["#F3EBDD", "Cream"]].map(([c, n]) =>
        <button key={c} className={(doc.capStyle || CAP_DEFAULT).emphasis === c ? "chip on" : "chip"} onClick={() => e.apply(setCapStyle(doc, { emphasis: c }))}>
          <i className="swatch" style={{ background: c }} />{n}</button>)}</div>
      <button className="chip" onClick={resetTab}>Reset captions</button>
      <Off why="Highlight is per phrase: this render has no word-by-word timings. The words stay exactly as typed." />
      <Off why="Captions are already burned into this render, so these styled captions show on top of them in the export. Use them on versions without captions." />
    </div>) : null}

    {tab === "Layers" ? <div className="ctl layers">
      <div className="layer"><b>Captions</b><span className="meta">{doc.captions.length ? `${doc.captions.length} phrases` : "None"}</span></div>
      <div className="layer off"><b>Graphics and titles</b><span className="meta">Not in the editor yet: titles render on the server.</span></div>
      <div className="layer off"><b>B-roll</b><span className="meta">No B-roll library is connected to the Studio yet.</span></div>
      <div className="layer"><b>Footage</b><span className="meta">{doc.clips.length} clip{doc.clips.length > 1 ? "s" : ""} from {doc.base.label}</span></div>
      {sel ? <button className="btn ghost wide" onClick={() => e.apply(setFx(doc, [sel.id], sel.fx ? {} : null, { locked: !sel.locked }),
        sel.locked ? "Clip unlocked." : "Clip locked. Edits and one-tap revisions leave it alone.")}>{sel.locked ? "Unlock this clip" : "Lock this clip"}</button>
        : <Off why="Tap a clip to lock it." />}
    </div> : null}

    {tab === "Audio" ? <div className="ctl">
      <Slider label="Volume" min={0} max={2} step={0.05} value={fx.gain ?? 1} fmt={pct} e={e} disabled={none} onLive={v => e.live(fxSet({ gain: v }))} />
      {clipping ? <p className="warn">This clip will distort at this volume. Lower it below {pct(0.99 / Math.max(0.01, peakIn(sel)))}.</p> : null}
      <Seg label="Sound" value={fx.mute ? "off" : "on"} onPick={v => e.apply(fxSet({ mute: v === "off" }))}
        options={[{ v: "on", label: "Sound on" }, { v: "off", label: "Mute" }]} />
      <Slider label="Fade in" min={0} max={3} step={0.1} value={sec(fx.fadeIn || 0)} fmt={v => v.toFixed(1) + " s"} e={e} disabled={none} onLive={v => e.live(fxSet({ fadeIn: Math.round(v * TB) }))} />
      <Slider label="Fade out" min={0} max={3} step={0.1} value={sec(fx.fadeOut || 0)} fmt={v => v.toFixed(1) + " s"} e={e} disabled={none} onLive={v => e.live(fxSet({ fadeOut: Math.round(v * TB) }))} />
      <p className="meta">Previews at up to 100%; the export uses the full volume. {p.peaks ? "" : "The sound wave is still loading."}</p>
      <Off why="Music mix and speech ducking aren't available: this draft is one finished render with the sound already mixed." />
    </div> : null}

    {tab === "Transitions" ? <div className="ctl">
      {!sel || clipStart(doc, sel.id) === 0 ? <p className="meta">Split the timeline and select a clip after the first to add a transition.</p> : <>
      <h4>Into the selected clip</h4>
      <Seg label="Transition" value={sel?.into || "cut"} onPick={v => sel && e.apply(setFx(doc, [sel.id], sel.fx ? {} : null, { into: v as "cut" | "dip" }))}
        options={[{ v: "cut", label: "Cut" }, { v: "dip", label: "Dip to black", off: !sel || clipStart(doc, sel.id) === 0 ? "Pick a clip after the first one" : undefined },
          { v: "dissolve" as "cut", label: "Dissolve", off: "Needs extra footage around each cut (handles). This render has none." }]} />
      </>}
    </div> : null}

    {tab === "Color" ? <div className="ctl">
      <Seg label="Look" value={fx.look || "original"} onPick={v => e.apply(fxSet({ look: v, amount: fx.amount ?? 1 }))}
        options={[{ v: "original", label: "Original" }, { v: "mono", label: "Mono" },
          { v: "grade", label: "Light grade", off: grade && (grade.status === "working" || grade.status === "approximate") ? undefined : "Not available" }]} />
      <Slider label="Strength" min={0} max={1} step={0.05} value={fx.amount ?? 1} fmt={pct} e={e} disabled={none || !fx.look || fx.look === "original"}
        onLive={v => e.live(fxSet({ amount: v }))} />
      {fx.look === "grade" ? <Off why="Light grade is an approximation of the server's grade." /> : null}
    </div> : null}
  </div>;
}

function applyEach(doc: EditDoc, k: Parameters<typeof motionPreset>[1]) {
  let d = doc;
  for (const c of doc.clips) { if (c.locked) continue; const r = setFx(d, [c.id], { keys: motionPreset(c, k) }); if ("doc" in r) d = r.doc; }
  return { doc: d } as Result;
}

export function RevisionPanel(p: { doc: EditDoc; peaks: number[] | null; onTrial: (d: EditDoc | null) => void;
  onAccept: (d: EditDoc, label: string) => void; onSeek: (t: Ticks) => void; onClose: () => void }) {
  const [prop, setProp] = useState<Proposal | null>(null);
  function pick(id: RevisionId) { const r = propose(p.doc, id, p.peaks); setProp(r); p.onTrial("doc" in r ? r.doc : null); }
  const clock = (t: Ticks) => `${Math.floor(sec(t) / 60)}:${(sec(t) % 60).toFixed(1).padStart(4, "0")}`;
  return <div className="sheet" role="dialog" aria-label="One-tap revisions">
    <div className="sheet-head"><strong>One-tap revisions</strong>
      <button className="ed-icon" aria-label="Close revisions" onClick={() => { p.onTrial(null); p.onClose(); }}>✕</button></div>
    <div className="chips">{REVISIONS.map(r => <button key={r.id} className={prop?.id === r.id ? "chip on" : "chip"} onClick={() => pick(r.id)}>{r.label}</button>)}</div>
    {prop ? ("none" in prop ? <p className="meta">{prop.none}</p> : <>
      <p className="meta">Previewing “{prop.label}”. Nothing is saved until you accept. Locked clips are left alone.</p>
      <ul className="changes">{prop.changes.map((c, i) => <li key={i}><button className="link" onClick={() => p.onSeek(c.at)}>{clock(c.at)}</button> {c.text}</li>)}</ul>
      <div className="ed-tools two">
        <button className="btn ghost" onClick={() => { setProp(null); p.onTrial(null); }}>Reject</button>
        <button className="btn" onClick={() => { p.onAccept(prop.doc, prop.label); setProp(null); }}>Accept</button>
      </div>
    </>) : <p className="meta">Pick one to see exactly what it would change. Undo takes back an accepted one.</p>}
  </div>;
}
