import { useEffect, useRef, useState } from "react";
import { ANIMS, CANVASES, EFFECTS, SHAPES, TB, sec, setCue, ticks, type Anim, type CanvasShape, type EditDoc, type Effect, type Layer, type Shape, type Ticks } from "../lib/editModel";
import { addKey, clearKeys, isAudio, orderLayer, patchLayer, placeAt, placeLayer } from "../lib/layers";
import { micMode } from "../lib/player";
import { accepts, keepFile, listAssets, type Asset, type Want } from "../lib/media";
import { Seg, Slider, type Edit } from "./Controls";
import { EFFECT_NAME, SHAPE_NAME, TRACKS } from "./Timeline";
import { Icon } from "./icons";
import { inked, placed, reelFx, type ReelFx } from "../lib/reelfx";
import { FxTabs, FxThumb, useFxList } from "./ReelFx";
import { SoundPicker } from "./SoundFx";
import type { SoundFx } from "../lib/soundfx";

const pct = (v: number) => Math.round(v * 100) + "%";
export const COLORS = [["#FFF8ED", "Ivory"], ["#E8C581", "Gold"], ["#E32661", "Crimson"], ["#A30D40", "Ruby"], ["#09090D", "Black"], ["#FFFFFF", "White"]] as const;
const ANIM: Record<Anim, string> = { none: "None", fade: "Fade", pop: "Pop", slide: "Slide", type: "Type on" };
type Add = (l: Omit<Layer, "id" | "start" | "end">, seconds: number, at?: Ticks) => void;

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return <div className="sheet" role="dialog" aria-label={title}><div className="sheet-head"><strong>{title}</strong><button className="ed-icon" aria-label={`Close ${title}`} onClick={onClose}><Icon n="close" size={20} /></button></div>{children}</div>;
}
export function Swatches({ value, onPick, onLive, e }: { value: string; onPick: (c: string) => void; onLive: (c: string) => void; e: Edit }) {
  // The custom picker reports every shade you pass over. They show live and count as one step when it closes.
  const custom = useRef<HTMLInputElement>(null), end = useRef(e.end); end.current = e.end;
  useEffect(() => { const el = custom.current!, close = () => { setTimeout(() => end.current(), 0); }; el.addEventListener("change", close); return () => el.removeEventListener("change", close); }, []);
  return <div className="swatches" role="radiogroup" aria-label="Color">{COLORS.map(([c, n]) => <button key={c} role="radio" aria-checked={value === c} aria-label={n} style={{ background: c }} onClick={() => onPick(c)} />)}
    <label aria-label="Pick any color"><input ref={custom} type="color" value={value} onChange={ev => onLive(ev.target.value.toUpperCase())} onBlur={e.end} /></label></div>;
}

