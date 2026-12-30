import { useEffect, useMemo, useRef, useState } from "react";
import { FX_GROUPS, REEL_FX, drawReelFx, inked, newFx, reelFx, type FxGroup, type ReelFx } from "../lib/reelfx";
import { TB, type Layer } from "../lib/editModel";
import { FONTS_USED } from "../lib/compose";
import { Fav, FavFull, useFavorites } from "./Fav";
import { usePickClip, type PhoneClip } from "./PhoneEdits";
import { Icon } from "./icons";
import "./reelfx.css";

// Everything on this page is drawn by the same code that draws the saved video, so what he sees here is what he gets.
export const FAV_ID = (id: string) => "reel:" + id;
type Source = CanvasImageSource & { width?: number; height?: number };
const still = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A plain street drawn in code, so an effect has something to work on. Two of them, for transitions. Never a person. */
const places = new Map<string, HTMLCanvasElement>();
export function place(second = false): HTMLCanvasElement {
  const key = second ? "b" : "a", had = places.get(key); if (had) return had;
  const el = document.createElement("canvas"); el.width = 540; el.height = 960; const c = el.getContext("2d")!, sky = c.createLinearGradient(0, 0, 0, 640);
  for (const [at, col] of second ? [[0, "#1B2A4A"], [0.6, "#4A5E8C"], [1, "#C9A27C"]] as const : [[0, "#6E8FB8"], [0.55, "#E8B48A"], [1, "#F4D9A8"]] as const) sky.addColorStop(at, col);
  c.fillStyle = sky; c.fillRect(0, 0, 540, 960); c.fillStyle = second ? "#F5EBD2" : "#FFE9B8"; c.beginPath(); c.arc(second ? 400 : 150, second ? 190 : 250, second ? 38 : 62, 0, 7); c.fill();
  const tall = second ? [300, 420, 250, 470, 340, 390] : [240, 380, 300, 200, 430, 280], ink = second ? ["#151C30", "#1E2740"] : ["#4C2B38", "#6B2438"];
  tall.forEach((h, i) => { const x = i * 92 - 6; c.fillStyle = ink[i % 2]; c.fillRect(x, 700 - h, 94, h); c.fillStyle = second ? "#F2C76B" : "#F6D9A0"; for (let y = 700 - h + 22; y < 670; y += 34) for (let n = 0; n < 3; n++) if ((i * 7 + n * 3 + y) % 5 > 1) c.fillRect(x + 14 + n * 25, y, 13, 17); });
  c.fillStyle = second ? "#23262E" : "#4A4246"; c.fillRect(0, 700, 540, 260); c.fillStyle = second ? "#C9AA62" : "#F3EBDD"; for (let i = 0; i < 5; i++) { const y = 725 + i * 48, w = 8 + i * 5; c.fillRect(270 - w / 2, y, w, 26); }
  c.fillStyle = second ? "#8E3049" : "#C9AA62"; c.beginPath(); c.roundRect(300, 742, 190, 58, 16); c.fill(); c.beginPath(); c.roundRect(338, 706, 108, 50, 18); c.fill(); c.fillStyle = "#17120F"; for (const x of [342, 446]) { c.beginPath(); c.arc(x, 802, 22, 0, 7); c.fill(); }
  places.set(key, el); return el;
}
const size = (p: Source): [number, number] => p instanceof HTMLVideoElement ? [p.videoWidth, p.videoHeight] : [Number(p.width) || 0, Number(p.height) || 0];
function cover(c: CanvasRenderingContext2D, p: Source) { const { width: W, height: H } = c.canvas, [w, h] = size(p); if (!w || !h) return; const k = Math.max(W / w, H / h); c.drawImage(p, (W - w * k) / 2, (H - h * k) / 2, w * k, h * k); }
/** One moment of an effect, over a picture. A transition changes from one picture to the other at its middle, as it does on a real cut. */
export function paintFx(el: HTMLCanvasElement, f: ReelFx, p: number, pic?: Source | null, set: Partial<Layer> = {}) {
  const c = el.getContext("2d")!; c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = "#000"; c.fillRect(0, 0, el.width, el.height);
  cover(c, f.group === "cut" && p >= 0.5 && !(pic instanceof HTMLVideoElement) ? place(true) : pic || place());
  const layer = { id: "x", start: 0, end: Math.round(f.secs * TB), ...newFx(f, [], 0, TB).layer, ...set } as Layer;
  drawReelFx(c, layer, Math.min(layer.end - 1, Math.round(p * layer.end)), {});
}
/** The moment that shows an effect best when it stands still. */
const BEST: Record<string, number> = { "beat-pulse": 0.13, heartbeat: 0.01, "spin-settle": 0.2, "drop-bounce": 0.2, "crash-zoom": 0.6, quake: 0.12, "slow-pull": 0.05, "side-drift": 0.95, "color-arrives": 0.1, slices: 0.28, "curtain-open": 0.45, "slow-strobe": 0.28, burst: 0.35, "torn-edge": 0.5, "cross-out": 0.75, ticker: 0.4, negative: 0.4, "burgundy-wipe": 0.36, "stripe-wipe": 0.3, "slant-wipe": 0.36, blinds: 0.36, shutter: 0.36, curtains: 0.27, iris: 0.36, "paper-rip": 0.5, "whip-left": 0.3, "whip-right": 0.3, "whip-up": 0.3, "zoom-through": 0.4, "spin-through": 0.25, "blur-through": 0.42, "glitch-cut": 0.45, "camera-flash": 0.62, "film-burn": 0.38, "triple-stack": 0.6, "step-zoom": 0.9, "slow-push": 0.98, sway: 0.2, rise: 0.95 };
const best = (f: ReelFx) => BEST[f.id] ?? (f.group === "words" || f.group === "graphic" ? 0.7 : 0.5);
let ready: Promise<unknown> | null = null;
const fonts = () => ready ??= Promise.all(FONTS_USED.map(x => document.fonts.load(x).catch(() => null)));

