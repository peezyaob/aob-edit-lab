import { memo, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import {
  clipLen, clipStart, dissolveAt, footLen, move, phrases, sec, speedOf, srcAt, srcFree, ticks, totalLen, trim,
  type Clip, type EditDoc, type Layer, type LayerKind, type Ticks,
} from "../lib/editModel";
import { hideKind, packRows, slideLayer, snap, snapPoints, trimLayer, type Result } from "../lib/layers";
import { getAsset } from "../lib/media";
import { reelFx } from "../lib/reelfx";
import { rampGain } from "../lib/renderDraft";
import type { Mark } from "../lib/directorMarks";
import { Icon } from "./icons";

export const ZOOM = [16, 320] as const;
export const TRACKS: Record<LayerKind, { label: string; icon: string }> = {
  text: { label: "Text", icon: "text" }, graphic: { label: "Graphics", icon: "graphics" }, effect: { label: "Effects", icon: "effects" }, broll: { label: "B-roll", icon: "image" },
  voice: { label: "Voice", icon: "mic" }, music: { label: "Music", icon: "music" }, sfx: { label: "Sound effects", icon: "audio" },
};
const ABOVE: LayerKind[] = ["text", "graphic", "effect", "broll"], BELOW: LayerKind[] = ["voice", "music", "sfx"];
const CHUNK = 512, FOOT = 58, WAVE = 30, ROW = 44;
export type Edit = { begin: () => void; live: (r: Result) => void; end: () => void; apply: (r: Result, say?: string) => void };

// --- filmstrip: real frames of the footage, sampled once into one sheet -----------------------
export type Film = { sheet: HTMLCanvasElement; have: boolean[]; every: number; w: number; h: number; cols: number; version: number };
export function useFilm(url: string, duration: number): Film | null {
  const [film, setFilm] = useState<Film | null>(null);
  useEffect(() => url && duration ? sampleFilm(url, duration, 240, setFilm) : undefined, [url, duration]);
  return film;
}
/** Draws up to `most` frames of a video into one sheet. Returns a way to stop. */
function sampleFilm(url: string, duration: number, most: number, setFilm: (f: Film) => void, over?: () => void): () => void {
    let live = true, cors = true;
    const v = document.createElement("video");
    v.muted = true; v.playsInline = true; v.preload = "auto"; v.crossOrigin = "anonymous";
    v.style.cssText = "position:fixed;left:0;top:0;width:2px;height:2px;opacity:.01;pointer-events:none;z-index:-1"; v.setAttribute("aria-hidden", "true");
    document.body.append(v);
    v.onerror = () => { if (cors && live) { cors = false; v.removeAttribute("crossorigin"); v.src = url; } else over?.(); };
    v.onloadedmetadata = async () => { // not loadeddata: an iPhone loads no picture until the file is moved
      v.onloadedmetadata = null;
      if (!v.videoWidth) { await new Promise<void>(r => { const t = setTimeout(r, 1500); v.onresize = () => { clearTimeout(t); r(); }; }); if (!live || !v.videoWidth) { if (live) over?.(); return; } } // its size can come a moment after its length
      const n = Math.max(1, Math.min(most, Math.ceil(duration * 2))), every = duration / n, h = 96, w = Math.max(24, Math.round((h * v.videoWidth) / v.videoHeight)), cols = 20;
      const sheet = document.createElement("canvas"); sheet.width = w * cols; sheet.height = h * Math.ceil(n / cols);
      const c = sheet.getContext("2d")!, have: boolean[] = Array(n).fill(false);
      const order: number[] = []; for (const step of [16, 4, 1]) for (let i = 0; i < n; i += step) if (!order.includes(i)) order.push(i); // rough strip first, then fill in
      let k = 0;
      for (const i of order) {
        if (!live) return;
        v.currentTime = Math.min(duration - 0.05, (i + 0.5) * every);
        await new Promise<void>(r => { const t = setTimeout(r, 4000); v.onseeked = () => { clearTimeout(t); r(); }; });
        if (!live || v.readyState < 2) continue;
        c.drawImage(v, (i % cols) * w, Math.floor(i / cols) * h, w, h); have[i] = true;
        if (++k % 6 === 0 || k === order.length || k < 4) setFilm({ sheet, have, every, w, h, cols, version: k });
      }
      v.onerror = null; v.removeAttribute("src"); v.load(); v.remove(); over?.();
    };
    v.src = url;
    return () => { live = false; v.onerror = null; v.removeAttribute("src"); v.load(); v.remove(); };
}
type Shot = { film?: Film; peaks?: number[] };
/** Frames and sound waves of the files added as footage, read one at a time so a phone isn't swamped. */
function useShots(clips: Clip[]): Map<string, Shot> {
  const [shots, setShots] = useState<Map<string, Shot>>(() => new Map()), jobs = useRef(new Map<string, number>()), busy = useRef<(() => void) | null>(null), gone = useRef(false);
  const ids = [...new Set(clips.filter(c => c.media).map(c => c.media!))].join();
  const next = () => {
    if (busy.current || gone.current) return; const job = [...jobs.current].find(([, d]) => d > 0); if (!job) return; const [id, seconds] = job; jobs.current.set(id, 0);
    const put = (x: Shot) => { if (!gone.current) setShots(m => new Map(m).set(id, { ...m.get(id), ...x })); };
    let url = "", stop = () => {}; busy.current = () => { stop(); if (url) URL.revokeObjectURL(url); };
    const over = () => { busy.current?.(); busy.current = null; next(); };
    getAsset(id).then(async a => { if (!a || gone.current) { over(); return; } url = URL.createObjectURL(a.blob); put({ peaks: (await loadPeaks(url)).peaks }); if (!gone.current) stop = sampleFilm(url, seconds, 60, film => put({ film }), over); }).catch(over);
  };
  useEffect(() => { for (const c of clips) if (c.media && !jobs.current.has(c.media)) jobs.current.set(c.media, sec(c.mediaLen || 0)); next(); }, [ids]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { gone.current = false; return () => { gone.current = true; busy.current?.(); busy.current = null; jobs.current.clear(); }; }, []);
  return shots;
}
export function tileFor(f: Film, s: number) {
  const want = Math.max(0, Math.min(f.have.length - 1, Math.floor(s / f.every)));
  for (let d = 0; d < f.have.length; d++) { if (f.have[want - d]) return want - d; if (f.have[want + d]) return want + d; }
  return -1;
}
type Paint = (c: CanvasRenderingContext2D, x0: number, w: number, h: number) => void;
/** One 512px-wide piece of a lane. Only the pieces on screen exist, so long videos stay light. */
function Chunk({ x, left, w, h, paint }: { x: number; left: number; w: number; h: number; paint: Paint }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const r = Math.min(2, devicePixelRatio || 1); el.width = Math.ceil(w * r); el.height = Math.ceil(h * r);
    const c = el.getContext("2d")!; c.scale(r, r); paint(c, x, w, h);
  }, [paint, x, w, h]);
  return <canvas ref={ref} style={{ left: left + x, width: w, height: h }} aria-hidden="true" />;
}
function Chunks({ total, view, pad, h, paint }: { total: number; view: [number, number]; pad: number; h: number; paint: Paint }) {
  const out = [];
  for (let x = Math.max(0, Math.floor(view[0] / CHUNK) * CHUNK); x < Math.min(total, view[1]); x += CHUNK) out.push(<Chunk key={x} x={x} left={pad} w={Math.min(CHUNK, total - x)} h={h} paint={paint} />);
  return <>{out}</>;
}
function footage(doc: EditDoc, main: Film | null, shots: Map<string, Shot>, scale: number): Paint {
  return (c, x0, w, h) => {
    let seq = 0;
    for (const clip of doc.clips) {
      const a = sec(seq) * scale, b = a + sec(clipLen(clip)) * scale; seq += clipLen(clip);
      const film = clip.media ? shots.get(clip.media)?.film : main; if (!film || b <= x0 || a >= x0 + w) continue;
      const tw = (h * film.w) / film.h;
      c.save(); c.beginPath(); c.rect(a - x0, 0, b - a, h); c.clip();
      for (let x = a + Math.max(0, Math.floor((x0 - a) / tw)) * tw; x < Math.min(b, x0 + w); x += tw) {
        const i = tileFor(film, sec(srcAt(clip, ticks((x - a + Math.min(tw, b - x) / 2) / scale))));
        if (i >= 0) c.drawImage(film.sheet, (i % film.cols) * film.w, Math.floor(i / film.cols) * film.h, film.w, film.h, x - x0, 0, tw + 0.5, h);
      }
      c.restore();
    }
  };
}
function bars(c: CanvasRenderingContext2D, x: number, v: number, h: number) { const y = Math.max(1, Math.min(1, v) * (h - 4)); c.fillRect(x, (h - y) / 2, 2, y); }
function sound(doc: EditDoc, main: number[] | null, shots: Map<string, Shot>, scale: number): Paint {
  return (c, x0, w, h) => {
    c.fillStyle = "#8E3049"; let seq = 0;
    for (const clip of doc.clips) {
      const a = sec(seq) * scale, b = a + sec(clipLen(clip)) * scale, g = clip.fx?.mute ? 0 : clip.fx?.gain ?? 1, peaks = (clip.media ? shots.get(clip.media)?.peaks : main) || []; seq += clipLen(clip);
      for (let x = Math.max(a, x0); x < Math.min(b, x0 + w); x += 3) bars(c, x - x0, (peaks[Math.floor(sec(srcAt(clip, ticks((x - a) / scale))) * 20)] || 0) * g * rampGain(clip, ticks((x - a) / scale)), h);
    }
  };
}
const waves = new WeakMap<AudioBuffer, Float32Array>();
function peaksOf(b: AudioBuffer) {
  let p = waves.get(b); if (p) return p;
  const ch = b.getChannelData(0), hop = Math.floor(b.sampleRate / 40); p = new Float32Array(Math.ceil(ch.length / hop));
  for (let i = 0; i < p.length; i++) { let m = 0; for (let j = i * hop; j < Math.min(ch.length, (i + 1) * hop); j += 8) m = Math.max(m, Math.abs(ch[j])); p[i] = m; }
  waves.set(b, p); return p;
}
function LayerWave({ l, buf, w, scale }: { l: Layer; buf: AudioBuffer; w: number; scale: number }) {
  const ref = useRef<HTMLCanvasElement>(null), cw = Math.min(4000, Math.ceil(w));
  useEffect(() => {
    const el = ref.current; if (!el) return; el.width = cw; el.height = 34;
    const c = el.getContext("2d")!, p = peaksOf(buf); c.fillStyle = "rgba(255,255,255,.75)";
    for (let x = 0; x < cw; x += 3) bars(c, x, (p[Math.floor((sec(l.mediaIn || 0) + ((x / cw) * w) / scale) * 40)] || 0) * (l.gain ?? 1), 34);
  }, [l.mediaIn, l.gain, buf, cw, w, scale]);
  return <canvas ref={ref} aria-hidden="true" />;
}
function Poster({ l }: { l: Layer }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let url = "", live = true;
    void getAsset(l.media!).then(a => { if (a && live) { url = URL.createObjectURL(a.blob); setSrc(url); } }).catch(() => {});
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [l.media]);
  return !src ? null : l.still || l.shape === "image" ? <img src={src} alt="" draggable={false} /> : <video src={src + "#t=0.1"} muted playsInline preload="metadata" tabIndex={-1} />;
}

