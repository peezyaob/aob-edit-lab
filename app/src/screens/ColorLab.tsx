import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { COLOR_KEYS, fxProblems, setFx, type ClipFx, type ColorSet, type Curves, type EditDoc, type Tone } from "../lib/editModel";
import { FLAT, PRESETS, colorOf, copiedColor, copyColor, curveAt, hasColor, histogram, LOOKS_MOST, dropLook, keepLooks, renameLook, savedLooks, waveform, type ColorFx, type Look } from "../lib/color";
import { CUBE, keepCube, listAssets, type Asset } from "../lib/media";
import { tool } from "../lib/registry";
import { Seg, Slider, type Edit } from "./Controls";
import { Icon } from "./icons";
import "./colorLab.css";

// Color for one clip or all of them. Simple mode shows looks and sliders; Professional adds curves, balance,
// LUTs, saved looks and scopes. Everything is drawn by the one grader, so the saved file matches.

export type Eye = { sample: () => ImageData | null; painted: () => number; flat: (on: boolean) => void; hasLut: (id: string) => boolean };
const LABEL: Record<keyof ColorSet, string> = { exposure: "Exposure", contrast: "Contrast", saturation: "Saturation", temp: "Warmth", tint: "Tint", highlights: "Highlights", shadows: "Shadows" };
const pct = (v: number) => Math.round(v * 100) + "%", signed = (v: number) => (v > 0 ? "+" : "") + Math.round(v * 100);
type Part = "looks" | "basic" | "curve" | "tone" | "lut";
const PARTS: { v: Part; label: string }[] = [{ v: "looks", label: "Looks" }, { v: "basic", label: "Sliders" }, { v: "curve", label: "Curve" }, { v: "tone", label: "Balance" }, { v: "lut", label: "LUT" }];

