import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import {
  CAP_DEFAULT, createDoc, split, trim, move, remove, duplicate, setFx, history, commit, undo, redo, settle, locate, phrases, exportList, lengthOf, parseDoc, relink, serialize,
  totalLen, masterOf, clipLen, clipStart, cutOut, keepOnly, momentIn, stretchIn, frameTicks, sec, srcAt, ticks, type EditDoc, type History, type Layer, type Ticks,
} from "../lib/editModel";
import { addLayer, copyLayer, detectBeats, dropLayer, isAudio, isVisual, patchLayer, placeAt, placeLayer, planLayers, setBeats, splitLayer, toggleMarker, type Result } from "../lib/layers";
import { directorMarks } from "../lib/directorMarks";
import type { Timed } from "../lib/recipeView";
import { pickMime } from "../lib/renderDraft";
import { NO_PICTURE, Player, saveVideo, type Lost, type Saved } from "../lib/player";
import { accepts, findAgain } from "../lib/media";
import type { Box } from "../lib/compose";
import { loadRenderReview, loadSourceUrl } from "../lib/labDocs";
import { DirectorRail } from "./DirectorRail";
import { EditorSide, useWide } from "./EditorSide";
import { ControlSheet, RevisionPanel, type Tab } from "./Controls";
import { AudioSheet, CanvasSheet, CueSheet, EffectSheet, GraphicSheet, LayerSheet, Sheet, TextSheet } from "./LayerSheets";
import { MusicSheet, useAddClips } from "./MusicSheet";
import { AutoSheet } from "./AutoSheet";
import { VisualInsert } from "./VisualInsert";
import type { VisualPlacement } from "../../../supabase/functions/_shared/visualPlacement";
import { ClipSheet, givenClip } from "./ClipSheet";
import { songGap } from "../lib/song";
import type { Eye } from "./ColorLab";
import { newFx, reelFx, type ReelFx } from "../lib/reelfx";
import { SOUND_ID, soundFx, startGain, type SoundFx } from "../lib/soundfx";
import { TimelineView, ZOOM, loadPeaks, useFilm } from "./Timeline";
import { Icon } from "./icons";
import "./editor.css";

// The editing workspace. Everything here is local to this device: the draft lives in this browser's
// storage, added files stay in its file store, and nothing is uploaded, saved to lab_docs, queued,
// approved or posted. The finished render and the original upload are never changed.

type Props = {
  videoId: string; versionIndex: number; versionName: string; renderId: string; url: string; uploadId?: string;
  edits?: Timed[]; animations?: Timed[]; captions?: { start: number; end: number; text: string }[];
  onBack: () => void;
  fx?: { id: string; amount?: number; text?: string; color?: string }; // a Reel effect picked in the Library, added once on opening
  sound?: string; // one of the 50 sound effects picked in the Library, added once on opening
  local?: boolean; // a file from this device, edited without uploading
  at?: number; // open at this second of the version, before any edits
  range?: { start: number; end: number }; // mark this stretch, in the same seconds
  original?: string; // a link to the original footage: open on that instead, read `at` and `range` as its seconds, and Back leaves
  visuals?: VisualPlacement[]; // exact reviewed room placements, in the finished cut clock
  clip?: { name: string; blob?: Blob; url?: string }; // an approved AI clip to offer as B-roll
};
type Space = Props & { kind: "render" | "source"; onUsed?: () => void; toSource?: () => Promise<void>; toRender?: () => void;
  fresh?: () => Promise<string> }; // a new link to the same file: the Lab's links stop working after 10 to 60 minutes
const KEY = (p: Pick<Props, "videoId" | "versionIndex" | "renderId">) => `studio.edit.v1.${p.videoId}.${p.versionIndex}.${p.renderId}`;
const MODE = "studio.editor.mode";
function store(key: string, value?: string) {
  try { if (value === undefined) return localStorage.getItem(key); localStorage.setItem(key, value); } catch { /* private mode or full */ }
  return null;
}
const clock = (t: Ticks) => { const s = Math.max(0, sec(t)); return `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, "0")}`; };

/** Two drafts can exist per version: one on the finished render, one on the original footage. */
export function Editor(p: Props) {
  if (p.local) return <Workspace {...p} kind="source" />;
  return <LabEditor {...p} />;
}
const NO_TIME = { at: undefined, range: undefined }; // the finished version and the original have different times: never use one on the other
function LabEditor(p: Props) {
  const [source, setSource] = useState(p.original || ""), [used, setUsed] = useState(false), id = p.uploadId, once = { clip: used ? undefined : p.clip, onUsed: () => setUsed(true) }; // the AI clip is offered until it is used or turned down, in either draft
  const again = async () => { const r = (await loadRenderReview(id!)).renders.find(x => x.id === p.renderId); if (!r?.output_url) throw new Error("No link for this version."); return r.output_url; };
  if (source) return <Workspace key="source" {...p} {...once} {...(p.original ? {} : NO_TIME)} kind="source" url={source} renderId={"source-" + p.uploadId} toRender={p.original ? undefined : () => setSource("")} fresh={() => loadSourceUrl(id!)} />;
  return <Workspace key="render" {...p} {...once} kind="render" toSource={id ? async () => setSource(await loadSourceUrl(id)) : undefined} fresh={id ? again : undefined} />;
}

type Panel = "" | "export" | "ctl" | "rev" | "text" | "audio" | "graphics" | "effects" | "captions" | "cue" | "layer" | "motion" | "canvas" | "ai" | "music" | "auto" | "clip";
const TOOLS: { id: string; label: string; icon: string; pro?: boolean }[] = [
  { id: "edit", label: "Edit", icon: "edit" }, { id: "clips", label: "Add clips", icon: "plus" }, { id: "music", label: "Music video", icon: "music", pro: true }, { id: "audio", label: "Audio", icon: "audio" }, { id: "text", label: "Text", icon: "text" }, { id: "captions", label: "Captions", icon: "captions" },
  { id: "graphics", label: "Graphics", icon: "graphics" }, { id: "animation", label: "Animation", icon: "motion", pro: true }, { id: "effects", label: "Effects", icon: "effects" }, { id: "transitions", label: "Transitions", icon: "transitions", pro: true },
  { id: "color", label: "Color", icon: "color", pro: true }, { id: "speed", label: "Speed", icon: "speed", pro: true }, { id: "ai", label: "AI Tools", icon: "ai" }, { id: "canvas", label: "Canvas", icon: "canvas", pro: true },
];

