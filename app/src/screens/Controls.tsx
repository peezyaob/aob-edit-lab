import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  TB, CAP_DEFAULT, setFx, setSpeed, sampleKeys, keyAt, setCapStyle, motionPreset, sec, clipLen, clipStart, ticks,
  DISSOLVE, NO_DISSOLVE, RAMP_MOST, dissolveFor, rampPoints, rampPreset, setDissolve, setRamp, speedAt, type Pace, type RampKind, type Clip, type ClipFx, type Into, type EditDoc, type Key, type Ticks,
} from "../lib/editModel";
import { REVISIONS, propose, type Proposal, type RevisionId } from "../lib/revisions";
import { colorOf } from "../lib/color";
import { ColorLab, type Eye } from "./ColorLab";

// Batch 3: one bottom sheet with Frame, Motion, Captions, Layers, Audio and Color.
// Every change goes through the edit model, so Undo, Reset and the export all see it.

type Result = ReturnType<typeof setFx>;
export type Edit = { live: (r: Result) => void; begin: () => void; end: () => void; apply: (r: Result, say?: string) => void; latest?: () => EditDoc | undefined };
const TABS = ["Frame", "Motion", "Captions", "Audio", "Color", "Speed", "Transitions"] as const;
export type Tab = typeof TABS[number];

export function Slider(p: { label: string; min: number; max: number; step: number; value: number; fmt?: (v: number) => string;
  onLive: (v: number) => void; e: Edit; disabled?: boolean }) {
  const id = "s-" + p.label.replace(/\W+/g, "-").toLowerCase();
  return <label className="ctl-row" htmlFor={id}>
    <span>{p.label}</span>
    <input id={id} type="range" min={p.min} max={p.max} step={p.step} value={p.value} disabled={p.disabled}
      onPointerDown={p.e.begin} onKeyDown={ev => { if (!ev.repeat) p.e.begin(); }} onPointerUp={p.e.end} onKeyUp={p.e.end} onBlur={p.e.end}
      onChange={ev => p.onLive(Number(ev.target.value))} />
    <output>{p.fmt ? p.fmt(p.value) : p.value}</output>
  </label>;
}
export function Seg<T extends string>(p: { value: T; options: { v: T; label: string; off?: string }[]; onPick: (v: T) => void; label: string }) {
  return <div className="seg" role="radiogroup" aria-label={p.label}>
    {p.options.map(o => <button key={o.v} role="radio" aria-checked={p.value === o.v} className={p.value === o.v ? "on" : ""}
      disabled={!!o.off} title={o.off} onClick={() => p.onPick(o.v)}>{o.label}</button>)}
  </div>;
}
const Off = ({ why }: { why: string }) => <p className="meta off">{why}</p>;
const pct = (v: number) => Math.round(v * 100) + "%";