export function ColorLab({ doc, fx, target, none, e, pro, colorOk, eye }: { doc: EditDoc; fx: ClipFx; target: string[] | "all"; none: boolean; e: Edit; pro: boolean; colorOk: boolean; eye?: Eye }) {
  const [part, setPart] = useState<Part>("basic"), [say, setSay] = useState(""), [held, setHeld] = useState(false);
  const set = (patch: Partial<ClipFx>, on = doc) => setFx(on, target, patch), show = pro ? part : "";
  const wear = (c: ColorFx, name: string) => { const bad = fxProblems(c)[0]; if (bad) { setSay(bad); return; } e.apply(set({ ...colorOf(), ...structuredClone(c) }), `${name} on ${target === "all" ? "every clip" : "this clip"}.`); };
  const hold = (on: boolean) => { setHeld(on); eye?.flat(on); };
  useEffect(() => () => eye?.flat(false), []); // eslint-disable-line react-hooks/exhaustive-deps
  const grade = tool("color", "grade"), copied = copiedColor();
  return <div className="ctl lab">
    {!colorOk ? <p className="warn" role="alert">This browser can't apply color to the picture, so it won't show here and the video can't be saved with it.</p> : null}
    {say ? <p className="meta" role="status">{say}</p> : null}
    {pro ? <Seg<Part> label="Color tool" value={part} onPick={setPart} options={PARTS} /> : null}

    {!pro || show === "looks" ? <><div className="chips" role="group" aria-label="Looks">{PRESETS.map(p => <button key={p.id} className="chip" disabled={none} onClick={() => wear(p.fx, p.label)}>{p.label}</button>)}</div>
      {pro ? <Mine fx={fx} none={none} wear={wear} /> : null}</> : null}
    {!pro || show === "basic" ? <>
      <Seg label="Look" value={fx.look || "original"} onPick={v => e.apply(set({ look: v, amount: fx.amount ?? 1 }))}
        options={[{ v: "original", label: "Original" }, { v: "mono", label: "Mono" }, { v: "grade", label: "Light grade", off: grade && (grade.status === "working" || grade.status === "approximate") ? undefined : "Not available" }]} />
      <Slider label="Strength" min={0} max={1} step={0.05} value={fx.amount ?? 1} fmt={pct} e={e} disabled={none || !fx.look || fx.look === "original"} onLive={v => e.live(set({ amount: v }))} />
      {COLOR_KEYS.map(k => <Slider key={k} label={LABEL[k]} min={-1} max={1} step={0.02} value={fx.color?.[k] ?? 0} fmt={signed} e={e} disabled={none} onLive={v => e.live(set({ color: { ...fx.color, [k]: v } }))} />)}</> : null}
    {show === "curve" ? <Curve value={fx.curve} none={none} e={e} on={c => e.live(set({ curve: c }))} reset={() => e.apply(set({ curve: undefined }), "Curve reset.")} /> : null}
    {show === "tone" ? <Balance value={fx.tone} none={none} e={e} on={t => e.live(set({ tone: t }))} reset={() => e.apply(set({ tone: undefined }), "Balance reset.")} /> : null}
    {show === "lut" ? <Lut doc={doc} fx={fx} none={none} e={e} set={set} have={eye?.hasLut} /> : null}
    <div className="lab-acts">
      <button className="chip" aria-pressed={held} disabled={!hasColor(fx)} onPointerDown={() => hold(true)} onPointerUp={() => hold(false)} onPointerCancel={() => hold(false)} onPointerLeave={() => hold(false)}
        onKeyDown={ev => { if (!ev.repeat && (ev.key === " " || ev.key === "Enter")) hold(true); }} onKeyUp={() => hold(false)} onBlur={() => hold(false)} onContextMenu={ev => ev.preventDefault()}>Hold to see before</button>
      {pro ? <><button className="chip" disabled={!hasColor(fx)} onClick={() => setSay(copyColor(fx) ? "Color copied. Pick another clip and paste." : "This device's storage is full, so the color wasn't copied.")}>Copy color</button>
        <button className="chip" disabled={none || !copied} onClick={() => { const c = copiedColor(); if (c) wear(c, "Color pasted"); }}>Paste color</button></> : null}
    </div>
    {pro && eye ? <Scopes eye={eye} /> : null}
  </div>;
}

// --- scopes ------------------------------------------------------------------------------------
const COLS = 80, ROWS = 48;
function Scopes({ eye }: { eye: Eye }) {
  const [kind, setKind] = useState<"wave" | "hist">("wave"), [dead, setDead] = useState(false), ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let seen = -1;
    const tick = () => {
      const n = eye.painted(); if (n === seen || !ref.current) return; seen = n;
      const px = eye.sample(); setDead(!px); if (px) paint(ref.current, px, kind);
    };
    tick(); const t = setInterval(tick, 200); return () => clearInterval(t);
  }, [kind]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="scope-box">
    <Seg label="Scope" value={kind} onPick={setKind} options={[{ v: "wave", label: "Waveform" }, { v: "hist", label: "RGB histogram" }]} />
    {dead ? <p className="meta">This file's pixels can't be read here, so there is nothing to measure.</p> : null}
    <canvas ref={ref} width={320} height={96} hidden={dead} role="img" data-kind={kind} aria-label={kind === "wave" ? "Brightness across this frame, dark at the bottom" : "How much of this frame is dark to light, for red, green and blue"} />
    <p className="meta">{kind === "wave" ? "Left to right is the picture. Bottom is black, top is white." : "Left is dark, right is light."} Measured on this frame, without captions or layers.</p>
  </div>;
}
function paint(el: HTMLCanvasElement, px: ImageData, kind: "wave" | "hist") {
  const c = el.getContext("2d")!, W = el.width, H = el.height; c.globalCompositeOperation = "source-over"; c.fillStyle = "#0b0b10"; c.fillRect(0, 0, W, H);
  if (kind === "wave") {
    c.fillStyle = "#ffffff1c"; for (const y of [0.25, 0.5, 0.75]) c.fillRect(0, H * y, W, 1);
    const g = waveform(px.data, px.width, px.height, COLS, ROWS), full = (px.width * px.height) / COLS, w = W / COLS, h = H / ROWS;
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) { const v = g[y * COLS + x]; if (v) { c.fillStyle = `rgba(232,197,129,${Math.min(1, 0.18 + (v / full) * 6)})`; c.fillRect(x * w, y * h, w, h); } }
    return;
  }
  const g = histogram(px.data), n = g.r.length, top = Math.sqrt(Math.max(1, ...g.r, ...g.g, ...g.b)); c.globalCompositeOperation = "lighter";
  for (const [k, color] of [["r", "#c22d3e"], ["g", "#2f9a52"], ["b", "#3b62d8"]] as const) { c.fillStyle = color; g[k].forEach((v, i) => { const h = (Math.sqrt(v) / top) * (H - 4); c.fillRect((i * W) / n, H - h, W / n, h); }); }
}