const clock = (t: Ticks) => { const s = Math.max(0, sec(t)); return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`; };
export const layerName = (l: Layer) => l.kind === "text" ? l.text || "Text" : l.kind === "effect" ? EFFECT_NAME[l.effect!] || reelFx(l.effect)?.name || "Effect" : l.name || (l.kind === "graphic" ? SHAPE_NAME[l.shape!] : TRACKS[l.kind].label);
export const EFFECT_NAME: Record<string, string> = { zoom: "Zoom punch", shake: "Shake", flash: "Flash", mono: "Black and white", vignette: "Vignette", grain: "Film grain", glitch: "Glitch", leak: "Light leak", bars: "Film bars" };
export const SHAPE_NAME: Record<string, string> = { image: "Photo or logo", box: "Frame", ring: "Highlight ring", arrow: "Arrow", bar: "Accent line", progress: "Progress bar" };

type Props = {
  doc: EditDoc; head: Ticks; playing: boolean; scale: number; setScale: (n: number) => void; sel: string; onSel: (id: string) => void; edit: Edit; locked: boolean;
  film: Film | null; peaks: number[] | null; marks: Mark[]; stretch?: [Ticks, Ticks] | null; soundOf: (id: string) => AudioBuffer | undefined; soundTick: number;
  onScrub: (t: Ticks) => void; onCue: (id: string) => void;
};
type Drag = { what: "clip-in" | "clip-out" | "layer-in" | "layer-out" | "layer"; id: string; x: number; base: EditDoc; points: Ticks[]; hit: boolean };

export function Timeline(p: Props) {
  const { doc, scale, setScale, edit } = p, strip = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(390), [view, setView] = useState<[number, number]>([0, 900]), [line, setLine] = useState<Ticks | null>(null);
  const [held, setLift] = useState<{ id: string; dx: number; to: number } | null>(null), lift = held && doc.clips.some(c => c.id === held.id) ? held : null; // the clip can go away while it is held
  const pad = Math.round(wide / 2), total = totalLen(doc), width = sec(total) * scale, foot = sec(footLen(doc)) * scale, shots = useShots(doc.clips);
  const user = useRef(-Infinity), set = useRef(-1), headNow = useRef(p.head); headNow.current = p.head;
  const lifted = useRef(false), scaleNow = useRef(scale); scaleNow.current = scale;

  useEffect(() => {
    const el = strip.current!; const ro = new ResizeObserver(() => setWide(el.clientWidth)); ro.observe(el); setWide(el.clientWidth);
    // Two fingers zoom the timeline; one finger scrolls it. While a clip is lifted, nothing scrolls.
    let from = 0, base = 0;
    const gap = (e: TouchEvent) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    const down = (e: TouchEvent) => { if (e.touches.length === 2) { from = gap(e); base = scaleNow.current; } };
    const drag = (e: TouchEvent) => { if (lifted.current) e.preventDefault(); if (e.touches.length === 2 && from) { e.preventDefault(); setScale(Math.max(ZOOM[0], Math.min(ZOOM[1], (base * gap(e)) / from))); } };
    const up = () => { from = 0; };
    const wheel = (e: WheelEvent) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); setScale(Math.max(ZOOM[0], Math.min(ZOOM[1], scaleNow.current * Math.exp(-e.deltaY / 200)))); } };
    el.addEventListener("touchstart", down, { passive: true }); el.addEventListener("touchmove", drag, { passive: false }); el.addEventListener("touchend", up); el.addEventListener("wheel", wheel, { passive: false });
    return () => { ro.disconnect(); el.removeEventListener("touchstart", down); el.removeEventListener("touchmove", drag); el.removeEventListener("touchend", up); el.removeEventListener("wheel", wheel); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const look = (x: number) => { const a = Math.floor((x - pad) / 256) * 256 - 256, b = a + Math.ceil(wide / 256) * 256 + 768; setView(v => v[0] === a && v[1] === b ? v : [a, b]); };
  // The playhead stays in the middle and the strip moves under it.
  useEffect(() => {
    const el = strip.current!, x = sec(p.head) * scale;
    if (!p.playing && performance.now() - user.current < 180) return;
    if (Math.abs(el.scrollLeft - x) >= 1) { el.scrollLeft = x; set.current = el.scrollLeft; }
    look(el.scrollLeft);
  }, [p.head, scale, wide, width]); // eslint-disable-line react-hooks/exhaustive-deps
  function onScroll() {
    const el = strip.current!; look(el.scrollLeft);
    if (Math.abs(el.scrollLeft - set.current) <= 1.5 || Math.abs(el.scrollLeft - sec(headNow.current) * scale) <= 1.5) return;
    user.current = performance.now(); set.current = -1; p.onScrub(Math.min(total, ticks(el.scrollLeft / scale)));
  }

  // --- dragging ------------------------------------------------------------------------------
  const drag = useRef<Drag | null>(null), press = useRef<{ t: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  function grab(e: RPointerEvent, what: Drag["what"], id: string) {
    if (p.locked) return;
    e.stopPropagation(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { what, id, x: e.clientX, base: doc, points: snapPoints(doc, p.head, id), hit: false };
    p.onSel(id); edit.begin();
  }
  function pull(e: RPointerEvent) {
    const g = drag.current; if (!g) return;
    const by = ticks((e.clientX - g.x) / scale), near = ticks(9 / scale), l = g.base.layers?.find(x => x.id === g.id), c = g.base.clips.find(x => x.id === g.id);
    let at: { t: Ticks; hit: boolean } | null = null;
    if (l && g.what === "layer") {
      const a = snap(l.start + by, g.points, near), b = snap(l.end + by, g.points, near), useEnd = b.hit && (!a.hit || Math.abs(b.t - l.end - by) < Math.abs(a.t - l.start - by));
      at = useEnd ? b : a; edit.live(slideLayer(g.base, g.id, useEnd ? b.t - (l.end - l.start) : a.t));
    } else if (l) { at = snap((g.what === "layer-in" ? l.start : l.end) + by, g.points, near); edit.live(trimLayer(g.base, g.id, g.what === "layer-in" ? "in" : "out", at.t)); }
    else if (c) {
      const start = clipStart(g.base, c.id)!, edge = g.what === "clip-in" ? start : start + clipLen(c);
      at = snap(edge + by, g.points.filter(x => x !== edge), near);
      edit.live(trim(g.base, c.id, g.what === "clip-in" ? "in" : "out", c.ramp ? srcFree(c, at.t - start) : (g.what === "clip-in" ? c.in : c.out) + Math.round((at.t - edge) * speedOf(c))));
    }
    if (at?.hit && !g.hit) navigator.vibrate?.(8);
    g.hit = !!at?.hit; setLine(at?.hit ? at.t : null);
  }
  function drop() { if (!drag.current) return; drag.current = null; setLine(null); edit.end(); }
  // Hold a clip to lift it, then slide it to a new spot.
  function hold(e: RPointerEvent, c: Clip) {
    if (p.locked || doc.clips.length < 2 || c.locked) return;
    const el = e.currentTarget as HTMLElement, id = e.pointerId, x = e.clientX;
    press.current = { x, y: e.clientY, t: setTimeout(() => { lifted.current = true; try { el.setPointerCapture(id); } catch { return; } navigator.vibrate?.(14); p.onSel(c.id); setLift({ id: c.id, dx: 0, to: doc.clips.indexOf(c) }); }, 320) };
  }
  function carry(e: RPointerEvent) {
    const h = press.current; if (!h) return;
    if (!lift) { if (Math.hypot(e.clientX - h.x, e.clientY - h.y) > 9) release(false); return; }
    const x = e.clientX - strip.current!.getBoundingClientRect().left + strip.current!.scrollLeft - pad;
    // Passing a neighbor's near edge by a thumb's width is enough, however long that clip is.
    let to = 0, s = 0, after = false;
    for (const c of doc.clips) { const a = sec(s) * scale, len = sec(clipLen(c)) * scale, past = Math.min(len / 2, 48); s += clipLen(c); if (c.id === lift.id) after = true; else if (x > (after ? a + past : a + len - past)) to++; }
    if (to !== lift.to) navigator.vibrate?.(8);
    setLift({ ...lift, dx: e.clientX - h.x, to });
  }
  function release(ok: boolean) {
    if (press.current) clearTimeout(press.current.t); press.current = null; lifted.current = false;
    if (lift) { if (ok && lift.to !== doc.clips.findIndex(c => c.id === lift.id)) edit.apply(move(doc, lift.id, lift.to), "Clip moved."); setLift(null); }
  }
  const cues = useMemo(() => phrases(doc), [doc]);
  const paintFilm = useMemo(() => p.film || shots.size ? footage(doc, p.film, shots, scale) : null, [doc.clips, p.film, shots, scale]); // eslint-disable-line react-hooks/exhaustive-deps
  const paintWave = useMemo(() => p.peaks?.length || shots.size ? sound(doc, p.peaks, shots, scale) : null, [doc.clips, p.peaks, shots, scale]); // eslint-disable-line react-hooks/exhaustive-deps
  const step = [0.5, 1, 2, 5, 10, 30, 60].find(s => s * scale >= 56) || 120;
  const shown = (a: Ticks, b: Ticks) => sec(b) * scale > view[0] - 200 && sec(a) * scale < view[1] + 200;

  function lane(kind: LayerKind) {
    const list = (doc.layers || []).filter(l => l.kind === kind); if (!list.length) return null;
    const { row, rows } = packRows(list), hidden = list.every(l => l.hidden), T = TRACKS[kind];
    return <div key={kind} className="tl-lane" data-kind={kind} style={{ height: rows * ROW }} role="group" aria-label={T.label}>
      <button className="tl-name" aria-label={`${hidden ? "Show" : "Hide"} ${T.label.toLowerCase()}`} aria-pressed={hidden} onClick={() => edit.apply(hideKind(doc, kind, !hidden), hidden ? `${T.label} back on.` : `${T.label} hidden. They won't be in the saved video either.`)}><Icon n={hidden ? "hide" : T.icon} size={18} /></button>
      {list.map(l => { if (!shown(l.start, l.end)) return null;
        const on = l.id === p.sel, free = on && !l.locked && !l.master, w = Math.max(14, sec(l.end - l.start) * scale), buf = l.media ? p.soundOf(l.media) : undefined;
        return <div key={l.id} className={`tl-item${on ? " on" : ""}${l.hidden ? " off" : ""}${free ? " free" : ""}`} style={{ left: pad + sec(l.start) * scale, width: w, top: row.get(l.id)! * ROW + 3 }}
          role="button" tabIndex={0} aria-pressed={on} aria-label={`${l.master ? "Master track" : T.label}: ${layerName(l)}, ${clock(l.start)} to ${clock(l.end)}`} onClick={() => p.onSel(l.id)} onKeyDown={e => { if (e.key === "Enter") p.onSel(l.id); }}
          onPointerDown={free ? e => grab(e, "layer", l.id) : undefined} onPointerMove={pull} onPointerUp={drop} onPointerCancel={drop}>
          {buf ? <LayerWave l={l} buf={buf} w={w} scale={scale} /> : l.kind === "broll" || l.shape === "image" ? <Poster l={l} /> : null}
          <span>{l.locked ? <Icon n="lock" size={13} /> : null}{l.master ? "Master: " : ""}{layerName(l)}</span>
          {(l.keys || []).map(k => <i key={k.t} className="tl-key" style={{ left: sec(k.t) * scale }} />)}
          {free ? <><b className="tl-edge in" onPointerDown={e => grab(e, "layer-in", l.id)} onPointerMove={pull} onPointerUp={drop} onPointerCancel={drop} /><b className="tl-edge out" onPointerDown={e => grab(e, "layer-out", l.id)} onPointerMove={pull} onPointerUp={drop} onPointerCancel={drop} /></> : null}
        </div>; })}
    </div>;
  }
  let seq = 0;
  return <div className="tl">
    <div className="tl-strip" ref={strip} onScroll={onScroll} onClick={e => { if (e.target === e.currentTarget || (e.target as HTMLElement).dataset.bg) p.onSel(""); }}>
      <div className="tl-track" style={{ width: width + pad * 2 }} data-bg="1" data-song={foot !== width || undefined}>
        <div className="tl-ruler" data-bg="1">
          {Array.from({ length: Math.floor(sec(total) / step) + 1 }, (_, i) => i * step).filter(s => s * scale > view[0] - 80 && s * scale < view[1] + 80).map(s => <span key={s} style={{ left: pad + s * scale }}>{Math.floor(s / 60)}:{String(step < 1 ? (s % 60).toFixed(1) : s % 60).padStart(step < 1 ? 4 : 2, "0")}</span>)}
          {(doc.markers || []).filter(m => shown(m.t, m.t)).map(m => <i key={m.id} className={m.beat ? "beat" : "mark"} style={{ left: pad + sec(m.t) * scale }} />)}
          {p.marks.map((m, i) => <i key={"d" + i} className="plan" data-lane={m.lane} style={{ left: pad + sec(m.at) * scale }} />)}
        </div>
        {ABOVE.map(lane)}
        <div className="tl-lane main" style={{ height: FOOT }} role="group" aria-label="Main footage">
          {paintFilm ? <Chunks total={foot} view={view} pad={pad} h={FOOT} paint={paintFilm} /> : null}
          {doc.clips.map((c, i) => { const a = seq; seq += clipLen(c); const on = c.id === p.sel, up = lift?.id === c.id; if (!shown(a, a + clipLen(c))) return null;
            return <div key={c.id} className={`tl-clip${on ? " on" : ""}${up ? " up" : ""}`} style={{ left: pad + sec(a) * scale, width: sec(clipLen(c)) * scale, transform: up ? `translate(${lift!.dx}px,-6px)` : undefined }}
              role="button" tabIndex={0} aria-pressed={on} aria-label={`Clip ${i + 1}${c.media ? `, ${c.name || "added file"}` : ""}, ${clock(a)} to ${clock(a + clipLen(c))}`} onClick={() => p.onSel(c.id)} onKeyDown={e => { if (e.key === "Enter") p.onSel(c.id); }}
              onPointerDown={e => hold(e, c)} onPointerMove={carry} onPointerUp={() => release(true)} onPointerCancel={() => release(false)} onContextMenu={e => e.preventDefault()}>
              {c.into && c.into !== "cut" ? <em aria-hidden="true"><Icon n="transitions" size={14} /></em> : null}
              <small>{c.locked ? <Icon n="lock" size={12} /> : null}{sec(clipLen(c)).toFixed(1)}s{c.ramp ? " · curve" : c.speed ? ` · ${c.speed}x` : ""}</small>
              {on && !c.locked ? <><b className="tl-edge in" onPointerDown={e => grab(e, "clip-in", c.id)} onPointerMove={pull} onPointerUp={drop} onPointerCancel={drop} /><b className="tl-edge out" onPointerDown={e => grab(e, "clip-out", c.id)} onPointerMove={pull} onPointerUp={drop} onPointerCancel={drop} /></> : null}
            </div>; })}
          {lift ? null : doc.clips.map((c, i) => { const x = dissolveAt(doc, i); if (!x || x.why) return null; const at = clipStart(doc, c.id)!; return shown(at - x.before, at + x.after) ? <i key={"x" + c.id} className="tl-cross" style={{ left: pad + sec(at - x.before) * scale, width: sec(x.before + x.after) * scale }} /> : null; })}
          {foot < width - 1 ? <div className="tl-gap" style={{ left: pad + foot, width: width - foot }}><span>Black until the song ends</span></div> : foot > width + 1 ? <div className="tl-gap past" style={{ left: pad + width, width: foot - width }}><span>After the song</span></div> : null}
          {lift ? <i className="tl-drop" style={{ left: pad + sec(doc.clips.filter(c => c.id !== lift.id).slice(0, lift.to).reduce((n, c) => n + clipLen(c), 0) + (lift.to > doc.clips.findIndex(c => c.id === lift.id) ? clipLen(doc.clips.find(c => c.id === lift.id)!) : 0)) * scale }} /> : null}
        </div>
        {paintWave ? <div className="tl-lane wave" style={{ height: WAVE }} role="img" aria-label="Sound wave of the footage"><Chunks total={foot} view={view} pad={pad} h={WAVE} paint={paintWave} /></div> : null}
        {cues.length ? <div className="tl-lane cues" style={{ height: 34 }} role="group" aria-label="Captions">{cues.map((q, i) => shown(q.start, q.end) ?
          <button key={q.id + i} style={{ left: pad + sec(q.start) * scale, width: Math.max(8, sec(q.end - q.start) * scale - 2) }} onClick={() => { p.onScrub(q.start); p.onCue(q.id); }}>{q.text}</button> : null)}</div> : null}
        {BELOW.map(lane)}
        {p.stretch ? <i className="tl-stretch" style={{ left: pad + sec(p.stretch[0]) * scale, width: sec(p.stretch[1] - p.stretch[0]) * scale }} /> : null}
        {line !== null ? <i className="tl-snap" style={{ left: pad + sec(line) * scale }} /> : null}
      </div>
    </div>
    <div className="tl-head" style={{ left: pad }} aria-hidden="true" />
  </div>;
}
export const TimelineView = memo(Timeline);
export const WAVE_RATE = 20;
export async function loadPeaks(url: string): Promise<{ peaks: number[]; why?: string }> {
  try {
    const r = await fetch(url); if (!r.ok) throw 0;
    if (Number(r.headers.get("content-length")) > 150e6) { void r.body?.cancel(); return { peaks: [], why: "This file is too big to draw its sound wave on a phone." }; }
    const a = await new OfflineAudioContext(1, 1, 22050).decodeAudioData(await r.arrayBuffer()), ch = a.getChannelData(0), hop = Math.max(1, Math.floor(a.sampleRate / WAVE_RATE)), out: number[] = [];
    for (let i = 0; i < ch.length; i += hop) { let m = 0; for (let j = i; j < Math.min(i + hop, ch.length); j++) m = Math.max(m, Math.abs(ch[j])); out.push(m); }
    return { peaks: out };
  } catch { return { peaks: [], why: "The sound wave couldn't be read for this file." }; }
}