const TEXTS: { label: string; cls: string; l: Partial<Layer>; s: number }[] = [
  { label: "Hook", cls: "hook", s: 3, l: { text: "SAY IT\nLOUD", font: "display", size: 0.17, y: 0.3, bg: "outline", animIn: "pop", animOut: "fade" } },
  { label: "Title", cls: "title", s: 3, l: { text: "YOUR TITLE", font: "display", size: 0.12, y: 0.22, animIn: "slide", animOut: "fade" } },
  { label: "Name line", cls: "lower", s: 4, l: { text: "Your name", font: "body", size: 0.055, y: 0.78, bg: "box", animIn: "slide", animOut: "slide" } },
  { label: "Big word", cls: "word", s: 1.2, l: { text: "MONEY", font: "display", size: 0.28, y: 0.42, color: "#E8C581", bg: "outline", animIn: "pop", animOut: "fade" } },
  { label: "Typed note", cls: "note", s: 4, l: { text: "Read this twice", font: "mono", size: 0.05, y: 0.66, bg: "box", animIn: "type", animOut: "fade" } },
];
export function TextSheet({ add, onClose }: { add: Add; onClose: () => void }) {
  return <Sheet title="Add text" onClose={onClose}><div className="tiles">{TEXTS.map(t => <button key={t.label} className={"tile t-" + t.cls} onClick={() => add({ kind: "text", x: 0.5, color: "#FFF8ED", ...t.l }, t.s)}><b>{t.label}</b></button>)}</div>
    <p className="meta">Drag it on the picture to place it.</p></Sheet>;
}
/** The 100 Reel effects by kind, plus the nine basics. `frame` is his own picture at the playhead, so each one is shown on his video. */
export function EffectSheet({ add, onClose, colorOk, addFx, frame }: { add: Add; onClose: () => void; colorOk: boolean; addFx: (f: ReelFx) => void; frame: HTMLCanvasElement | null }) {
  const l = useFxList("camera"), [pic] = useState(() => { if (!frame?.width) return null; const c = document.createElement("canvas"); c.width = 270; c.height = Math.round((270 * frame.height) / frame.width); c.getContext("2d")!.drawImage(frame, 0, 0, c.width, c.height); return c; });
  return <Sheet title="Add an effect" onClose={onClose}><FxTabs l={l} extra="Basics" />
    {!l.group && !l.searching ? <Basics add={add} colorOk={colorOk} /> : l.list.length ? <div className="tiles fxr-tiles">{l.list.map(f => <button key={f.id} className="tile" title={f.what} onClick={() => addFx(f)}><FxThumb f={f} pic={pic} /><b>{f.name}</b></button>)}</div>
      : <p className="meta">{l.searching ? "No effect matches that." : "Nothing saved yet. Bookmark effects in Library, Effects."}</p>}</Sheet>;
}
function Basics({ add, colorOk }: { add: Add; colorOk: boolean }) {
  const len: Record<Effect, number> = { zoom: 1.2, shake: 0.5, flash: 0.15, mono: 2, vignette: 4, grain: 4, glitch: 0.6, leak: 3, bars: 4 };
  return <div className="tiles fx">{EFFECTS.map(k => { const off = !colorOk && (k === "mono" || k === "glitch");
    return <button key={k} className={"tile fx-" + k} disabled={off} onClick={() => add({ kind: "effect", effect: k, amount: k === "mono" ? 1 : 0.6 }, len[k])}><i aria-hidden="true" /><b>{EFFECT_NAME[k]}</b>{off ? <small>Not on this browser</small> : null}</button>; })}</div>;
}
/** Picks a file from the phone and hands back a stored copy. */
function useFile(done: (a: { id: string; name: string; seconds: number; type: string }, tag: string) => void) {
  const ref = useRef<HTMLInputElement>(null), tag = useRef(""), want = useRef<Want>("sound");
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const input = <input ref={ref} type="file" hidden onChange={async e => {
    const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
    setBusy(true); setErr("");
    try { done(await keepFile(f, want.current), tag.current); } catch (x) { setErr(x instanceof Error ? x.message : "That file couldn't be added."); }
    setBusy(false);
  }} />;
  return { input, busy, err, setErr, pick: (w: Want, t: string) => { want.current = w; tag.current = t; const el = ref.current!; el.accept = accepts(w); el.click(); } };
}
export function GraphicSheet({ add, onClose }: { add: Add; onClose: () => void }) {
  const f = useFile((a, tag) => {
    const still = a.type.startsWith("image/"), base = { media: a.id, name: a.name, still, ...(still ? {} : { mediaLen: ticks(a.seconds) }) };
    if (tag === "broll") add({ ...base, kind: "broll", x: 0.5, y: 0.5, s: 1 }, still ? 3 : a.seconds);
    else if (still) add({ ...base, kind: "graphic", shape: "image", x: 0.5, y: 0.5, animIn: "pop", animOut: "fade" }, 3);
    else f.setErr("Pick a photo or logo here. Videos go in as B-roll.");
  });
  return <Sheet title="Graphics and B-roll" onClose={onClose}>{f.input}
    <div className="ed-tools two"><button className="btn" disabled={f.busy} onClick={() => f.pick("picture", "broll")}><Icon n="video" size={20} /> {f.busy ? "Adding…" : "B-roll"}</button><button className="btn ghost" disabled={f.busy} onClick={() => f.pick("picture", "image")}><Icon n="image" size={20} /> Photo or logo</button></div>
    {f.err ? <p className="warn" role="alert">{f.err}</p> : null}
    <div className="tiles">{SHAPES.filter(s => s !== "image").map(s => <button key={s} className={"tile s-" + s} onClick={() => add({ kind: "graphic", shape: s, x: 0.5, y: s === "progress" ? 0.95 : 0.5, color: "#E32661", animIn: s === "progress" ? "none" : "pop", animOut: s === "progress" ? "none" : "fade" }, s === "progress" ? 1e6 : 2.5, s === "progress" ? 0 : undefined)}><i aria-hidden="true" /><b>{SHAPE_NAME[s]}</b></button>)}</div>
    <p className="meta">Files stay on this device.</p></Sheet>;
}
const NO_MIC: Record<string, string> = {
  NotAllowedError: "The microphone is off for this site. Turn it on in your browser settings, then try again.",
  NotFoundError: "No microphone was found on this device.",
};
export function AudioSheet({ add, addSound, now, onClose, onMix, mute }: { add: Add; addSound: (f: SoundFx) => void; now: () => Ticks; onClose: () => void; onMix: () => void; mute: (on: boolean) => void }) {
  const f = useFile((a, tag) => {
    const kind = tag as "music" | "voice" | "sfx";
    add({ kind, media: a.id, name: a.name, mediaLen: ticks(a.seconds), gain: kind === "music" ? 0.5 : 1, ...(kind === "music" ? { duck: 0.6, fadeOut: TB } : {}) }, a.seconds, kind === "music" ? 0 : undefined);
  });
  const [saved, setSaved] = useState<Asset[]>([]), [fx, setFx] = useState(false);
  useEffect(() => { listAssets().then(l => setSaved(l.filter(a => a.type.startsWith("audio/") && a.name !== "Voiceover").slice(0, 8)), () => {}); }, []);
  const [rec, setRec] = useState<MediaRecorder | null>(null), [asking, setAsking] = useState(false), dead = useRef(false);
  useEffect(() => { dead.current = false; return () => { dead.current = true; }; }, []);
  useEffect(() => () => { if (rec && rec.state !== "inactive") rec.stop(); }, [rec]);
  async function record() {
    if (rec) { rec.stop(); return; }
    if (asking) return;
    let s: MediaStream | null = null; setAsking(true); mute(true); micMode(true);
    const off = () => { s?.getTracks().forEach(t => t.stop()); micMode(false); mute(false); };
    try {
      s = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (dead.current) { off(); return; } // the sheet was closed before the question was answered
      const r = new MediaRecorder(s), parts: Blob[] = [], from = now();
      r.ondataavailable = e => parts.push(e.data);
      r.onstop = async () => {
        off(); if (dead.current) return; setRec(null);
        const type = (r.mimeType || "audio/mp4").split(";")[0];
        try { const a = await keepFile(new File(parts, "Voiceover", { type }), "sound"); add({ kind: "voice", media: a.id, name: "Voiceover", mediaLen: ticks(a.seconds), gain: 1 }, a.seconds, from); }
        catch (x) { f.setErr(x instanceof Error ? x.message : "That recording didn't save."); }
      };
      r.start(); setRec(r);
    } catch (x) { off(); f.setErr(NO_MIC[(x as Error)?.name] || "The microphone couldn't start. Close any other app using it, then try again."); }
    setAsking(false);
  }
  if (fx) return <Sheet title="Sound effects" onClose={onClose}>{f.input}
    <div className="ed-tools two"><button className="btn ghost" onClick={() => setFx(false)}><Icon n="back" size={20} /> Audio</button><button className="btn ghost" disabled={f.busy} onClick={() => f.pick("sound", "sfx")}>{f.busy ? "Adding…" : "Use my own"}</button></div>
    {f.err ? <p className="warn" role="alert">{f.err}</p> : null}<SoundPicker add={addSound} before={() => mute(true)} /></Sheet>;
  return <Sheet title="Audio" onClose={onClose}>{f.input}
    <div className="rows">
      <button className={rec ? "rowbtn live" : "rowbtn"} disabled={asking} onClick={() => void record()}><Icon n="mic" /><span><b>{rec ? "Stop recording" : "Record a voiceover"}</b><small>{rec ? "Listening now" : asking ? "Waiting for the microphone" : "Lands at the playhead"}</small></span></button>
      <button className="rowbtn" disabled={f.busy || !!rec} onClick={() => f.pick("sound", "music")}><Icon n="music" /><span><b>Add music</b><small>Dips under your voice on its own</small></span></button>
      <button className="rowbtn" disabled={f.busy || !!rec} onClick={() => setFx(true)}><Icon n="audio" /><span><b>Add a sound effect</b><small>50 to pick from, or your own</small></span></button>
      <button className="rowbtn" disabled={!!rec} onClick={onMix}><Icon n="edit" /><span><b>Volume of the footage</b><small>Level, mute and fades</small></span></button>
    </div>
    {f.busy ? <p className="meta">Adding the file…</p> : null}{f.err ? <p className="warn" role="alert">{f.err}</p> : null}
    {saved.length ? <><h4>Your sounds</h4><div className="chips">{saved.map(a => <button key={a.id} className="chip" onClick={() => add({ kind: "music", media: a.id, name: a.name, mediaLen: ticks(a.seconds), gain: 0.5, duck: 0.6, fadeOut: TB }, a.seconds, 0)}>{a.name.replace(/\.[a-z0-9]{2,4}$/i, "").slice(0, 28)}</button>)}</div></> : null}
    <p className="meta">Use music you have the right to post.</p></Sheet>;
}