// --- tone curve ----------------------------------------------------------------------------------
const POINT = ["Darkest", "Shadows", "Middle", "Highlights", "Brightest"], CH = [["m", "All", "#FFF8ED"], ["r", "Red", "#ff6b7d"], ["g", "Green", "#5FD39A"], ["b", "Blue", "#7aa2ff"]] as const;
const between = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
function Curve({ value, none, e, on, reset }: { value?: Curves; none: boolean; e: Edit; on: (c: Curves) => void; reset: () => void }) {
  const [ch, setCh] = useState<typeof CH[number][0]>("m"), box = useRef<HTMLDivElement>(null), [grab, setGrab] = useState(-1), p = value?.[ch] || FLAT, color = CH.find(c => c[0] === ch)![2];
  const put = (i: number, v: number) => on({ ...value, [ch]: p.map((x, k) => k === i ? Math.round(between(v) * 100) / 100 : x) });
  const drag = (ev: RPointerEvent, i: number) => { const r = box.current!.getBoundingClientRect(); put(i, 1 - (ev.clientY - r.top) / r.height); };
  const path = Array.from({ length: 41 }, (_, i) => `${i ? "L" : "M"}${10 + i * 2} ${100 - curveAt(p, i / 40) * 100}`).join("");
  return <>
    <Seg label="Curve color" value={ch} onPick={setCh} options={CH.map(([v, label]) => ({ v, label }))} />
    <div className="curve" ref={box}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path className="grid" d="M10 25H90M10 50H90M10 75H90M10 100L90 0" /><path d={path} style={{ stroke: color }} /></svg>
      {p.map((v, i) => <button key={i} role="slider" aria-label={`${POINT[i]}, ${CH.find(c => c[0] === ch)![1].toLowerCase()}`} aria-orientation="vertical" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v * 100)} disabled={none}
        onPointerDown={ev => { ev.currentTarget.setPointerCapture(ev.pointerId); setGrab(i); e.begin(); }} onPointerMove={ev => { if (grab === i) drag(ev, i); }} onPointerUp={() => { setGrab(-1); e.end(); }} onPointerCancel={() => { setGrab(-1); e.end(); }}
        onKeyDown={ev => { const by = { ArrowUp: 0.02, ArrowRight: 0.02, ArrowDown: -0.02, ArrowLeft: -0.02 }[ev.key]; if (!by) return; ev.preventDefault(); if (!ev.repeat) e.begin(); put(i, v + by); }} onKeyUp={e.end} onBlur={e.end}>
        <i style={{ top: 100 - v * 100 + "%", background: color }} /></button>)}
    </div>
    <div className="lab-under"><p className="meta">Dark on the left, light on the right. Drag a point up to brighten that part.</p><button className="chip" disabled={!value} onClick={reset}>Reset curve</button></div>
  </>;
}