export function ControlSheet(p: { doc: EditDoc; sel?: Clip; peaks: number[] | null; e: Edit; onClose: () => void; start?: Tab; at?: Ticks; burned?: boolean; colorOk?: boolean; pro?: boolean; eye?: Eye }) {
  const [tab, setTab] = useState<Tab>(p.start || "Frame");
  const [spot, setSpot] = useState<"start" | "here" | "end">("start");
  const [all, setAll] = useState(false);
  const { doc, sel, e } = p;
  const target: string[] | "all" = all ? "all" : sel ? [sel.id] : [];
  const fx: ClipFx = (sel || (all ? doc.clips[0] : undefined))?.fx || {};
  const none = !all && !sel;
  const fxSet = (patch: Partial<ClipFx>) => setFx(doc, target, patch);
  // Start and end are the clip's own first and last frame; "Playhead" is the frame on screen.
  const here = sel && p.at !== undefined && p.at >= sel.in && p.at < sel.out ? p.at : undefined;
  const when = !sel ? 0 : spot === "end" ? sel.out : spot === "here" && here !== undefined ? here : sel.in;
  const now = sampleKeys(fx, when);
  const editKey = (patch: Partial<Key>) => {
    if (!sel) return { error: "Pick a clip first." } as Result;
    return setFx(doc, [sel.id], { keys: keyAt(fx, when, patch) });
  };
  const resetTab = () => {
    if (tab === "Captions") return e.apply(setCapStyle(doc, null), "Captions back to the default style.");
    if (tab === "Speed") return e.apply(setSpeed(doc, target, 1), "Speed back to normal.");
    const patch: Record<Tab, Partial<ClipFx>> = {
      Frame: { fit: undefined, focalX: undefined, focalY: undefined }, Motion: { keys: undefined, ease: undefined },
      Audio: { gain: undefined, mute: undefined, fadeIn: undefined, fadeOut: undefined }, Color: colorOf(),
      Captions: {}, Speed: {}, Transitions: {},
    };
    e.apply(fxSet(patch[tab]), `${tab} reset${all ? " on every clip" : " on this clip"}.`);
  };
  const peakIn = (c?: Clip) => {
    if (!c || c.media || !p.peaks?.length) return 0;
    let m = 0; for (let i = Math.floor(sec(c.in) * 20); i < Math.ceil(sec(c.out) * 20) && i < p.peaks.length; i++) m = Math.max(m, p.peaks[i]);
    return m;
  };
  const clipping = sel && !fx.mute && peakIn(sel) * (fx.gain ?? 1) > 0.99;

  const nth = sel ? doc.clips.indexOf(sel) : -1, room = nth > 0 ? dissolveFor(doc, nth, sel!.dissolve || DISSOLVE.usual) : null, noDissolve = room?.why ? NO_DISSOLVE[room.why] : undefined;

  // Bring the open tab into the bar once. Doing it on every render moved the sheet under a finger.
  const tabs = useRef<HTMLDivElement>(null); useLayoutEffect(() => { const bar = tabs.current, on = bar?.querySelector<HTMLElement>("[aria-selected=true]"); if (bar && on) bar.scrollLeft += on.getBoundingClientRect().left + on.offsetWidth / 2 - bar.getBoundingClientRect().left - bar.clientWidth / 2; }, []);
  return <div className="sheet" role="dialog" aria-label="Edit controls">
    <div className="sheet-head">
      <div className="tabs6" role="tablist" ref={tabs}>{TABS.map(t =>
        <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>{t}</button>)}</div>
      <button className="ed-icon" aria-label="Close controls" onClick={p.onClose}>✕</button>
    </div>
    {tab !== "Captions" && tab !== "Transitions" ? <div className="scope">
      <Seg label="Apply to" value={all ? "all" : "one"} onPick={v => setAll(v === "all")}
        options={[{ v: "one", label: "This clip", off: sel ? undefined : "Tap a clip on the timeline first" }, { v: "all", label: "All clips" }]} />
      <button className="chip" onClick={resetTab} disabled={none}>Reset</button>
    </div> : null}
    {none && tab !== "Captions" && tab !== "Transitions" ? <p className="meta">Tap a clip on the timeline, or choose All clips.</p> : null}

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
        <Seg label="Moment" value={spot} onPick={setSpot} options={[{ v: "start", label: "Start" }, { v: "here", label: "Playhead", off: here === undefined ? "Move the playhead inside this clip" : undefined }, { v: "end", label: "End" }]} />
        <Slider label="Scale" min={0.5} max={3} step={0.01} value={now.s} fmt={pct} e={e} onLive={v => e.live(editKey({ s: v }))} />
        <Slider label="Left–right" min={-0.5} max={0.5} step={0.01} value={now.x} fmt={pct} e={e} onLive={v => e.live(editKey({ x: v }))} />
        <Slider label="Up–down" min={-0.5} max={0.5} step={0.01} value={now.y} fmt={pct} e={e} onLive={v => e.live(editKey({ y: v }))} />
        <Slider label="Opacity" min={0} max={1} step={0.01} value={now.o} fmt={pct} e={e} onLive={v => e.live(editKey({ o: v }))} />
        <p className="meta">{fx.keys?.length ? `${fx.keys.length} keyframe${fx.keys.length > 1 ? "s" : ""} on this clip.` : "Moving a slider sets a keyframe at that moment."}</p>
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
      <Seg label="Highlight" value={doc.capStyle?.words ? "word" : "phrase"} onPick={v => e.apply(setCapStyle(doc, { words: v === "word" }))} options={[{ v: "phrase", label: "Whole phrase" }, { v: "word", label: "Word by word" }]} />
      {doc.capStyle?.words ? <Off why="Phrases are timed from the sound. Single words are estimated from their length, so one may light up slightly early or late." /> : null}
      {p.burned ? <Off why="This finished version already has captions in the picture, so styled ones sit on top of them. To replace them, start from the original footage (AI Tools)." /> : null}
    </div>) : null}

    {tab === "Audio" ? <div className="ctl">
      <Slider label="Volume" min={0} max={2} step={0.05} value={fx.gain ?? 1} fmt={pct} e={e} disabled={none} onLive={v => e.live(fxSet({ gain: v }))} />
      {clipping ? <p className="warn">This clip will distort at this volume. Lower it below {pct(0.99 / Math.max(0.01, peakIn(sel)))}.</p> : null}
      <Seg label="Sound" value={fx.mute ? "off" : "on"} onPick={v => e.apply(fxSet({ mute: v === "off" }))}
        options={[{ v: "on", label: "Sound on" }, { v: "off", label: "Mute" }]} />
      <Slider label="Fade in" min={0} max={3} step={0.1} value={sec(fx.fadeIn || 0)} fmt={v => v.toFixed(1) + " s"} e={e} disabled={none} onLive={v => e.live(fxSet({ fadeIn: Math.round(v * TB) }))} />
      <Slider label="Fade out" min={0} max={3} step={0.1} value={sec(fx.fadeOut || 0)} fmt={v => v.toFixed(1) + " s"} e={e} disabled={none} onLive={v => e.live(fxSet({ fadeOut: Math.round(v * TB) }))} />
      {p.peaks ? null : <p className="meta">The sound wave is still loading.</p>}
    </div> : null}

    {tab === "Transitions" ? <div className="ctl">
      {!sel || clipStart(doc, sel.id) === 0 ? <p className="meta">Split the timeline and select a clip after the first to add a transition.</p> : <>
      <h4>Into the selected clip</h4>
      <Seg<Into | "dissolve"> label="Transition" value={sel.dissolve ? "dissolve" : sel.into || "cut"} onPick={v => e.apply(v === "dissolve" ? setDissolve(doc, sel.id, sel.dissolve || DISSOLVE.usual) : setFx(doc, [sel.id], sel.fx ? {} : null, { into: v, dissolve: undefined }))}
        options={[{ v: "cut", label: "Cut" }, { v: "dissolve", label: "Dissolve", off: sel.dissolve ? undefined : noDissolve }, { v: "dip", label: "Dip to black" }, { v: "flash", label: "Flash" }, { v: "zoom", label: "Zoom" }]} />
      {sel.dissolve ? <><Slider label="Length" min={0.2} max={sec(DISSOLVE.most)} step={0.1} value={sec(sel.dissolve)} fmt={v => v.toFixed(1) + " s"} e={e} onLive={v => e.live(setDissolve(doc, sel.id, ticks(v)))} />
        {!room ? null : room.why ? <p className="warn" role="status">It plays as a plain cut right now. {NO_DISSOLVE[room.why]}</p> : room.before + room.after < room.want - ticks(0.04) ? <p className="warn" role="status">{room.short ? <>One of these clips is short, and a dissolve uses at most half of a clip, so it lasts {sec(room.before + room.after).toFixed(1)} s.</> : <>There is only {sec(room.before + room.after).toFixed(1)} s of spare footage at this cut, so the dissolve lasts {sec(room.before + room.after).toFixed(1)} s. Trim either clip to give it more.</>}</p> : null}
        <Off why="Both clips play at once around the cut, using footage you trimmed off, and their sound crosses over. The cut, captions, music and length don't move." /></>
        : noDissolve ? <Off why={"No dissolve here: " + noDissolve} /> : null}
      <Off why="Transitions never change how long the video is, so the sound stays lined up." />
      </>}
    </div> : null}

    {tab === "Speed" ? <div className="ctl">
      <Seg label="Speed" value={sel?.ramp ? "" : String(sel?.speed || 1)} onPick={v => e.apply(setSpeed(doc, target, Number(v)), `Speed ${v}x.`)}
        options={["0.5", "0.75", "1", "1.25", "1.5", "2"].map(v => ({ v, label: v + "x", off: none ? "Tap a clip first" : undefined }))} />
      <Slider label="Fine tune" min={0.25} max={4} step={0.05} value={sel?.speed || 1} fmt={v => sel?.ramp ? "curve" : v.toFixed(2) + "x"} e={e} disabled={none} onLive={v => e.live(setSpeed(doc, target, v))} />
      <h4>Change speed along the clip</h4>
      <div className="chips" role="group" aria-label="Speed curves">{(Object.keys(RAMP_NAME) as RampKind[]).map(k => { const on = !!sel?.ramp && !all && JSON.stringify(rampPreset(sel, k)) === JSON.stringify(sel.ramp);
        return <button key={k} className={on ? "chip on" : "chip"} aria-pressed={on} disabled={none} onClick={() => e.apply(setRamp(doc, target, k), RAMP_NAME[k] + ".")}>{RAMP_NAME[k]}</button>; })}</div>
      {sel?.ramp && !all && p.pro !== false ? <Curve key={sel.id} doc={doc} c={sel} e={e} at={here} /> : null}
      {sel && !all ? <p className="meta">This clip now lasts {sec(clipLen(sel)).toFixed(1)} s. {sel.ramp ? "" : "The voice keeps its pitch."}</p> : null}
      {sel?.ramp || (all && doc.clips.some(c => c.ramp)) ? <Off why="While the speed is changing, the clip's own sound is muted, because it wouldn't stretch cleanly. It plays where the speed holds. Music and added sound play on." /> : null}
    </div> : null}

    {tab === "Color" ? <ColorLab doc={doc} fx={fx} target={target} none={none} e={e} pro={p.pro !== false} colorOk={p.colorOk !== false} eye={p.eye} /> : null}
  </div>;
}

