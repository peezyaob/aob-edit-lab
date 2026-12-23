import { DirectorRail } from "./DirectorRail";
import { directorMarks } from "../lib/directorMarks";
import type { Timed } from "../lib/recipeView";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as RPointerEvent } from "react";
import {
  TB, createDoc, split, trim, move, remove, history, commit, undo, redo, locate, mapCues, exportList, parseDoc, serialize,
  totalLen, clipLen, clipStart, frameTicks, sec, ticks, type EditDoc, type History, type Ticks,
  CAP_DEFAULT,
} from "../lib/editModel";
import { frameAt, dipLevel, gainAt, pickMime, renderDraft } from "../lib/renderDraft";
import { ControlSheet, RevisionPanel } from "./Controls";

// Batch 2 timeline editor. Everything here is local to this phone: the draft lives in this
// browser's storage, and nothing is uploaded, saved to lab_docs, queued, approved or posted.
// The finished render is never changed: an edit is a new draft on top of it.

type Props = {
  videoId: string; versionIndex: number; versionName: string; renderId: string; url: string;
  edits?: Timed[]; animations?: Timed[];
  captions?: { start: number; end: number; text: string }[];
  onBack: () => void;
};

const KEY = (p: Pick<Props, "videoId" | "versionIndex" | "renderId">) => `studio.edit.v1.${p.videoId}.${p.versionIndex}.${p.renderId}`;