// --- shadow, midtone and highlight balance ---------------------------------------------------------
const ZONES = [{ v: "s", label: "Shadows" }, { v: "m", label: "Midtones" }, { v: "h", label: "Highlights" }] as const;
const NAMES = ["red", "orange", "yellow", "green", "green", "teal", "cyan", "blue", "blue", "purple", "magenta", "pink"];
function Balance({ value, none, e, on, reset }: { value: ClipFx["tone"]; none: boolean; e: Edit; on: (t: NonNullable<ClipFx["tone"]>) => void; reset: () => void }) {
  const [zone, setZone] = useState<"s" | "m" | "h">("s"), [grab, setGrab] = useState(false), pad = useRef<HTMLDivElement>(null), z: Tone = value?.[zone] || {}, x = z.x || 0, y = z.y || 0;
  const put = (t: Tone) => on({ ...value, [zone]: { ...z, ...t } }), size = Math.hypot(x, y), label = ZONES.find(o => o.v === zone)!.label;
  const move = (nx: number, ny: number) => { const k = Math.max(1, Math.hypot(nx, ny)); put({ x: Math.round((nx / k) * 100) / 100, y: Math.round((ny / k) * 100) / 100 }); };
  const drag = (ev: RPointerEvent) => { const r = pad.current!.getBoundingClientRect(), nx = ((ev.clientX - r.left) / r.width) * 2 - 1, ny = 1 - ((ev.clientY - r.top) / r.height) * 2; if (Math.hypot(nx, ny) < 0.07) move(0, 0); else move(nx, ny); };
  const words = size < 0.02 ? "no color" : `${Math.round(size * 100)}% ${NAMES[Math.round(((Math.atan2(y, x) / Math.PI) * 6 + 12)) % 12]}`;
  return <>
    <Seg label="Part of the picture" value={zone} onPick={setZone} options={ZONES.map(o => ({ ...o }))} />
    <div className="wheel-row"><div className="wheel" ref={pad} role="slider" tabIndex={none ? -1 : 0} aria-disabled={none} aria-label={`${label} color`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(size * 100)} aria-valuetext={words}
      onPointerDown={ev => { if (none) return; ev.currentTarget.setPointerCapture(ev.pointerId); setGrab(true); e.begin(); drag(ev); }} onPointerMove={ev => { if (grab) drag(ev); }} onPointerUp={() => { setGrab(false); e.end(); }} onPointerCancel={() => { setGrab(false); e.end(); }}
      onKeyDown={ev => { const by = { ArrowUp: [0, 0.04], ArrowDown: [0, -0.04], ArrowLeft: [-0.04, 0], ArrowRight: [0.04, 0] }[ev.key]; if (!by || none) return; ev.preventDefault(); if (!ev.repeat) e.begin(); move(x + by[0], y + by[1]); }} onKeyUp={e.end} onBlur={e.end}>
      <i style={{ left: 50 + x * 50 + "%", top: 50 - y * 50 + "%" }} /></div>
      <div><b>{label}</b><p className="meta">{words}</p><button className="chip" disabled={!value} onClick={reset}>Reset all three</button></div></div>
    <Slider label="Brightness" min={-1} max={1} step={0.02} value={z.l || 0} fmt={signed} e={e} disabled={none} onLive={v => put({ l: v })} />
  </>;
}