const RAMP_NAME: Record<RampKind, string> = { up: "Ramp up", down: "Ramp down", middle: "Slow in the middle" };
/** The points of a speed curve: pick one, set its speed and where it sits. Points at the clip's two ends only change speed. */
function Curve({ doc, c, e, at }: { doc: EditDoc; c: Clip; e: Edit; at?: Ticks }) {
  const pts = rampPoints(c), [pick, setPick] = useState(1), i = Math.min(pick, pts.length - 1), pt = pts[i], end = i === 0 || i === pts.length - 1, len = c.out - c.in, gap = Math.max(1, Math.round(len * 0.02));
  const put = (list: Pace[]) => setRamp(doc, [c.id], list), swap = (n: Partial<Pace>) => put(pts.map((x, k) => k === i ? { ...x, ...n } : x));
  const x = (t: Ticks) => ((t - c.in) / len) * 100, y = (v: number) => 38 - ((Math.log2(v) + 2) / 4) * 36, spot = at !== undefined && pts.every(q => Math.abs(q.t - at) >= gap) ? at : undefined;
  function more() { // at the playhead when it's in this clip, or else in the widest gap
    let k = 1; for (let n = 2; n < pts.length; n++) if (pts[n].t - pts[n - 1].t > pts[k].t - pts[k - 1].t) k = n;
    const t = spot ?? Math.round((pts[k].t + pts[k - 1].t) / 2), list = [...pts, { t, v: Math.round(speedAt(c, t) * 20) / 20 }].sort((a, b) => a.t - b.t); e.apply(put(list), "Point added."); setPick(list.findIndex(q => q.t === t));
  }
  return <div className="pace">
    <svg viewBox="0 0 100 40" preserveAspectRatio="none" role="img" aria-label={"Speed curve: " + pts.map(q => q.v.toFixed(2) + "x").join(", ")}><path className="mid" d={`M0 ${y(1)}H100`} /><path d={"M" + pts.map(q => `${x(q.t)} ${y(q.v)}`).join("L")} /></svg>
    <Seg label="Point" value={String(i)} onPick={v => setPick(Number(v))} options={pts.map((q, k) => ({ v: String(k), label: k === 0 ? "Start" : k === pts.length - 1 ? "End" : String(k) }))} />
    <Slider label="Speed here" min={0.25} max={4} step={0.05} value={pt.v} fmt={v => v.toFixed(2) + "x"} e={e} onLive={v => e.live(swap({ v }))} />
    {end ? null : <Slider label="Where" min={0.02} max={0.98} step={0.01} value={(pt.t - c.in) / len} fmt={pct} e={e} onLive={v => e.live(swap({ t: Math.max(pts[i - 1].t + gap, Math.min(pts[i + 1].t - gap, c.in + Math.round(len * v))) }))} />}
    <div className="chips"><button className="chip" disabled={pts.length >= RAMP_MOST} onClick={more}>{spot !== undefined ? "Add a point at the playhead" : "Add a point"}</button><button className="chip" disabled={end} onClick={() => { e.apply(put(pts.filter((_, k) => k !== i)), "Point removed."); setPick(Math.max(0, i - 1)); }}>Remove this point</button></div>
  </div>;
}
function applyEach(doc: EditDoc, k: Parameters<typeof motionPreset>[1]) {
  let d = doc;
  for (const c of doc.clips) { if (c.locked) continue; const r = setFx(d, [c.id], { keys: motionPreset(c, k) }); if ("doc" in r) d = r.doc; }
  return { doc: d } as Result;
}

export function RevisionPanel(p: { doc: EditDoc; peaks: number[] | null; onTrial: (d: EditDoc | null) => void;
  onAccept: (d: EditDoc, label: string) => void; onSeek: (t: Ticks) => void; onClose: () => void }) {
  const [prop, setProp] = useState<Proposal | null>(null), [moved, setMoved] = useState(false), from = useRef(p.doc);
  // The edit changed under the preview (a clip finished copying, say). Accepting the old one would take that back out.
  useEffect(() => { if (from.current === p.doc) return; from.current = p.doc; if (prop) { setProp(null); p.onTrial(null); setMoved(true); } }, [p.doc]); // eslint-disable-line react-hooks/exhaustive-deps
  function pick(id: RevisionId) { const r = propose(p.doc, id, p.peaks); setMoved(false); setProp(r); p.onTrial("doc" in r ? r.doc : null); }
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
    </>) : moved ? <p className="warn" role="alert">Your edit changed, so that preview was closed. Pick it again to see it on the new edit.</p> : <p className="meta">Pick one to see exactly what it would change. Undo takes back an accepted one.</p>}
  </div>;
}