/** A small still of the effect. It plays once when pointed at. */
export function FxThumb({ f, pic }: { f: ReelFx; pic?: Source | null }) {
  const el = useRef<HTMLCanvasElement>(null), raf = useRef(0);
  const rest = () => { cancelAnimationFrame(raf.current); if (el.current) paintFx(el.current, f, best(f), pic); };
  useEffect(() => { let on = true; rest(); void fonts().then(() => { if (on) rest(); }); return () => { on = false; cancelAnimationFrame(raf.current); }; }, [f, pic]); // eslint-disable-line react-hooks/exhaustive-deps
  function play() { if (still() || !matchMedia("(hover: hover)").matches) return; const t0 = performance.now(); cancelAnimationFrame(raf.current); const go = (t: number) => { const p = (t - t0) / 1000 / f.secs; if (p >= 1 || !el.current) { rest(); return; } paintFx(el.current, f, Math.max(0, p), pic); raf.current = requestAnimationFrame(go); }; raf.current = requestAnimationFrame(go); }
  return <canvas ref={el} width={135} height={240} aria-hidden="true" onPointerEnter={play} onPointerLeave={rest} />;
}
/** Group buttons, the search box and the list they leave. Used by the page and by the editor's Effects sheet. */
export function useFxList(first: FxGroup | "favorites" | "" = "camera") {
  const [group, setGroup] = useState<FxGroup | "favorites" | "">(first), [q, setQ] = useState(""), favs = useFavorites(), t = q.trim().toLowerCase();
  const list = useMemo(() => t ? REEL_FX.filter(f => t.split(/\s+/).every(w => `${f.name} ${f.what} ${FX_GROUPS.find(g => g[0] === f.group)![1]}`.toLowerCase().includes(w))) : group === "favorites" ? REEL_FX.filter(f => favs.list.some(x => x.kind === "effect" && x.id === FAV_ID(f.id))) : REEL_FX.filter(f => f.group === group), [t, group, favs.list]);
  return { group, setGroup: (g: FxGroup | "favorites" | "") => { setQ(""); setGroup(g); }, q, setQ, favs, list, searching: !!t };
}

function Stage({ f, words, ink, strong }: { f: ReelFx; words: string; ink: string; strong: number }) {
  const el = useRef<HTMLCanvasElement>(null), raf = useRef(0), film = useRef<HTMLVideoElement>(null), url = useRef("");
  const [on, setOn] = useState(false), [mine, setMine] = useState(""), [bad, setBad] = useState("");
  const set = { amount: strong, ...(f.text ? { text: words } : {}), ...(ink ? { color: ink } : {}) }, now = useRef({ f, set }); now.current = { f, set };
  const pic = () => mine && film.current && film.current.readyState >= 2 ? film.current : null;
  const rest = () => { if (el.current) paintFx(el.current, now.current.f, best(now.current.f), pic(), now.current.set); };
  function halt() { cancelAnimationFrame(raf.current); film.current?.pause(); setOn(false); }
  function play() {
    cancelAnimationFrame(raf.current); setOn(true); const t0 = performance.now(), v = pic() as HTMLVideoElement | null; if (v) { if (v.ended || v.currentTime > v.duration - f.secs) v.currentTime = 0; void v.play().catch(() => undefined); }
    const go = (t: number) => { const p = (t - t0) / 1000 / now.current.f.secs; if (p >= 1) { halt(); rest(); return; } if (el.current) paintFx(el.current, now.current.f, Math.max(0, p), pic(), now.current.set); raf.current = requestAnimationFrame(go); };
    raf.current = requestAnimationFrame(go);
  }
  // Picking one is a tap, so it plays once right away. The first one on the page waits.
  const first = useRef(true);
  useEffect(() => { halt(); rest(); void fonts().then(() => { if (first.current) rest(); first.current = false; }); if (!first.current && !still()) play(); }, [f]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!on) rest(); }, [words, ink, strong, mine]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { cancelAnimationFrame(raf.current); if (url.current) URL.revokeObjectURL(url.current); }, []);
  return <div className="fxr-stage">
    <div className="fxr-screen"><canvas ref={el} width={540} height={960} role="img" aria-label={`${f.name}: ${f.what}`} />
      <button className="fxr-play" aria-label={on ? "Stop" : `Play ${f.name}`} data-on={on || undefined} onClick={() => { if (on) { halt(); rest(); } else play(); }}><Icon n={on ? "pause" : "play"} size={26} /></button></div>
    <video ref={film} muted playsInline preload="auto" hidden onLoadedData={rest} onSeeked={() => { if (!on) rest(); }} onError={() => { if (mine) { setBad("This browser can't play that video. Try an .mp4."); setMine(""); } }} />
    <label className="fxr-try">{mine ? "Try another clip" : "Try it on my clip"}<input type="file" accept="video/*,.mov,.mp4,.m4v" onChange={ev => { const x = ev.target.files?.[0]; ev.target.value = ""; if (!x || !film.current) return; setBad(""); if (url.current) URL.revokeObjectURL(url.current); url.current = URL.createObjectURL(x); film.current.src = url.current; film.current.load(); setMine(x.name); }} /></label>
    {bad ? <p className="warn" role="alert">{bad}</p> : null}
  </div>;
}