// --- .cube files -------------------------------------------------------------------------------------
const plain = (s: string) => s.replace(/\.cube$/i, "");
function Lut({ doc, fx, none, e, set, have }: { doc: EditDoc; fx: ClipFx; none: boolean; e: Edit; set: (p: Partial<ClipFx>, on?: EditDoc) => ReturnType<typeof setFx>; have?: (id: string) => boolean }) {
  const pick = useRef<HTMLInputElement>(null), [list, setList] = useState<Asset[]>([]), [ready, setReady] = useState(false), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const load = () => listAssets().then(l => { setList(l.filter(a => a.type === CUBE)); setReady(true); }, () => setErr("This browser doesn't allow saved files, so a LUT can't be kept."));
  useEffect(() => { void load(); }, []);
  const gone = !!fx.lut && ready && !list.some(a => a.id === fx.lut!.id) && !have?.(fx.lut.id);
  async function add(f: File) {
    setBusy(true); setErr("");
    try {
      const a = await keepCube(f), old = fx.lut?.id, now = e.latest?.() ?? doc; // the draft may have moved on while the file was copied
      // The same file brought back takes the place of the missing one everywhere it was used.
      if (gone && a.name === fx.lut!.name) { const ids = now.clips.filter(c => c.fx?.lut?.id === old).map(c => c.id); e.apply(setFx(now, ids, { lut: { id: a.id, name: a.name } }), `${plain(a.name)} is back.`); }
      else e.apply(set({ lut: { id: a.id, name: a.name }, lutAmount: fx.lutAmount ?? 1 }, now), `${plain(a.name)} added.`);
      await load();
    } catch (x) { setErr(x instanceof Error ? x.message : "That file couldn't be read."); }
    setBusy(false);
  }
  return <>
    <input ref={pick} type="file" hidden onChange={ev => { const f = ev.target.files?.[0]; ev.target.value = ""; if (f) void add(f); }} />
    {gone ? <p className="warn" role="alert">{plain(fx.lut!.name)} isn't on this device, so its color doesn't show and the video can't be saved with it. Import the file again or remove it.</p> : null}
    <button className="btn ghost" disabled={none || busy} onClick={() => pick.current?.click()}><Icon n="plus" size={18} /> {busy ? "Checking the file…" : "Import a .cube file"}</button>
    {err ? <p className="warn" role="alert">{err}</p> : null}
    {list.length ? <div className="chips" role="group" aria-label="LUTs on this device">{list.map(a => <button key={a.id} className={fx.lut?.id === a.id ? "chip on" : "chip"} aria-pressed={fx.lut?.id === a.id} disabled={none} onClick={() => e.apply(set({ lut: { id: a.id, name: a.name }, lutAmount: fx.lutAmount ?? 1 }))}>{plain(a.name).slice(0, 28)}</button>)}</div> : null}
    {fx.lut ? <><Slider label="LUT strength" min={0} max={1} step={0.02} value={fx.lutAmount ?? 1} fmt={pct} e={e} disabled={none} onLive={v => e.live(set({ lutAmount: v }))} />
      <button className="chip" onClick={() => e.apply(set({ lut: undefined, lutAmount: undefined }), "LUT removed from this color.")}>Remove the LUT</button></> : null}
    <p className="meta">A .cube file is a color recipe from another editor. It goes on after the sliders, curve and balance, and stays on this device.</p>
  </>;
}

// --- saved looks ---------------------------------------------------------------------------------------
function Mine({ fx, none, wear }: { fx: ClipFx; none: boolean; wear: (c: ColorFx, name: string) => void }) {
  const [list, setList] = useState<Look[]>(savedLooks), [name, setName] = useState(""), [arm, setArm] = useState(""), [edit, setEdit] = useState<{ id: string; name: string } | null>(null), [err, setErr] = useState("");
  const after = (why: string) => { setErr(why); setList(savedLooks()); return !why; };
  const keep = (l: Look[]) => { if (keepLooks(l)) { setList(savedLooks()); setErr(""); return true; } setErr("This device's storage is full, so the look wasn't saved."); return false; };
  return <>
    <h4>Your looks</h4>
    {list.length ? <ul className="looks">{list.map(l => <li key={l.id}>{edit?.id === l.id ? <input autoFocus aria-label={`New name for ${l.name}`} maxLength={40} value={edit.name} onChange={ev => setEdit({ id: l.id, name: ev.target.value })} onKeyDown={ev => { if (ev.key === "Enter" && after(renameLook(l.id, edit.name))) setEdit(null); if (ev.key === "Escape") setEdit(null); }} /> : <button className="chip" disabled={none} onClick={() => wear(l.fx, l.name)}>{l.name}</button>}
      <button className="ed-icon" aria-label={edit?.id === l.id ? `Save the new name for ${l.name}` : `Rename ${l.name}`} onClick={() => { if (edit?.id !== l.id) { setArm(""); setEdit({ id: l.id, name: l.name }); } else if (after(renameLook(l.id, edit.name))) setEdit(null); }}><Icon n={edit?.id === l.id ? "check" : "edit"} size={18} /></button>
      <button className="ed-icon" aria-label={arm === l.id ? `Tap again to delete ${l.name}` : `Delete ${l.name}`} aria-pressed={arm === l.id} onClick={() => { if (arm !== l.id) { setArm(l.id); return; } setArm(""); after(dropLook(l.id)); }}><Icon n={arm === l.id ? "check" : "trash"} size={18} /></button></li>)}</ul> : <p className="meta">Save this clip's color to use it again on any video.</p>}
    <form className="look-new" onSubmit={ev => { ev.preventDefault(); if (name.trim() && keep([{ id: crypto.randomUUID(), name: name.trim(), fx: colorOf(fx) }, ...savedLooks()])) setName(""); }}>
      <input aria-label="Name for this look" placeholder="Name this look" maxLength={40} value={name} onChange={ev => setName(ev.target.value)} /><button className="chip" disabled={!name.trim() || !hasColor(fx) || list.length >= LOOKS_MOST}>Save look</button></form>
    {err ? <p className="warn" role="alert">{err}</p> : null}
  </>;
}