function Workspace(p: Space) {
  const [canRecord] = useState(() => typeof AudioContext !== "undefined" && typeof HTMLCanvasElement.prototype.captureStream === "function" && !!pickMime());
  const [h, setH] = useState<History | null>(null), now = useRef<History | null>(null), [problem, setProblem] = useState(""), [say, setSay] = useState("");
  const [head, setHead] = useState<Ticks>(0), [state, setState] = useState<"playing" | "paused" | "waiting">("paused");
  const [sel, setSel] = useState(""), [cue, setCue] = useState(""), [panel, setPanelRaw] = useState<Panel>(""), [tab, setTab] = useState<Tab>("Frame");
  const [scale, setScale] = useState(64), [guides, setGuides] = useState(false), [full, setFull] = useState(false), [compare, setCompare] = useState(false);
  const [pro, setPro] = useState(() => store(MODE) !== "simple"), [quality, setQuality] = useState(540);
  const [peaks, setPeaks] = useState<{ peaks: number[]; why?: string } | null>(null), [length, setLength] = useState(0);
  const [trial, setTrial] = useState<EditDoc | null>(null), [unsaved, setUnsaved] = useState(false);
  const [saving, setSaving] = useState<{ p: number; stop: { stop: boolean } } | null>(null), [saved, setSaved] = useState<(Saved & { url: string; name: string; doc: EditDoc }) | null>(null);
  // Every change goes through here, so work that finishes late (a recording, a copied file) lands on the latest draft.
  const put = (n: History) => { now.current = n; setH(n); };
  const [link, setLink] = useState(p.url);
  const [colorOk, setColorOk] = useState(true), [missing, setMissing] = useState<Lost[]>([]), [sounds, setSounds] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null), player = useRef<Player | null>(null), boxes = useRef<Box[]>([]), frame = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<Box | null>(null), [lines, setLines] = useState<"" | "x" | "y" | "xy">("");
  const [mark, setMark] = useState<[Ticks, Ticks] | null>(null), [given, setGiven] = useState(() => givenClip(p.clip)); // the marked stretch, in the main file's own time
  const opener = useRef<HTMLElement | null>(null), selNow = useRef(sel); selNow.current = sel;
  const setPanel = (n: Panel) => { if (n && !panel) opener.current = document.activeElement as HTMLElement | null; setPanelRaw(n); if (!n) requestAnimationFrame(() => opener.current?.focus()); };
  const real = h?.present, doc = trial ?? real, playing = state !== "paused", burned = p.kind === "render";
  const total = doc ? totalLen(doc) : 0, gap = real ? songGap(real) : 0;
  const film = useFilm(link, length), wide = useWide();

  // The page behind doesn't scroll while the workspace is open.
  useEffect(() => { const b = document.body.style, was = b.overflow; b.overflow = "hidden"; return () => { b.overflow = was; }; }, []);

  // Open the saved draft for this exact version, or start one once the length is known.
  const first = useRef<EditDoc | null>(null), shown = useRef(doc), drawn = useRef(false); shown.current = doc; drawn.current = !!film && !!peaks?.peaks.length;
  useEffect(() => {
    first.current = null;
    const json = store(KEY(p)); let doc0: EditDoc | null = null;
    // A draft this Studio can't open is copied aside before a new one takes its place.
    const aside = () => { store(KEY(p) + ".unread", json!); return store(KEY(p) + ".unread") === json ? " A copy of the old one was kept on this device." : ""; };
    if (json) try {
      const r = parseDoc(JSON.parse(json));
      if (r.doc && (p.local || r.doc.base.url.split("?")[0] === p.url.split("?")[0])) doc0 = { ...r.doc, base: { ...r.doc.base, url: p.url } };
      else setProblem("Your saved draft couldn't be opened: " + (r.error || "it was made from a different video file.") + " A new draft starts from the " + (burned ? "finished version." : "original footage.") + aside());
    } catch { setProblem("Your saved draft was damaged. A new draft was started." + aside()); }
    first.current = doc0;
    const pl = new Player(canvas.current!, 540); player.current = pl;
    pl.onTick = (t, b) => { boxes.current = b; setHead(t); setBox(b.find(x => x.id === selNow.current) || null); setColorOk(pl.colorOk); };
    pl.onState = setState;
    const failed = () => { if (player.current === pl) setProblem(navigator.onLine ? "This video's file is missing or can't be played on this device. Go back and check it." : "You're offline, so the video can't load. Your draft is safe on this device."); };
    let asked = -Infinity;
    pl.onFail = () => {
      if (pl.playing) pl.pause();
      if (!p.fresh || !navigator.onLine || performance.now() - asked < 30000) { failed(); return; }
      asked = performance.now(); // the link has probably run out: get a new one and carry on from the same spot
      p.fresh().then(u => { if (player.current !== pl) return; if (!drawn.current) setLink(u); pl.load(u); }).catch(failed);
    };
    pl.onReady = seconds => {
      if (!Number.isFinite(seconds) || seconds <= 0) { setProblem("This video's length can't be read, so it can't be edited here."); return; }
      if (!pl.sourceSize[0]) { setProblem(NO_PICTURE); return; }
      setLength(seconds); if (shown.current) { pl.setDoc(shown.current); pl.seek(pl.t); return; }
      try {
        const d = first.current || { ...createDoc({ videoId: p.videoId, versionIndex: p.versionIndex, renderId: p.renderId,
          base: { kind: p.kind, url: p.url, duration: ticks(seconds), fps: 30, label: p.versionName }, captions: p.captions }), ...(p.kind === "source" && p.captions?.length ? { capStyle: CAP_DEFAULT } : {}) };
        first.current = d; pl.t = Math.min(Number(d.extra.playhead) || 0, totalLen(d));
        // Where another screen asked to open. Anything that isn't a real moment of this version is ignored.
        const long = d.base.duration, m = p.range && Number.isFinite(p.range.start) && Number.isFinite(p.range.end) ? [ticks(Math.max(0, p.range.start)), Math.min(long, ticks(p.range.end))] as [Ticks, Ticks] : null, ok = !!m && m[1] - m[0] >= ticks(0.1);
        if (ok) setMark(m);
        if (typeof p.at === "number" && p.at >= 0 && ticks(p.at) < long) pl.t = momentIn(d, ticks(p.at)); else if (ok) pl.t = momentIn(d, m![0]);
        if (given) setPanelRaw("clip");
        put(history(d)); pl.setDoc(d); pl.seek(pl.t);
      } catch (e) { setProblem(e instanceof Error ? e.message : "This video can't be edited here."); }
    };
    pl.load(p.url);
    return () => { pl.close(); if (player.current === pl) player.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const pl = player.current; if (!pl || !doc) return; pl.setDoc(doc); void pl.gather().then(() => { setMissing(pl.lost); setSounds(n => n + 1); }); }, [doc]);
  useEffect(() => { player.current?.setQuality(quality); }, [quality]);
  useEffect(() => { if (player.current) { player.current.original = compare; player.current.draw(); } }, [compare]);
  useEffect(() => { setBox(boxes.current.find(x => x.id === sel) || null); }, [sel, doc]);
  useEffect(() => { let live = true; void loadPeaks(link).then(r => { if (live) setPeaks(r); }); return () => { live = false; }; }, [link]);
  // A preview belongs to its sheet: however that sheet goes away, the preview goes with it.
  useEffect(() => { if (panel !== "rev" && panel !== "auto") setTrial(null); }, [panel]);
  useEffect(() => { if (!say) return; const t = setTimeout(() => setSay(""), 6000); return () => clearTimeout(t); }, [say]);

  // Keep the draft and the playhead on this device. While playing, only the draft matters.
  const headKeep = playing ? -1 : head;
  useEffect(() => {
    if (!real) return;
    const t = setTimeout(() => { try { localStorage.setItem(KEY(p), serialize({ ...real, extra: { ...real.extra, playhead: headKeep < 0 ? player.current?.t || 0 : headKeep } })); setUnsaved(false); } catch { setUnsaved(true); } }, 150);
    return () => clearTimeout(t);
  }, [real, headKeep]); // eslint-disable-line react-hooks/exhaustive-deps
  // Leaving within that 150 ms still keeps the last change.
  const last = useRef(real); last.current = real;
  useEffect(() => { const keep = () => { if (last.current) store(KEY(p), serialize({ ...last.current, extra: { ...last.current.extra, playhead: player.current?.t || 0 } })); }; addEventListener("pagehide", keep); return () => { removeEventListener("pagehide", keep); keep(); }; }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const seek = useCallback((t: Ticks) => { player.current?.seek(t); }, []);
  const scrub = useCallback((t: Ticks) => { const pl = player.current; if (!pl) return; if (pl.playing) pl.pause(); pl.seek(t); }, []);
  function toggle() { const pl = player.current; if (!pl || !doc) return; if (pl.playing) pl.pause(); else pl.play().catch(e => setSay(e instanceof Error ? e.message : "Tap play again.")); }
  const step = (n: number) => scrub((player.current?.t || 0) + n * frameTicks(doc?.base.fps || 30));

  // Sliders, drags and typing show live, then count as one undo step. The step opens on the first change and
  // closes when the finger lifts or the field is left, or when anything else changes the draft first.
  const liveBase = useRef<EditDoc | null>(null);
  function closed() { const x = now.current!, b = liveBase.current; liveBase.current = null; return settle(x, b); }
  function apply(r: Result, done?: string) {
    if (!now.current) return; const out = commit(closed(), r); put(out.h);
    if (out.error) { setSay(out.error); return; }
    if (done !== undefined) setSay(done);
  }
  const edit = {
    begin: () => { if (!now.current) return; put(closed()); liveBase.current = now.current.present; },
    live: (r: Result) => { if ("error" in r) { setSay(r.error); return; } const x = now.current; if (!x) return; liveBase.current ??= x.present; put({ ...x, present: r.doc }); },
    end: () => { if (now.current) put(closed()); },
    apply, latest: () => now.current?.present,
  };
  const open = !!liveBase.current && liveBase.current !== real; // typed words not yet counted as a step
  const goBack = () => { if (now.current) put(undo(closed())); }, goOn = () => { if (now.current) put(redo(closed())); };
  const clip = real?.clips.find(c => c.id === sel), layer = real?.layers?.find(l => l.id === sel);
  const at = real ? locate(real, Math.min(head, totalLen(real))) : null;
  function add(l: Omit<Layer, "id" | "start" | "end">, seconds: number, from?: Ticks, done = "") {
    const real = now.current?.present; if (!real) return; // may be called long after the render it came from
    const all = totalLen(real), start = Math.max(0, Math.min(from ?? player.current?.t ?? 0, all - ticks(0.2))), end = Math.min(l.kind === "music" || l.kind === "voice" || l.kind === "sfx" || l.kind === "broll" ? Math.max(all, start + 1) : all, start + ticks(seconds));
    const r = addLayer(real, { ...l, start, end });
    apply(r, done); if ("error" in r) return false; if (r.id) { setSel(r.id); setPanel(l.kind === "text" ? "layer" : ""); if (!isAudio({ kind: l.kind })) scrub(Math.min(Math.round((start + end) / 2), start + ticks(0.4))); }
    return true;
  }
  /** One of the 100. A transition goes on the nearest cut. Its words can be typed straight away. */
  function addFx(f: ReelFx, more: Partial<Layer> = {}, from?: Ticks) {
    const real = now.current?.present; if (!real) return; const at = from ?? player.current?.t ?? 0, n = newFx(f, real.clips.slice(1).map(c => clipStart(real, c.id)!), at, totalLen(real));
    if (add({ ...n.layer, ...more }, f.secs, n.at, f.group === "cut" ? n.onCut ? `${f.name} is on the cut.` : `${f.name} added here. It looks best over a cut: split the clip or add another.` : `${f.name} added.`) && f.text) setPanel("layer");
  }
  /** One of the 50 sound effects, at the playhead. It starts under his voice; the layer's volume changes it. */
  const addSound = (f: SoundFx, from?: Ticks) => void add({ kind: "sfx", media: SOUND_ID + f.id, name: f.name, mediaLen: ticks(f.secs), gain: startGain(f) }, f.secs, from, `${f.name} added${from === undefined ? "" : " at the start. Drag it where you want it"}.`);
  const took = useRef(false);
  useEffect(() => { if (!h || took.current || !(p.fx || p.sound)) return; took.current = true; const s = soundFx(p.sound); if (s) addSound(s, 0); if (!p.fx) return; const f = reelFx(p.fx.id), { id: _, ...set } = p.fx; if (f) addFx(f, set, 0); }, [h]); // eslint-disable-line react-hooks/exhaustive-deps
  const drop = () => { setGiven(null); p.onUsed?.(); };
  const [finding, setFinding] = useState("");
  async function find(l: Lost, f: File) {
    setFinding(l.id);
    try { const was = now.current?.present; if (!was) return; const a = await findAgain(f, l.kind, l.kind === "lut" ? null : lengthOf(was, l.id)), d = now.current?.present; if (d) apply({ doc: relink(d, l.id, a.id) }, `${l.name} is back.`); }
    catch (x) { setSay(x instanceof Error ? x.message : "That file couldn't be read."); } finally { setFinding(""); }
  }
  const clips = useAddClips(() => now.current?.present, edit);
  useEffect(() => { if (clips.err) setSay(clips.err); }, [clips.err]);
  const eye = useMemo<Eye>(() => ({ sample: () => player.current?.sample() || null, painted: () => player.current?.painted || 0, flat: on => { const pl = player.current; if (pl && pl.flat !== on) { pl.flat = on; pl.draw(); } }, hasLut: id => !!player.current?.hasLut(id) }), []);
  const pickClip = (need: Tab) => { if (!clip && at) setSel(at.clip.id); setTab(need); setPanel("ctl"); };
  function tool(id: string) {
    if (trial) return;
    if (id === "clips") clips.pick();
    else if (id === "edit") { if (at) setSel(at.clip.id); setPanel(""); }
    else if (id === "animation") { if (layer && isVisual(layer)) setPanel("motion"); else pickClip("Motion"); }
    else if (id === "transitions") {
      // Pick the clip after the cut nearest the playhead.
      if (real && real.clips.length > 1) { const starts = real.clips.slice(1).map(c => ({ id: c.id, d: Math.abs(clipStart(real, c.id)! - head) })).sort((a, b) => a.d - b.d); if (!clip || clip.id === real.clips[0].id) setSel(starts[0].id); }
      setTab("Transitions"); setPanel("ctl");
    } else if (id === "color") pickClip("Color"); else if (id === "speed") pickClip("Speed");
    else setPanel(panel === id ? "" : id as Panel);
  }

  // --- touch the picture: drag to place, two fingers to size -----------------------------------
  const touch = useRef<{ id: string; base: EditDoc; at: Map<number, [number, number]>; from: [number, number]; gap: number; place: { x: number; y: number; s: number }; moved: boolean } | null>(null);
  const spot = (e: RPointerEvent): [number, number] => { const r = frame.current!.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  function down(e: RPointerEvent) {
    if (!real || trial || compare) return;
    const g = touch.current, pt = spot(e);
    if (g) { g.at.set(e.pointerId, pt); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); regrip(); return; }
    const hit = boxes.current.slice().reverse().find(b => pt[0] >= b.x && pt[0] <= b.x + b.w && pt[1] >= b.y && pt[1] <= b.y + b.h), keep = boxes.current.find(b => b.id === sel);
    const target = hit && hit.id !== sel && !(keep && pt[0] >= keep.x && pt[0] <= keep.x + keep.w && pt[1] >= keep.y && pt[1] <= keep.y + keep.h) ? hit : keep || hit;
    if (!target) { toggleLater.current = true; return; }
    if (playing) player.current?.pause();
    const l = real.layers!.find(x => x.id === target.id)!, pl = placeAt(l, player.current!.t);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); setSel(target.id); edit.begin();
    touch.current = { id: target.id, base: real, at: new Map([[e.pointerId, pt]]), from: pt, gap: 0, place: pl, moved: false };
  }
  const toggleLater = useRef(false);
  function regrip() { const g = touch.current!; const v = [...g.at.values()], l = last.current!.layers!.find(x => x.id === g.id); if (!l) return; g.place = placeAt(l, player.current!.t); g.base = last.current!; g.from = v.length > 1 ? [(v[0][0] + v[1][0]) / 2, (v[0][1] + v[1][1]) / 2] : v[0]; g.gap = v.length > 1 ? gapOf(v) : 0; }
  const gapOf = (v: [number, number][]) => { const r = frame.current!.getBoundingClientRect(); return Math.hypot((v[0][0] - v[1][0]) * r.width, (v[0][1] - v[1][1]) * r.height); };
  function pull(e: RPointerEvent) {
    const g = touch.current; if (!g || !g.at.has(e.pointerId)) return;
    g.at.set(e.pointerId, spot(e)); const v = [...g.at.values()], c: [number, number] = v.length > 1 ? [(v[0][0] + v[1][0]) / 2, (v[0][1] + v[1][1]) / 2] : v[0];
    let x = g.place.x + c[0] - g.from[0], y = g.place.y + c[1] - g.from[1]; if (!g.moved && Math.hypot(c[0] - g.from[0], c[1] - g.from[1]) < 0.008 && v.length < 2) return;
    g.moved = true; const sx = Math.abs(x - 0.5) < 0.018, sy = Math.abs(y - 0.5) < 0.012; if (sx) x = 0.5; if (sy) y = 0.5;
    const now = `${sx ? "x" : ""}${sy ? "y" : ""}` as typeof lines; if (now !== lines) { if (now.length > lines.length) navigator.vibrate?.(8); setLines(now); }
    const s = g.gap && v.length > 1 ? Math.max(0.1, Math.min(6, (g.place.s * gapOf(v)) / g.gap)) : g.place.s;
    edit.live(placeLayer(g.base, g.id, player.current!.t, { x: Math.max(-0.4, Math.min(1.4, x)), y: Math.max(-0.4, Math.min(1.4, y)), s }));
  }
  function up(e: RPointerEvent) {
    if (toggleLater.current) { toggleLater.current = false; if (sel) setSel(""); else toggle(); return; }
    const g = touch.current; if (!g) return; g.at.delete(e.pointerId);
    if (g.at.size) { regrip(); return; } touch.current = null; setLines(""); edit.end();
  }

  // --- saving a finished file --------------------------------------------------------------------
  // Leaving stops a save that is still running and lets go of a finished one.
  const run = useRef<{ stop: boolean } | null>(null), kept = useRef(""), leaving = useRef(-Infinity);
  useEffect(() => () => { if (run.current) run.current.stop = true; if (kept.current) URL.revokeObjectURL(kept.current); kept.current = ""; }, []);
  function leave(go: () => void) {
    if (saving && performance.now() - leaving.current > 6000) { leaving.current = performance.now(); setSay("A video is still saving. Tap again to stop it and leave."); return; }
    go();
  }
  async function save() {
    if (!real || saving) return;
    player.current?.pause(); const stop = { stop: false }; run.current = stop; setSaving({ p: 0, stop }); setSay(""); if (kept.current) URL.revokeObjectURL(kept.current); kept.current = ""; setSaved(null);
    try {
      const out = await saveVideo(real, x => setSaving(s => s ? { ...s, p: x } : s), stop, p.fresh); if (stop.stop) throw new Error("Saving stopped.");
      kept.current = URL.createObjectURL(out.blob); setSaved({ ...out, doc: real, url: kept.current, name: `${slug(p.versionName)}-edit.${out.mime.includes("mp4") ? "mp4" : "webm"}` });
    } catch (e) { setSay(e instanceof Error ? e.message : "The video didn't finish saving."); }
    setSaving(null);
  }
  async function keepSaved() {
    if (!saved) return; const file = new File([saved.blob], saved.name, { type: saved.blob.type });
    if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); return; } catch (e) { if ((e as Error).name === "AbortError") return; } }
    download(saved.name, saved.blob, saved.blob.type);
  }
  function exportDraft() {
    if (!real) return; const list = exportList(real), srt = list.captions.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`).join("\n");
    download(`${slug(p.versionName)}-edit.json`, JSON.stringify(list, null, 1), "application/json");
    if (srt) download(`${slug(p.versionName)}-captions.srt`, srt, "text/plain");
    setSay(srt ? "Edit list and caption downloads requested." : "Edit list download requested.");
  }
  function findBeats() {
    if (!real) return; const m = (layer?.kind === "music" ? layer : masterOf(real) || real.layers?.find(l => l.kind === "music")), buf = m && player.current?.sound(m.media!);
    if (!m || !buf) { setSay(m ? "The song is still loading. Try again in a moment." : "Add music first, then find the beats."); return; }
    const beats = detectBeats(buf.getChannelData(0), buf.sampleRate).map(s => ticks(s) - (m.mediaIn || 0) + m.start).filter(t => t >= m.start && t < m.end);
    if (!beats.length) { setSay("No clear beat in that song."); return; }
    apply(setBeats(real, beats), `${beats.length} beats marked. Clips and layers snap to them.`); if (panel !== "music") setPanel("");
  }
  const [opening, setOpening] = useState(false);
  async function openSource() { setOpening(true); try { await p.toSource!(); } catch { setSay("The original upload couldn't be opened. Check your connection, or it may have been removed."); setOpening(false); } }
  function usePlan() {
    if (!real) return; const plan = planLayers(real, p.edits, p.animations); let d = real;
    for (const l of plan.layers) { const r = addLayer(d, l); if ("doc" in r) d = r.doc; }
    const gone = plan.cut ? ` ${plan.cut} left out: ${plan.cut === 1 ? "its moment isn't" : "their moments aren't"} in this edit.` : "";
    if (d === real) { setSay(plan.cut ? "Nothing to add: the moments in this plan aren't in your edit." : "This version's plan has no effects to add."); return; }
    apply({ doc: d }, `${plan.layers.length} effect${plan.layers.length === 1 ? "" : "s"} added as layers.${gone}${plan.skipped.length ? ` Not available here: ${plan.skipped.join(", ")}.` : ""}`); setPanel("");
  }

  const cues = useMemo(() => (doc ? phrases(doc) : []), [doc]);
  const marks = useMemo(() => directorMarks(doc?.clips || [], p.edits, p.animations), [doc?.clips, p.edits, p.animations]); // eslint-disable-line react-hooks/exhaustive-deps
  const soundOf = useCallback((id: string) => player.current?.sound(id), []);
  const onSel = useCallback((id: string) => { setSel(id); setPanelRaw(x => x === "layer" || x === "motion" || x === "cue" ? "" : x); }, []);
  const onCue = useCallback((id: string) => { setCue(id); setPanelRaw("cue"); }, []);
  // Drags call the freshest edit functions without redrawing the timeline on every frame.
  const live = useRef(edit); live.current = edit;
  const steady = useMemo(() => ({ latest: () => now.current?.present, begin: () => live.current.begin(), live: (r: Result) => live.current.live(r), end: () => live.current.end(), apply: (r: Result, s?: string) => live.current.apply(r, s) }), []);
  const size = player.current?.size[0] ? player.current.size : [1080, 1920], ratio = size[0] / size[1];
  const stretch = real && mark ? stretchIn(real, ...mark) : null, span: [Ticks, Ticks] | null = stretch || (clip && real ? [clipStart(real, clip.id)!, clipStart(real, clip.id)! + clipLen(clip)] : null);
  const nowSrc = at ? srcAt(at.clip, at.offset) : 0;

  // Keyboard, for editing on a computer. Typing, sliders and dialogs keep their own keys.
  const [keysOpen, setKeysOpen] = useState(false);
  const splitHere = () => { if (!real) return; apply(layer && !layer.master ? splitLayer(real, layer.id, head) : split(real, head), "Split at the playhead."); };
  const dropPicked = () => {
    if (!real || (!clip && !layer)) return; const r = clip ? remove(real, clip.id) : dropLayer(real, layer!.id);
    apply(r, `${clip ? "Clip" : "Layer"} removed. Undo brings it back.`); if ("doc" in r) { setSel(""); setPanel(""); }
  };
  // A drag works from the draft it started on, so no key changes the draft until the mouse or finger lets go.
  const hand = useRef({ down: false, last: false }); // last: the mouse was used after the Tab key
  const press = useRef<(e: KeyboardEvent) => void>(() => {});
  press.current = e => {
    const on = e.target as HTMLElement, k = e.key.toLowerCase(), mod = e.metaKey || e.ctrlKey;
    if (e.defaultPrevented || e.altKey || !on.closest || document.querySelector("dialog[open]")) return;
    if (on.closest("input:not([type=range],[type=checkbox],[type=radio],[type=file]),textarea,select,[contenteditable]")) return;
    const did = (f: () => void) => { e.preventDefault(); f(); };
    if (k === "tab") { hand.current.last = false; return; }
    if (hand.current.down && !mod && k !== "?") { if ([" ", "delete", "backspace"].includes(k)) e.preventDefault(); return; }
    if (mod) {
      if (trial || hand.current.down) { if (k === "z" || k === "y") e.preventDefault(); return; }
      if (k === "z") did(e.shiftKey ? goOn : goBack); else if (k === "y") did(goOn);
      return;
    }
    if (k === "escape") { if (keysOpen) did(() => setKeysOpen(false)); else if (panel) did(() => setPanel("")); else if (full) did(() => setFull(false)); else if (sel) did(() => setSel("")); return; }
    if (k === "?") { did(() => setKeysOpen(x => !x)); return; }
    if (on.closest("input,video,audio,[role=slider],[role=application]")) return;
    // After a click, Space plays; it doesn't press the clicked button again. Reached with Tab, a button keeps its Space.
    if (k === " ") { const b = on.closest<HTMLElement>("button,a,summary,[role=button]"); if (!b || b.closest(".tl-clip,.tl-item") || hand.current.last) did(() => { if (b && !b.closest(".tl-clip,.tl-item")) b.blur(); if (!e.repeat) toggle(); }); return; }
    if (k === "arrowleft" || k === "arrowright") { if (!on.closest(".sheet")) did(() => { const way = k === "arrowleft" ? -1 : 1; if (e.shiftKey) scrub(Math.max(0, Math.min(total, (player.current?.t || 0) + way * ticks(1)))); else step(way); }); return; }
    if (k === "home") did(() => scrub(0)); else if (k === "end") did(() => scrub(total));
    else if (k === "+" || k === "=") did(() => setScale(s => Math.min(ZOOM[1], s * 1.6))); else if (k === "-") did(() => setScale(s => Math.max(ZOOM[0], s / 1.6)));
    else if (e.repeat || trial || !real) return;
    else if (k === "s") did(splitHere); else if (k === "m") did(() => apply(toggleMarker(real, head)));
    else if ((k === "delete" || k === "backspace") && !on.closest(".sheet")) did(dropPicked);
  };
  useEffect(() => { const key = (e: KeyboardEvent) => press.current(e); addEventListener("keydown", key); return () => removeEventListener("keydown", key); }, []);
  useEffect(() => {
    const h = hand.current, on = () => { h.down = true; h.last = true; }, off = () => { h.down = false; }, move = (e: PointerEvent) => { if (!e.buttons) h.down = false; };
    addEventListener("pointerdown", on, true); addEventListener("pointerup", off, true); addEventListener("pointercancel", off, true); addEventListener("blur", off); addEventListener("pointermove", move, true);
    return () => { removeEventListener("pointerdown", on, true); removeEventListener("pointerup", off, true); removeEventListener("pointercancel", off, true); removeEventListener("blur", off); removeEventListener("pointermove", move, true); };
  }, []);

  const T = ({ icon, label, on, act, off }: { icon: string; label: string; on?: boolean; act: () => void; off?: boolean }) =>
    <button className={"tool" + (on ? " on" : "")} aria-pressed={on} disabled={off} onClick={act}><Icon n={icon} /><span>{label}</span></button>;

  const director = (real: EditDoc) => <>
        <div className="rows">
          <button className="rowbtn" onClick={() => { setTrial(null); setPanel("rev"); }}><Icon n="ai" /><span><b>One-tap changes</b><small>More energy, stronger hook, cut dead space</small></span></button>
          <button className="rowbtn" onClick={() => { player.current?.pause(); setTrial(null); setPanel("auto"); }}><Icon n="effects" /><span><b>Suggest effects</b><small>{burned ? "Small zooms" : "Zooms, big words and flashes"} </small></span></button>
          {!burned && (p.edits?.length || p.animations?.length) ? <button className="rowbtn" onClick={usePlan}><Icon n="effects" /><span><b>Add the Director's effects</b><small>Added as layers you can change</small></span></button> : null}
          <button className="rowbtn" onClick={findBeats}><Icon n="music" /><span><b>Find the beats</b><small>Edits snap to them</small></span></button>
          {p.toSource ? <button className="rowbtn" disabled={opening} onClick={() => leave(() => void openSource())}><Icon n="video" /><span><b>{opening ? "Opening the original…" : "Edit the original footage"}</b><small>A separate draft with no captions or effects</small></span></button> : null}
        </div>
        <DirectorRail marks={burned ? marks : EMPTY} cues={cues} head={head} jump={t => { const l = locate(real, t); if (l) setSel(l.clip.id); scrub(t); }} />
        {peaks?.why ? <p className="meta">{peaks.why}</p> : null}
      </>;

  return <section className="ws" aria-label="Editing workspace" data-full={full || undefined} data-panel={panel || undefined} data-wide={wide || undefined}>
    <header className="ws-bar">
      <button className="ed-icon" aria-label="Back" onClick={() => leave(p.kind === "source" && p.toRender ? p.toRender : p.onBack)}><Icon n="back" /></button>
      <div className="ws-title"><strong>{p.versionName}</strong><small>{p.local ? "From this device" : p.kind === "source" ? "Original footage" : "Finished version"} · {unsaved ? "not saved" : "draft on this device"}</small></div>
      <button className="ed-icon" aria-label="Undo" title="Undo (Ctrl or Command + Z)" disabled={(!h?.past.length && !open) || !!trial} onClick={goBack}><Icon n="undo" /></button>
      <button className="ed-icon" aria-label="Redo" title="Redo (Shift + Ctrl or Command + Z)" disabled={!h?.future.length || open || !!trial} onClick={goOn}><Icon n="redo" /></button>
      <button className="ed-icon ws-keys" aria-label="Keyboard shortcuts" title="Keyboard shortcuts ( ? )" aria-expanded={keysOpen} onClick={() => setKeysOpen(x => !x)}><b aria-hidden="true">?</b></button>
      <button className="btn ws-export" disabled={!real || !!trial} onClick={() => setPanel(panel === "export" ? "" : "export")}>Export</button>
    </header>
    {problem || unsaved || missing.length ? <div className="ws-alerts">
      {problem ? <p className="warn" role="alert">{problem}</p> : null}
      {unsaved ? <p className="warn" role="alert">This device's storage is full, so this draft isn't being saved. Export before you leave.</p> : null}
      {missing.length ? <><p className="warn" role="alert">Missing from this device: {missing.map(l => l.name).join(", ")}. Find the file again, or remove it from the edit, before you export.</p>
        <div className="mv-row">{missing.map(l => <label key={l.id} className="chip find">{finding === l.id ? "Checking…" : `Find ${l.name}`}<input type="file" disabled={!!finding} accept={l.kind === "lut" ? ".cube" : accepts(l.kind)} onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void find(l, f); }} /></label>)}</div></> : null}
    </div> : null}

    {wide && real && !full ? <EditorSide doc={real} cues={cues} head={head} sel={sel} film={film} locked={!!trial} onCue={(id, t) => { scrub(t); onCue(id); }} onClip={(id, t) => { scrub(t); onSel(id); }} onAdd={() => clips.pick()} /> : null}

    <div className="ws-stage">
      <div className="ws-frame" ref={frame} style={{ aspectRatio: String(ratio), ["--r" as string]: ratio }} onPointerDown={down} onPointerMove={pull} onPointerUp={up} onPointerCancel={up}>
        <canvas ref={canvas} role="img" aria-label="Video preview" />
        {!doc && !problem ? <div className="ws-wait" role="status"><i aria-hidden="true"><b /><b /><b /><b /><b /></i>Loading the video</div> : null}
        {box && !playing && !compare ? <div className="ws-box" style={{ left: box.x * 100 + "%", top: box.y * 100 + "%", width: box.w * 100 + "%", height: box.h * 100 + "%" }} /> : null}
        {lines.includes("x") ? <i className="ws-guide x" /> : null}{lines.includes("y") ? <i className="ws-guide y" /> : null}
        {guides ? <div className="ws-safe" aria-hidden="true"><span>Buttons and caption cover this</span></div> : null}
        {compare ? <span className="ed-badge">{burned ? "Before your edits" : "Original footage"}</span> : trial ? <span className="ed-badge">Preview</span> : null}
        {state === "waiting" ? <span className="ed-badge right">Getting ready</span> : null}
      </div>
    </div>

    <div className="ws-transport">
      <span className="ws-time"><b>{clock(head)}</b> {clock(total)}</span>
      <div className="ws-play">
        {pro ? <button className="ed-icon" aria-label="Back one frame" onClick={() => step(-1)}><Icon n="left" /></button> : null}
        <button className="ed-play" aria-label={playing ? "Pause" : "Play"} onClick={toggle} disabled={!doc}><svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path d={playing ? "M4 3h4v14H4zM12 3h4v14h-4z" : "M5 2.5 17.5 10 5 17.5Z"} /></svg></button>
        {pro ? <button className="ed-icon" aria-label="Forward one frame" onClick={() => step(1)}><Icon n="right" /></button> : null}
      </div>
      <div className="ws-more">
        {pro ? <button className="ed-icon" aria-label="Add or remove a marker" disabled={!real} onClick={() => real && apply(toggleMarker(real, head))}><Icon n="marker" size={20} /></button> : null}
        <button className="ed-icon" aria-label="Hold to see it before your edits" aria-pressed={compare} onPointerDown={() => setCompare(true)} onPointerUp={() => setCompare(false)} onPointerCancel={() => setCompare(false)} onPointerLeave={() => setCompare(false)} onKeyDown={e => { if (e.key === " " || e.key === "Enter") setCompare(c => !c); }} onContextMenu={e => e.preventDefault()}><Icon n="compare" size={20} /></button>
        <button className="ed-icon" aria-label={full ? "Back to the timeline" : "Full screen"} onClick={() => setFull(!full)}><Icon n={full ? "shrink" : "full"} size={20} /></button>
      </div>
    </div>

    <div className="ws-lower">
      {p.visuals?.length && real && !trial && !saving ? <VisualInsert visuals={p.visuals} latest={edit.latest} apply={apply}/> : null}
      {given && !trial ? <div className="ws-stretch"><span>AI clip ready: {given.name}</span><button className="chip" onClick={() => setPanel("clip")}>Add it</button><button className="ed-icon" aria-label="Don't add the AI clip" onClick={() => { drop(); if (panel === "clip") setPanel(""); }}><Icon n="close" size={18} /></button></div> : null}
      {mark && real && !trial ? <div className="ws-stretch" role="group" aria-label="Marked stretch">{stretch ? <><span>Marked <b>{clock(stretch[0])}</b> to <b>{clock(stretch[1])}</b></span>
        <button className="chip" onClick={() => { const r = cutOut(real, ...stretch); apply(r, "That stretch is cut out. Undo brings it back."); if ("doc" in r) seek(Math.min(stretch[0], totalLen(r.doc))); }}>Cut it out</button>
        <button className="chip" onClick={() => { const r = keepOnly(real, ...stretch); apply(r, "Only that stretch is left. Undo brings the rest back."); if ("doc" in r) seek(0); }}>Keep only this</button></> : <span>The marked stretch isn't in the edit now.</span>}
        <button className="ed-icon" aria-label="Clear the mark" onClick={() => setMark(null)}><Icon n="close" size={18} /></button></div> : null}
      {doc ? <div className="ws-tl">
        <TimelineView doc={doc} head={head} playing={playing} scale={scale} setScale={setScale} sel={sel} onSel={onSel} edit={steady} locked={!!trial} film={film} peaks={peaks?.peaks || null} marks={burned ? marks : EMPTY} stretch={trial ? null : stretch} soundOf={soundOf} soundTick={sounds} onScrub={scrub} onCue={onCue} />
        <div className="ws-zoom"><button aria-label="Zoom out timeline" disabled={scale <= ZOOM[0]} onClick={() => setScale(Math.max(ZOOM[0], scale / 1.6))}>−</button><button aria-label="Zoom in timeline" disabled={scale >= ZOOM[1]} onClick={() => setScale(Math.min(ZOOM[1], scale * 1.6))}>+</button></div>
      </div> : <div className="ws-tl skeleton" />}
      {clip && real && !trial ? <nav className="ws-tools" aria-label="Clip tools">
        <button className="tool back" aria-label="Done with this clip" onClick={() => { setSel(""); setPanel(""); }}><Icon n="back" /></button>
        <T icon="split" label="Split" act={() => apply(split(real, head), "Split at the playhead.")} />
        <T icon="in" label="Start here" off={at?.clip.id !== clip.id} act={() => { const s = clipStart(real, clip.id)!; apply(trim(real, clip.id, "in", nowSrc), "Trimmed the start."); seek(s); }} />
        <T icon="out" label="End here" off={at?.clip.id !== clip.id} act={() => apply(trim(real, clip.id, "out", nowSrc), "Trimmed the end.")} />
        <T icon="speed" label="Speed" on={panel === "ctl" && tab === "Speed"} act={() => pickClip("Speed")} />
        <T icon="audio" label="Volume" act={() => pickClip("Audio")} />
        <T icon="motion" label="Motion" act={() => pickClip("Motion")} />
        <T icon="color" label="Color" act={() => pickClip("Color")} />
        <T icon="canvas" label="Frame" act={() => pickClip("Frame")} />
        <T icon="left" label="Earlier" off={real.clips[0].id === clip.id} act={() => apply(move(real, clip.id, real.clips.indexOf(clip) - 1), "Moved earlier.")} />
        <T icon="right" label="Later" off={real.clips[real.clips.length - 1].id === clip.id} act={() => apply(move(real, clip.id, real.clips.indexOf(clip) + 1), "Moved later.")} />
        <T icon="copy" label="Copy" act={() => apply(duplicate(real, clip.id), "Copied right after this clip.")} />
        <T icon={clip.locked ? "unlock" : "lock"} label={clip.locked ? "Unlock" : "Lock"} act={() => apply(setFx(real, [clip.id], clip.fx ? {} : null, { locked: !clip.locked }), clip.locked ? "Unlocked." : "Locked. Edits and one-tap changes leave it alone.")} />
        <T icon="trash" label="Delete" act={() => { const r = remove(real, clip.id); apply(r, "Clip removed. Undo brings it back."); if ("doc" in r) setSel(""); }} />
      </nav> : layer && real && !trial ? <nav className="ws-tools" aria-label="Layer tools">
        <button className="tool back" aria-label="Done with this layer" onClick={() => { setSel(""); setPanel(""); }}><Icon n="back" /></button>
        <T icon={isAudio(layer) ? "audio" : "edit"} label={isAudio(layer) ? "Volume" : "Edit"} on={panel === "layer"} act={() => setPanel(panel === "layer" ? "" : "layer")} />
        {isVisual(layer) ? <T icon="motion" label="Motion" on={panel === "motion"} act={() => setPanel(panel === "motion" ? "" : "motion")} /> : null}
        {layer.master ? <T icon="edit" label="Song" on={panel === "music"} act={() => setPanel(panel === "music" ? "" : "music")} /> : <T icon="split" label="Split" act={() => apply(splitLayer(real, layer.id, head), "Split at the playhead.")} />}
        <T icon="copy" label="Copy" act={() => { const r = copyLayer(real, layer.id); apply(r, "Copied."); if ("doc" in r && r.id) setSel(r.id); }} />
        {layer.kind === "music" ? <T icon="marker" label="Find beats" act={findBeats} /> : null}
        <T icon={layer.hidden ? "eye" : "hide"} label={layer.hidden ? "Show" : "Hide"} act={() => apply(patchLayer(real, layer.id, { hidden: !layer.hidden }), layer.hidden ? "Back on." : "Hidden here and in the saved video.")} />
        <T icon={layer.locked ? "unlock" : "lock"} label={layer.locked ? "Unlock" : "Lock"} act={() => apply(patchLayer(real, layer.id, { locked: !layer.locked }), layer.locked ? "Unlocked." : "Locked.")} />
        <T icon="trash" label="Delete" act={() => { const r = dropLayer(real, layer.id); apply(r, "Layer removed. Undo brings it back."); if ("doc" in r) { setSel(""); setPanel(""); } }} />
      </nav> : <nav className="ws-tools" aria-label="Tools">{TOOLS.filter(t => pro || !t.pro).map(t => <T key={t.id} icon={t.icon} label={t.label} on={panel === t.id} off={!real || !!trial} act={() => tool(t.id)} />)}
        <T icon={pro ? "shrink" : "full"} label={pro ? "Simple" : "All tools"} act={() => { store(MODE, pro ? "simple" : "pro"); setPro(!pro); }} /></nav>}
    </div>

    {real ? <div className="ws-sheets">
      {panel === "export" ? <Sheet title="Export" onClose={() => setPanel("")}>
        {saved ? <>
          <video className="ws-saved" src={saved.url} controls playsInline />
          {saved.doc !== real ? <p className="warn" role="status">This is the older edit. Make it again to include your changes.</p> : null}
          <p className="meta">{saved.width} x {saved.height}, {saved.seconds.toFixed(1)} s, {(saved.blob.size / 1e6).toFixed(1)} MB</p>{saved.notes.map(n => <p className="warn" key={n}>{n}</p>)}
          {saved.doc !== real ? <><button className="btn wide" onClick={() => void save()}>Make it again</button><button className="btn ghost wide" onClick={() => void keepSaved()}>Save the older video</button></>
            : <><button className="btn wide" onClick={() => void keepSaved()}>Save to this device</button><button className="btn ghost wide" onClick={() => void save()}>Make it again</button></>}
        </> : saving ? <><div className="ws-progress" role="progressbar" aria-valuenow={Math.round(saving.p * 100)} aria-valuemin={0} aria-valuemax={100} aria-label="Saving the video"><i style={{ transform: `scaleX(${saving.p})` }} /><b>{Math.round(saving.p * 100)}%</b></div>
          <p className="meta">Keep this screen open, about {Math.ceil(sec(totalLen(real)))} s.</p><button className="btn ghost wide" onClick={() => { saving.stop.stop = true; }}>Stop</button></>
          : <>{canRecord ? <>{gap > ticks(0.05) ? <p className="warn" role="status">The clips stop {sec(gap).toFixed(1)} s before the song does. That part will be black.</p> : null}<button className="btn wide" onClick={() => void save()}>Make the video</button></> : <p className="warn">This browser can’t record video. You can still download the edit list and captions.</p>}
            <p className="meta">Nothing is uploaded or posted.</p></>}
        {!saving ? <button className="btn ghost wide" onClick={exportDraft}>{cues.length ? "Download the edit list and captions" : "Download the edit list"}</button> : null}
      </Sheet> : null}
      {panel === "ctl" ? <ControlSheet key={tab} start={tab} doc={real} sel={clip} peaks={peaks?.peaks || null} e={edit} onClose={() => setPanel("")} at={clip && at?.clip.id === clip.id ? nowSrc : undefined} burned={burned} colorOk={colorOk} pro={pro} eye={eye} /> : null}
      {panel === "captions" ? <ControlSheet key="cap" start="Captions" doc={real} sel={clip} peaks={peaks?.peaks || null} e={edit} onClose={() => setPanel("")} burned={burned} colorOk={colorOk} /> : null}
      {panel === "rev" ? <RevisionPanel doc={real} peaks={peaks?.peaks || null} onTrial={setTrial} onSeek={seek} onClose={() => setPanel("")} onAccept={(d, label) => { setTrial(null); apply({ doc: d }, `${label}: accepted. Undo takes it back.`); }} /> : null}
      {panel === "music" ? <MusicSheet doc={real} e={edit} latest={() => now.current?.present} findBeats={findBeats} sel={sel} fresh={p.fresh} onClose={() => setPanel("")} /> : null}
      {panel === "text" ? <TextSheet add={add} onClose={() => setPanel("")} /> : null}
      {panel === "effects" ? <EffectSheet add={add} addFx={addFx} frame={canvas.current} colorOk={colorOk} onClose={() => setPanel("")} /> : null}
      {panel === "graphics" ? <GraphicSheet add={add} onClose={() => setPanel("")} /> : null}
      {panel === "audio" ? <AudioSheet add={add} addSound={addSound} now={() => player.current?.t || 0} onMix={() => pickClip("Audio")} mute={on => { if (on) player.current?.pause(); }} onClose={() => setPanel("")} /> : null}
      {(panel === "layer" || panel === "motion") && layer ? <LayerSheet key={panel + layer.id} start={panel === "motion" ? "motion" : undefined} doc={real} l={layer} head={head} e={edit} onClose={() => setPanel("")} /> : null}
      {panel === "cue" ? <CueSheet doc={real} id={cue} e={edit} burned={burned} onClose={() => setPanel("")} /> : null}
      {panel === "canvas" ? <CanvasSheet doc={real} e={edit} onFrame={() => pickClip("Frame")} guides={guides} setGuides={setGuides} quality={quality} setQuality={setQuality} onClose={() => setPanel("")} /> : null}
      {panel === "auto" ? <AutoSheet doc={real} known={{ edits: p.edits, animations: p.animations, burned, ratio }} head={() => player.current?.t || 0} onTrial={setTrial} onSeek={seek} onClose={() => setPanel("")} onAccept={(d, n) => { setTrial(null); apply({ doc: d }, `${n} effect${n === 1 ? "" : "s"} added as layers. Undo takes ${n === 1 ? "it" : "them all"} back.`); setPanel(""); }} /> : null}
      {panel === "clip" && given ? <ClipSheet clip={given} stretch={span} add={(...a) => { if (add(...a) !== false) drop(); }} onClose={() => setPanel("")} /> : null}
      {panel === "ai" ? <Sheet title="AI Tools" onClose={() => setPanel("")}>{director(real)}</Sheet> : null}
      {!panel && wide && !full ? <aside className="ws-dir" aria-label="Director"><h2>Director</h2>{director(real)}</aside> : null}
    </div> : null}
    {keysOpen ? <aside className="ws-keylist" aria-label="Keyboard shortcuts"><header><h2>Keyboard shortcuts</h2><button className="ed-icon" aria-label="Close shortcuts" onClick={() => setKeysOpen(false)}><Icon n="close" size={18} /></button></header>
      <dl>{KEYS.map(([k, what]) => <div key={k}><dt>{k}</dt><dd>{what}</dd></div>)}</dl></aside> : null}
    {clips.input}{clips.busy ? <p className="ws-toast" role="status">{clips.busy}</p> : null}
    {say ? <p className="ws-toast" role="status">{say}</p> : null}
  </section>;
}
const EMPTY: never[] = [];
const KEYS = [["Space", "Play or pause"], ["← →", "One frame back or forward"], ["Shift + ← →", "One second back or forward"], ["Home, End", "Start or end of the edit"], ["S", "Split at the playhead"], ["Delete", "Remove the picked clip or layer"],
  ["M", "Add or remove a marker"], ["+ −", "Zoom the timeline"], ["Ctrl or ⌘ + Z", "Undo"], ["Shift + Ctrl or ⌘ + Z", "Redo"], ["Esc", "Close a panel, or let go of the clip"], ["?", "Show this list"]];

function srtTime(s: number) {
  const ms = Math.round(s * 1000), h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, ss = Math.floor(ms / 1000) % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")},${String(ms % 1000).padStart(3, "0")}`;
}
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "edit";
function download(name: string, text: string | Blob, type: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(typeof text === "string" ? new Blob([text], { type }) : text); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