/** Library, Effects: all 100, tried here and taken straight into the editor. */
export function ReelFxLibrary({ onPhone }: { onPhone: (c: PhoneClip) => void }) {
  const l = useFxList(), [id, setId] = useState(REEL_FX[0].id), f = reelFx(id)!, [words, setWords] = useState(f.text || ""), [ink, setInk] = useState(""), [strong, setStrong] = useState(f.amount), top = useRef<HTMLDivElement>(null);
  const use = usePickClip(c => onPhone({ ...c, fx: { id, amount: strong, ...(f.text ? { text: words } : {}), ...(ink ? { color: ink } : {}) } }));
  const pick = (x: ReelFx) => { setId(x.id); setWords(x.text || ""); setInk(""); setStrong(x.amount); if (matchMedia("(max-width: 899px)").matches) top.current?.scrollIntoView({ block: "start", behavior: still() ? "auto" : "smooth" }); };
  return <div className="fxr" ref={top}>
    <Stage f={f} words={words} ink={ink} strong={strong} />
    <div className="fxr-info"><div className="fxr-name"><h3>{f.name}</h3><Fav favs={l.favs} kind="effect" id={FAV_ID(f.id)} name={f.name} /></div><p>{f.what}</p>
      {f.text ? <label className="fxr-words">Words<textarea rows={Math.min(3, words.split("\n").length)} maxLength={120} value={words} onChange={e => setWords(e.target.value)} /></label> : null}
      <label className="fxr-strong">Strength<input type="range" min={0.1} max={1} step={0.05} value={strong} onChange={e => setStrong(Number(e.target.value))} /></label>
      {inked(f) ? <label className="fxr-ink">Color<input type="color" value={(ink || f.ink || "#FFF8ED").toLowerCase()} onChange={e => setInk(e.target.value.toUpperCase())} /></label> : null}
      {use.input}<button className="btn fxr-use" disabled={use.busy || (!!f.text && !words.trim())} onClick={use.pick}>{use.busy ? "Opening your video…" : "Use it on a video"}</button>
      {use.err ? <p className="warn" role="alert">{use.err}</p> : null}<FavFull favs={l.favs} /></div>
    <div className="fxr-list"><FxTabs l={l} />
      {l.list.length ? <ul>{l.list.map(x => <li key={x.id}><button aria-pressed={x.id === id} onClick={() => pick(x)}><FxThumb f={x} /><b>{x.name}</b></button></li>)}</ul>
        : <p className="empty">{l.searching ? "No effect matches that." : "Nothing saved yet. Tap the bookmark on one you like."}</p>}</div>
  </div>;
}
export function FxTabs({ l, extra }: { l: ReturnType<typeof useFxList>; extra?: string }) {
  const n = (g: FxGroup) => REEL_FX.filter(f => f.group === g).length;
  return <div className="fxr-bar"><input type="search" aria-label="Find an effect" placeholder="Find an effect" value={l.q} onChange={e => l.setQ(e.target.value)} />
    <div className="lib-tabs" role="group" aria-label="Kind of effect">{extra ? <button aria-pressed={!l.searching && l.group === ""} onClick={() => l.setGroup("")}>{extra}</button> : null}
      {FX_GROUPS.map(([g, name]) => <button key={g} aria-pressed={!l.searching && l.group === g} onClick={() => l.setGroup(g)}>{name} <small>{n(g)}</small></button>)}
      <button aria-pressed={!l.searching && l.group === "favorites"} onClick={() => l.setGroup("favorites")}>Saved</button></div></div>;
}