export function LayerSheet({ doc, l, head, e, onClose, start }: { doc: EditDoc; l: Layer; head: Ticks; e: Edit; onClose: () => void; start?: "motion" }) {
  const [tab, setTab] = useState<"main" | "motion">(start || "main"), at = Math.max(l.start, Math.min(l.end, head)), pl = placeAt(l, at), visual = l.kind === "text" || l.kind === "graphic" || l.kind === "broll";
  const fx = l.kind === "effect" ? reelFx(l.effect) : undefined;
  const set = (patch: Partial<Layer>) => patchLayer(doc, l.id, patch), put = (patch: Parameters<typeof placeLayer>[3]) => e.live(placeLayer(doc, l.id, at, patch));
  const onKey = l.keys?.some(k => Math.abs(k.t - (at - l.start)) < TB / 60);
  return <Sheet title={TRACKS[l.kind].label} onClose={onClose}>
    {l.locked ? <p className="meta">This layer is locked. Unlock it to change it.</p> : null}
    {visual ? <Seg label="Section" value={tab} onPick={setTab} options={[{ v: "main", label: l.kind === "text" ? "Words and style" : "Look" }, { v: "motion", label: "Place and motion" }]} /> : null}
    <fieldset className="ctl" disabled={l.locked}>
      {tab === "main" || !visual ? <>
        {l.kind === "text" ? <>
          <textarea rows={2} maxLength={300} aria-label="Words" value={l.text || ""} onFocus={e.begin} onChange={ev => e.live(set({ text: ev.target.value }))} onBlur={e.end} />
          <Seg label="Font" value={l.font || "display"} onPick={v => e.apply(set({ font: v }))} options={[{ v: "display", label: "Headline" }, { v: "body", label: "Clean" }, { v: "mono", label: "Typed" }]} />
          <Slider label="Text size" min={0.03} max={0.35} step={0.005} value={l.size || 0.1} fmt={v => Math.round(v * 500) + ""} e={e} onLive={v => e.live(set({ size: v }))} />
          <Seg label="Background" value={l.bg || "none"} onPick={v => e.apply(set({ bg: v }))} options={[{ v: "none", label: "Shadow" }, { v: "outline", label: "Outline" }, { v: "box", label: "Box" }]} />
        </> : null}
        {l.kind === "text" || (l.kind === "graphic" && l.shape !== "image") ? <Swatches value={l.color || "#FFF8ED"} onPick={c => e.apply(set({ color: c }))} onLive={c => e.live(set({ color: c }))} e={e} /> : null}
        {l.kind === "graphic" && l.shape !== "image" ? <Seg<Shape> label="Shape" value={l.shape!} onPick={v => e.apply(set({ shape: v }))} options={SHAPES.filter(s => s !== "image").map(s => ({ v: s, label: SHAPE_NAME[s] }))} /> : null}
        {l.kind === "effect" && fx ? <><p className="meta"><b>{fx.name}.</b> {fx.what}</p>
          {fx.text ? <textarea rows={2} maxLength={300} aria-label="Words" value={l.text ?? fx.text} onFocus={e.begin} onChange={ev => e.live(set({ text: ev.target.value }))} onBlur={e.end} /> : null}
          <Slider label={fx.group === "words" || fx.group === "graphic" ? "Size and strength" : "Strength"} min={0.05} max={1} step={0.05} value={l.amount ?? fx.amount} fmt={pct} e={e} onLive={v => e.live(set({ amount: v }))} />
          {inked(fx) ? <Swatches value={l.color || fx.ink || "#FFF8ED"} onPick={c => e.apply(set({ color: c }))} onLive={c => e.live(set({ color: c }))} e={e} /> : null}
          {placed(fx.id) ? <><Slider label="Left–right" min={0} max={1} step={0.005} value={pl.x} fmt={pct} e={e} onLive={v => put({ x: v })} /><Slider label="Up–down" min={0} max={1} step={0.005} value={pl.y} fmt={pct} e={e} onLive={v => put({ y: v })} /></> : null}</> : null}
        {l.kind === "effect" && !fx ? <><Seg<Effect> label="Effect" value={l.effect as Effect} onPick={v => e.apply(set({ effect: v }))} options={EFFECTS.map(s => ({ v: s, label: EFFECT_NAME[s] }))} />
          <Slider label="Strength" min={0.05} max={1} step={0.05} value={l.amount ?? 0.6} fmt={pct} e={e} onLive={v => e.live(set({ amount: v }))} /></> : null}
        {isAudio(l) ? <><Slider label="Volume" min={0} max={2} step={0.05} value={l.gain ?? 1} fmt={pct} e={e} onLive={v => e.live(set({ gain: v }))} />
          {l.kind === "music" ? <Slider label="Dip under voice" min={0} max={1} step={0.05} value={l.duck ?? 0} fmt={pct} e={e} onLive={v => e.live(set({ duck: v }))} /> : null}
          <Slider label="Fade in" min={0} max={5} step={0.1} value={sec(l.fadeIn || 0)} fmt={v => v.toFixed(1) + " s"} e={e} onLive={v => e.live(set({ fadeIn: ticks(v) }))} />
          <Slider label="Fade out" min={0} max={5} step={0.1} value={sec(l.fadeOut || 0)} fmt={v => v.toFixed(1) + " s"} e={e} onLive={v => e.live(set({ fadeOut: ticks(v) }))} />
          {l.kind === "music" && l.duck && !doc.captions.length && !(doc.layers || []).some(x => x.kind === "voice") ? <p className="meta">There are no caption timings on this video, so the music can't tell when you're talking.</p> : null}</> : null}
        {visual ? <><h4>Comes in</h4><Seg<Anim> label="Comes in" value={l.animIn || "none"} onPick={v => e.apply(set({ animIn: v }))} options={ANIMS.filter(a => a !== "type" || l.kind === "text").map(a => ({ v: a, label: ANIM[a] }))} />
          <h4>Goes out</h4><Seg<Anim> label="Goes out" value={l.animOut || "none"} onPick={v => e.apply(set({ animOut: v }))} options={ANIMS.filter(a => a !== "type").map(a => ({ v: a, label: ANIM[a] }))} /></> : null}
      </> : <>
        <Slider label="Size" min={0.1} max={4} step={0.02} value={pl.s} fmt={pct} e={e} onLive={v => put({ s: v })} />
        <Slider label="Left–right" min={0} max={1} step={0.005} value={pl.x} fmt={pct} e={e} onLive={v => put({ x: v })} />
        <Slider label="Up–down" min={0} max={1} step={0.005} value={pl.y} fmt={pct} e={e} onLive={v => put({ y: v })} />
        <Slider label="Opacity" min={0} max={1} step={0.02} value={pl.o} fmt={pct} e={e} onLive={v => put({ o: v })} />
        <Slider label="Turn" min={-180} max={180} step={1} value={l.rot || 0} fmt={v => v + "°"} e={e} onLive={v => e.live(set({ rot: v }))} />
        <div className="ed-tools two"><button className="btn ghost" onClick={() => e.apply(addKey(doc, l.id, at), "Keyframe set. Move the playhead and change the size or place to animate.")} disabled={onKey}><Icon n="key" size={18} /> {onKey ? "Keyframe here" : "Add keyframe"}</button>
          <button className="btn ghost" disabled={!l.keys?.length} onClick={() => e.apply(clearKeys(doc, l.id, at), "Keyframes cleared.")}>Clear keyframes</button></div>
        <div className="ed-tools two"><button className="btn ghost" onClick={() => e.apply(orderLayer(doc, l.id, 1))}>Bring forward</button><button className="btn ghost" onClick={() => e.apply(orderLayer(doc, l.id, -1))}>Send back</button></div>
      </>}
    </fieldset>
  </Sheet>;
}
export function CueSheet({ doc, id, e, onClose, burned }: { doc: EditDoc; id: string; e: Edit; onClose: () => void; burned: boolean }) {
  const q = doc.captions.find(c => c.id === id); if (!q) return null;
  return <Sheet title="Caption" onClose={onClose}>
    <textarea rows={2} aria-label="Caption words" value={q.text} onFocus={e.begin} onChange={ev => e.live(setCue(doc, id, ev.target.value))} onBlur={e.end} />
    {burned ? <p className="meta">These captions are part of the picture. Changes here only reach the caption file and styled captions.</p> : null}
    <button className="btn ghost" onClick={() => { e.apply(setCue(doc, id, null), "Caption removed. Undo brings it back."); onClose(); }}>Remove this caption</button>
  </Sheet>;
}
export function CanvasSheet({ doc, e, onClose, onFrame, guides, setGuides, quality, setQuality }: { doc: EditDoc; e: Edit; onClose: () => void; onFrame: () => void; guides: boolean; setGuides: (v: boolean) => void; quality: number; setQuality: (q: number) => void }) {
  return <Sheet title="Canvas" onClose={onClose}>
    <div className="shapes" role="radiogroup" aria-label="Video shape">{(Object.keys(CANVASES) as CanvasShape[]).map(k => <button key={k} role="radio" aria-checked={doc.canvas === k} onClick={() => e.apply({ doc: { ...doc, canvas: doc.canvas === k ? undefined : k } })}><i style={{ aspectRatio: k.replace(":", "/") }} aria-hidden="true" /><b>{k}</b></button>)}</div>
    <p className="meta">{doc.canvas ? `Saves at ${CANVASES[doc.canvas].join(" x ")}.` : "Follows the footage until you pick a shape."}</p>
    <button className="btn ghost" onClick={onFrame}>Fill, fit and focus point</button>
    <Seg label="Safe area" value={guides ? "on" : "off"} onPick={v => setGuides(v === "on")} options={[{ v: "off", label: "Guides off" }, { v: "on", label: "Instagram safe area" }]} />
    <Seg label="Preview quality" value={String(quality)} onPick={v => setQuality(Number(v))} options={[{ v: "360", label: "Fast" }, { v: "540", label: "Standard" }, { v: "1080", label: "Full" }]} />
    <p className="meta">Preview quality never changes the saved video.</p>
  </Sheet>;
}