function store(key: string, value?: string) {
  try { if (value === undefined) return localStorage.getItem(key); localStorage.setItem(key, value); } catch { /* private mode */ }
  return null;
}
const clock = (t: Ticks) => { const s = Math.max(0, sec(t)); return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`; };

export function Editor(p: Props) {
  const [canRecord] = useState(() => typeof AudioContext !== "undefined" &&
    typeof HTMLCanvasElement.prototype.captureStream === "function" &&
    typeof MediaRecorder !== "undefined" && typeof MediaRecorder.isTypeSupported === "function" && !!pickMime());
  const [scale, setScale] = useState(64);
  const [h, setH] = useState<History | null>(null);
  const [problem, setProblem] = useState("");
  const [say, setSay] = useState("");
  const [head, setHead] = useState<Ticks>(0);
  const [playing, setPlaying] = useState(false);
  const [sel, setSel] = useState<string>("");
  const [guides, setGuides] = useState(false);
  const [peaks, setPeaks] = useState<number[] | null>(null);
  const vid = useRef<HTMLVideoElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [trial, setTrial] = useState<EditDoc | null>(null); // a one-tap revision being previewed
  const [compare, setCompare] = useState(false);            // hold to see the original
  const [panel, setPanel] = useState<"" | "ctl" | "rev" | "export">("");
  const [rendering, setRendering] = useState<{ p: number; stop: { stop: boolean } } | null>(null);
  // Bottom sheets: return focus to the button that opened them.
  const opener = useRef<HTMLElement | null>(null);
  function openPanel(next: "" | "ctl" | "rev" | "export") {
    if (next) opener.current = document.activeElement as HTMLElement | null;
    setPanel(next);
    if (!next) requestAnimationFrame(() => opener.current?.focus());
  }
  const real = h?.present;
  const doc = trial ?? real;
  const marks = useMemo(() => directorMarks(doc?.clips || [], p.edits, p.animations), [doc, p.edits, p.animations]);

  // Open: an existing local draft for this exact render, or a new one once the video's length is known.
  useEffect(() => {
    const saved = store(KEY(p));
    if (saved) {
      try {
        const r = parseDoc(JSON.parse(saved));
        if (r.doc && r.doc.base.url.split("?")[0] === p.url.split("?")[0]) {
          setH(history({ ...r.doc, base: { ...r.doc.base, url: p.url } }));
          setHead(Number(r.doc.extra.playhead) || 0);
          return;
        }
        if (r.error) setProblem("Your saved draft couldn't be opened: " + r.error + " A new draft starts from the finished version.");
      } catch { setProblem("Your saved draft was damaged. A new draft starts from the finished version."); }
    }
  }, [p.videoId, p.versionIndex, p.renderId]); // eslint-disable-line react-hooks/exhaustive-deps

  function onMeta() {
    const v = vid.current;
    if (!v || h) return;
    if (!isFinite(v.duration) || v.duration <= 0) { setProblem("This video's length can't be read, so it can't be edited here."); return; }
    try {
      setH(history(createDoc({ videoId: p.videoId, versionIndex: p.versionIndex, renderId: p.renderId,
        base: { kind: "render", url: p.url, duration: ticks(v.duration), fps: 30, label: p.versionName }, captions: p.captions })));
    } catch (e) { setProblem(e instanceof Error ? e.message : "This video can't be edited here."); }
  }

  // Keep the draft and the playhead on this phone so Back and reopen land in the same place.
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (!real) return;
    try { localStorage.setItem(KEY(p), serialize({ ...real, extra: { ...real.extra, playhead: head } })); setFull(false); }
    catch { setFull(true); } // storage full or private mode: keep editing, but say the draft isn't saved
  }, [real, head]); // eslint-disable-line react-hooks/exhaustive-deps

  // Waveform from the real audio of the render (read only).
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const buf = await (await fetch(p.url)).arrayBuffer();
        const ctx = new OfflineAudioContext(1, 1, 44100);
        const audio = await ctx.decodeAudioData(buf);
        const ch = audio.getChannelData(0), per = Math.max(1, Math.floor(audio.sampleRate / 20));
        const out: number[] = [];
        for (let i = 0; i < ch.length; i += per) { let m = 0; for (let j = i; j < Math.min(i + per, ch.length); j++) m = Math.max(m, Math.abs(ch[j])); out.push(m); }
        if (live) setPeaks(out);
      } catch { if (live) setPeaks([]); }
    })();
    return () => { live = false; };
  }, [p.url]);

  // Show the sequence frame at the playhead.
  function show(t: Ticks) {
    if (!doc || !vid.current) return;
    const l = locate(doc, Math.min(t, totalLen(doc)));
    if (l) vid.current.currentTime = sec(l.clip.in + l.offset);
  }
  function seek(t: Ticks) { const c = Math.max(0, Math.min(t, doc ? totalLen(doc) : 0)); setHead(c); show(c); }

  // Playback through cuts: when a clip's out point is reached, jump to the next clip's in point.
  useEffect(() => {
    if (!playing || !doc) return;
    let raf = 0;
    const tick = () => {
      const v = vid.current; if (!v) return;
      const src = ticks(v.currentTime);
      const l = locate(doc, head);
      if (l) {
        if (src >= l.clip.out || src < l.clip.in - frameTicks(30)) {
          const nextStart = l.seqStart + clipLen(l.clip);
          if (nextStart >= totalLen(doc)) { v.pause(); setPlaying(false); setHead(totalLen(doc)); return; }
          const n = locate(doc, nextStart)!; v.currentTime = sec(n.clip.in); setHead(nextStart);
        } else setHead(l.seqStart + (src - l.clip.in));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, doc]); // eslint-disable-line react-hooks/exhaustive-deps

  function play() {
    const v = vid.current; if (!v || !doc) return;
    if (playing) { v.pause(); setPlaying(false); return; }
    if (head >= totalLen(doc) - frameTicks(30)) seek(0); else show(head);
    void v.play().then(() => setPlaying(true)).catch(() => setSay("Tap play again to start the video."));
  }
  function step(n: number) { if (playing) play(); seek(head + n * frameTicks(doc?.base.fps || 30)); }

  function apply(r: Parameters<typeof commit>[1], done?: string) {
    if (!h) return;
    const out = commit(h, r);
    if (out.error) { setSay(out.error); return; }
    setH(out.h); setSay(done || "");
  }
  const selected = doc?.clips.find(c => c.id === sel);
  // Sliders: show the change live, then record one undo step when the finger lifts.
  const liveBase = useRef<EditDoc | null>(null);
  const edit = {
    begin: () => { if (h && !liveBase.current) liveBase.current = h.present; },
    live: (r: Parameters<typeof commit>[1]) => { if (!h) return; if ("error" in r) { setSay(r.error); return; } setH({ ...h, present: r.doc }); },
    end: () => {
      const b = liveBase.current; liveBase.current = null;
      if (b && h && h.present !== b) setH({ past: [...h.past, b].slice(-100), present: h.present, future: [] });
    },
    apply: (r: Parameters<typeof commit>[1], done?: string) => apply(r, done),
  };
  // What the viewer shows at the playhead: the same frame math the export uses.
  const at = doc ? locate(doc, Math.min(head, totalLen(doc))) : null;
  const look: CSSProperties = {};
  let dim = 1, vol = 1;
  if (at && !compare) {
    const f = frameAt(at.clip, at.clip.in + at.offset);
    dim = dipLevel(doc!, at.index, at.offset); vol = Math.min(1, gainAt(at.clip, at.offset));
    look.objectFit = f.fill ? "cover" : "contain";
    look.objectPosition = `${f.fx * 100}% ${f.fy * 100}%`;
    look.transform = `translate(${f.x * 100}%, ${f.y * 100}%) scale(${f.s})`;
    look.opacity = f.o;
    look.filter = f.filter === "none" ? undefined : f.filter;
  }
  useEffect(() => { if (vid.current) vid.current.volume = compare ? 1 : vol; }, [vol, compare]);
  const capNow = !compare && doc && doc.capStyle ? mapCues(doc).find(q => head >= q.start && head < q.end) : undefined;

  async function renderVideo() {
    if (!real || rendering) return;
    const stop = { stop: false };
    setRendering({ p: 0, stop }); setSay("");
    try {
      const out = await renderDraft(real, x => setRendering(r => r ? { ...r, p: x } : r), stop);
      if (!out.blob.size) throw new Error("The recording was empty. Try again with the screen open.");
      download(`${slug(p.versionName)}-edit.${out.mime.includes("mp4") ? "mp4" : "webm"}`, out.blob, out.blob.type);
      setSay(`Video download requested (${(out.blob.size / 1e6).toFixed(1)} MB). Check Downloads and review the timing before posting.`);
    } catch (e) { setSay(e instanceof Error ? e.message : "The export didn't finish."); }
    setRendering(null);
  }

  // Drag a clip edge to trim it (pointer events work for touch and mouse).
  const drag = useRef<{ id: string; edge: "in" | "out"; x: number; at: Ticks; base: EditDoc } | null>(null);
  function edgeDown(e: RPointerEvent, id: string, edge: "in" | "out") {
    if (!doc) return;
    e.stopPropagation(); (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const c = doc.clips.find(x => x.id === id)!;
    drag.current = { id, edge, x: e.clientX, at: edge === "in" ? c.in : c.out, base: doc };
    setSel(id);
  }
  function edgeMove(e: RPointerEvent) {
    const d = drag.current; if (!d || !h) return;
    const r = trim(d.base, d.id, d.edge, d.at + ((e.clientX - d.x) / scale) * TB);
    if (!("error" in r)) setH({ ...h, present: r.doc });
  }
  function edgeUp() {
    const d = drag.current; drag.current = null;
    if (!d || !h || h.present === d.base) return;
    setH({ past: [...h.past, d.base].slice(-100), present: h.present, future: [] });
  }

  function exportDraft() {
    if (!doc) return;
    const list = exportList(doc);
    const srt = list.captions.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`).join("\n");
    download(`${slug(p.versionName)}-edit.json`, JSON.stringify(list, null, 1), "application/json");
    if (srt) download(`${slug(p.versionName)}-captions.srt`, srt, "text/plain");
    setSay(srt ? "Edit list and caption downloads requested. Check Downloads for both files." : "Edit list download requested. Check Downloads for the JSON file.");
  }

  const total = doc ? totalLen(doc) : 0;
  const cues = useMemo(() => (doc ? mapCues(doc) : []), [doc]);
  // Keep the playhead centred: the strip scrolls under a fixed line.
  useEffect(() => { if (strip.current) strip.current.scrollLeft = sec(head) * scale; }, [head, scale]);
  function stripTap(e: React.MouseEvent<HTMLDivElement>) {
    const el = strip.current; if (!el) return;
    const x = e.clientX - el.getBoundingClientRect().left + el.scrollLeft - el.clientWidth / 2;
    seek(ticks(x / scale));
  }

  return (
    <section className={panel === "ctl" || panel === "rev" ? "editor sheet-open" : "editor"} aria-label="Timeline editor">
      <div className="ed-bar">
        <button className="link" onClick={() => { vid.current?.pause(); p.onBack(); }}>‹ Back</button>
        <strong className="ed-title">{p.versionName}</strong>
        <button className="ed-icon" aria-label="Undo" disabled={!h?.past.length || !!trial} onClick={() => h && setH(undo(h))}>↶</button>
        <button className="ed-icon" aria-label="Redo" disabled={!h?.future.length || !!trial} onClick={() => h && setH(redo(h))}>↷</button>
        <button className="btn ed-export" disabled={!real || !!trial} onClick={() => openPanel(panel === "export" ? "" : "export")}>Export</button>
      </div>
      <p className="meta ed-note">Local draft · Original render preserved</p>
      {problem ? <p className="warn" role="alert">{problem}</p> : null}
      {full ? <p className="warn" role="alert">This phone's storage is full, so this draft isn't being saved. Export it before you leave this screen.</p> : null}

      {panel === "export" && real ? <div className="sheet" role="dialog" aria-label="Export">
        {canRecord ? <button className="btn wide" disabled={!!rendering} onClick={() => void renderVideo()}>{rendering ? `Rendering ${Math.round(rendering.p * 100)}%…` : "Save the edited video to this phone"}</button> : <p className="warn">This browser can’t record video. You can still download the edit list and any captions here.</p>}
        {rendering ? <button className="btn ghost wide" onClick={() => { rendering.stop.stop = true; }}>Stop</button> : null}
        <button className="btn ghost wide" onClick={exportDraft}>{cues.length ? "Save the edit list and captions" : "Save the edit list"}</button>
        {canRecord ? <p className="meta">The video plays through once while it records (about {Math.ceil(sec(totalLen(real)))} s). Keep this screen open. Nothing is uploaded, queued or posted.</p> : null}
        {say ? <p className="say" role="status">{say}</p> : null}
      </div> : null}
      <div className="ed-viewer">
        <video ref={vid} src={p.url} playsInline preload="auto" muted={false} onLoadedMetadata={onMeta}
          onPause={() => setPlaying(false)} style={look}
          onError={() => setProblem(navigator.onLine ? "This version's file is missing or can't be played on this phone. Go back and check the render." : "You're offline, so the video can't load. Your draft is safe on this phone.")} />
        {dim < 1 ? <div className="ed-dip" style={{ opacity: 1 - dim }} aria-hidden /> : null}
        {capNow && doc?.capStyle ? <div className={doc.capStyle.bg ? "ed-cap bg" : "ed-cap"} style={{ top: `${doc.capStyle.anchor * 100}%`,
          fontSize: `${doc.capStyle.size * 5.8}cqw`, borderLeftColor: doc.capStyle.emphasis }}>{capNow.text}</div> : null}
        {compare ? <span className="ed-badge">Original</span> : trial ? <span className="ed-badge">Preview</span> : null}
        {guides ? <div className="ed-guides" aria-hidden /> : null}
      </div>
      <div className="ed-transport">
        <button className="ed-icon" aria-label="Back one frame" onClick={() => step(-1)}>‹|</button>
        <button className="ed-icon ed-play" aria-label={playing ? "Pause" : "Play"} onClick={play} disabled={!doc}><svg width="18" height="18" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path d={playing ? "M4 3h4v14H4zM12 3h4v14h-4z" : "M4 2L18 10 4 18Z"}/></svg></button>
        <button className="ed-icon" aria-label="Forward one frame" onClick={() => step(1)}>|›</button>
        <span className="ed-time" aria-live="off">{clock(head)} / {clock(total)}</span>
        <button className={guides ? "chip on" : "chip"} aria-pressed={guides} onClick={() => setGuides(g => !g)} aria-label="Safe area" title="Safe area"><svg width="20" height="20" viewBox="0 0 20 20" stroke="currentColor" fill="none" aria-hidden="true"><rect x="3" y="1" width="14" height="18" rx="3"/><rect x="6" y="4" width="8" height="11" strokeDasharray="2 1"/></svg></button>
        <button className={compare ? "chip on" : "chip"} aria-pressed={compare} onPointerDown={() => setCompare(true)} onPointerUp={() => setCompare(false)}
          onPointerCancel={() => setCompare(false)} onPointerLeave={() => setCompare(false)} onKeyDown={e => { if (e.key === " " || e.key === "Enter") setCompare(c => !c); }} aria-label="Hold to compare with original" title="Hold to compare with original"><svg width="20" height="20" viewBox="0 0 20 20" stroke="currentColor" fill="none" aria-hidden="true"><path d="M10 0v20M7 4H2v12h5M13 4h5v12h-5"/><path fill="currentColor" d="M12 6h4v8h-4z"/></svg></button>
      </div>

      {doc ? <>
        <DirectorRail marks={marks} cues={cues} head={head} jump={at => {
          vid.current?.pause();
          const point = locate(doc, at);
          if (point) setSel(point.clip.id);
          seek(at);
        }} />
        <div className="timeline-scale">
          <button className="ed-icon" aria-label="Zoom out timeline" disabled={scale <= 32} onClick={() => setScale(scale / 2)}>−</button>
          <input type="range" aria-label="Seek in edit" min={0} max={total} step={1} value={Math.min(head,total)}
            aria-valuetext={clock(head)} onPointerDown={() => vid.current?.pause()} onChange={e => seek(e.currentTarget.valueAsNumber)} />
          <button className="ed-icon" aria-label="Zoom in timeline" disabled={scale >= 256} onClick={() => setScale(scale * 2)}>+</button>
        </div>
        <div className="ed-wrap"><div className="ed-strip" ref={strip} onClick={stripTap}>
          <div className="ed-track" style={{ width: sec(total) * scale, paddingInline: "50%" }}>
            <div className="ed-ruler">{Array.from({ length: Math.ceil(sec(total)) + 1 }, (_, s) =>
              <span key={s} style={{ left: s * scale }}>{s % 5 === 0 ? `${s}s` : "·"}</span>)}</div>
            {!!marks.length && <div className="ed-lane dr-pins" aria-hidden="true">{marks.map((m,i) =>
              <i key={i} data-lane={m.lane} style={{left:sec(m.at)*scale}} />)}</div>}
            <div className="ed-lane ed-clips">
              {doc.clips.map(c => {
                const start = clipStart(doc, c.id)!;
                return <div key={c.id} className={c.id === sel ? "ed-clip on" : "ed-clip"} role="button" tabIndex={0}
                  aria-label={`Clip from ${clock(c.in)} to ${clock(c.out)} of the render`} aria-pressed={c.id === sel}
                  style={{ left: sec(start) * scale, width: sec(clipLen(c)) * scale }}
                  onClick={e => { e.stopPropagation(); setSel(c.id); }} onKeyDown={e => { if (e.key === "Enter") setSel(c.id); }}>
                  <span className="ed-edge in" aria-hidden onPointerDown={e => edgeDown(e, c.id, "in")} onPointerMove={edgeMove} onPointerUp={edgeUp} onPointerCancel={edgeUp} />
                  <small>{clock(c.in)}–{clock(c.out)}</small>
                  <span className="ed-edge out" aria-hidden onPointerDown={e => edgeDown(e, c.id, "out")} onPointerMove={edgeMove} onPointerUp={edgeUp} onPointerCancel={edgeUp} />
                </div>;
              })}
            </div>
            {peaks && peaks.length ? <Wave scale={scale} doc={doc} peaks={peaks} /> : null}
            {cues.length ? <div className="ed-lane ed-caps" aria-label="Captions">{cues.map((q, i) =>
              <span key={q.id + i} style={{ left: sec(q.start) * scale, width: sec(q.end - q.start) * scale }} title={q.text}>{q.text}</span>)}</div> : null}
          </div>
        </div><div className="ed-head" aria-hidden /></div>
        {peaks && !peaks.length ? <p className="meta">The sound wave couldn't be read for this file.</p> : null}
        {cues.length ? <p className="meta">Captions are already in the picture. This lane shows where the plan placed them.</p> : null}

        {panel === "ctl" ? <ControlSheet doc={real!} sel={real!.clips.find(c => c.id === sel)} peaks={peaks} e={edit} onClose={() => openPanel("")} /> : null}
        {panel === "rev" ? <RevisionPanel doc={real!} peaks={peaks} onTrial={setTrial} onSeek={seek} onClose={() => openPanel("")}
          onAccept={(d, label) => { setTrial(null); apply({ doc: d }, `${label}: accepted. Undo takes it back.`); }} /> : null}
        <div className="ed-tools two">
          <button className="btn" disabled={!!trial} onClick={() => openPanel(panel === "ctl" ? "" : "ctl")}>Edit look and sound</button>
          <button className="btn ghost" onClick={() => { setTrial(null); openPanel(panel === "rev" ? "" : "rev"); }}>One-tap revisions</button>
        </div>
        <div className="ed-tools">
          <button className="btn ghost" disabled={!!trial} onClick={() => apply(split(doc, head), "Split at the playhead.")}>Split</button>
          <button className="btn ghost" disabled={!selected || !!trial} onClick={() => selected && apply(move(doc, selected.id, doc.clips.indexOf(selected) - 1))}>‹ Earlier</button>
          <button className="btn ghost" disabled={!selected || !!trial} onClick={() => selected && apply(move(doc, selected.id, doc.clips.indexOf(selected) + 1))}>Later ›</button>
          <button className="btn ghost" disabled={!selected || !!trial} onClick={() => { if (selected) { apply(remove(doc, selected.id), "Clip removed. Undo brings it back."); setSel(""); } }}>Delete</button>
        </div>
        <p className="meta">Tap to select a clip. Drag its ends to trim.</p>
      </> : !problem ? <p className="meta">Loading the video…</p> : null}
      {say && panel !== "export" ? <p className="say" role="status">{say}</p> : null}
    </section>
  );
}

function Wave({ doc, peaks, scale }: { scale: number; doc: EditDoc; peaks: number[] }) {
  // 20 peaks per second of the render, drawn in sequence order so cuts and moves show.
  const bars: { x: number; h: number }[] = [];
  let seq = 0;
  for (const c of doc.clips) {
    for (let t = c.in; t < c.out; t += TB / 20) bars.push({ x: sec(seq + (t - c.in)) * scale, h: peaks[Math.floor(sec(t) * 20)] || 0 });
    seq += clipLen(c);
  }
  return <svg className="ed-lane ed-wave" width={sec(totalLen(doc)) * scale} height="32" aria-label="Sound wave">
    {bars.map((b, i) => <rect key={i} x={b.x} y={16 - b.h * 15} width="2" height={Math.max(1, b.h * 30)} />)}
  </svg>;
}

function srtTime(s: number) {
  const ms = Math.round(s * 1000), h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, ss = Math.floor(ms / 1000) % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")},${String(ms % 1000).padStart(3, "0")}`;
}
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "edit";
function download(name: string, text: string | Blob, type: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(typeof text === "string" ? new Blob([text], { type }) : text);
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
