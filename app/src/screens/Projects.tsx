import { AddVideo } from "./AddVideo";
import { Icon } from "./icons";
import { useEffect, useRef, useState } from "react";
import { loadVideos, type Video } from "../lib/labDocs";
import { stillOf } from "../lib/stills";
import { stageOf } from "../lib/stage";
import { stuckDays } from "../lib/board";
import { PHASES, pipeline } from "../lib/phases";
import { loadCollection, type Doc } from "../lib/studioDocs";

type Tone = "ok" | "busy" | "warn" | "idle";
type Group = "needs" | "working" | "footage" | "done";

/** One plain status per video, from real fields only (no invented progress). */
export function statusOf(v: Video): { label: string; tone: Tone; group: Group } {
  const personal = v.source === "personal";
  if (v.stage === "posted") return { label: "Posted", tone: "idle", group: "done" };
  if (v.stage === "variants" && v.pickedVariant) return { label: "Picked · posts at the next slot", tone: "ok", group: "done" };
  if (v.directorStatus === "needs_retry") return { label: "Needs attention", tone: "warn", group: "needs" };
  if (!personal && v.stage === "variants") return { label: "Ready to post", tone: "ok", group: "needs" };
  if (v.directorStatus === "analyzing") return { label: "AI Director planning", tone: "busy", group: "working" };
  if (!v.upload?.done) return { label: "Waiting for footage", tone: "idle", group: "footage" };
  if (v.directorStatus === "ready") return { label: "Review the cuts", tone: "ok", group: "needs" };
  return { label: v.stage ? v.stage[0].toUpperCase() + v.stage.slice(1) : "Uploaded", tone: "busy", group: "working" };
}

/** The one thing to do next, in plain words (from the same real fields as the status). */
export function nextOf(v: Video): string {
  const s = statusOf(v);
  if (s.label === "Review the cuts") { const n = v.directorPlan?.versions?.length || 0; return n > 1 ? `Watch the ${n} versions and pick one` : "Watch the cut and pick it"; }
  if (s.label === "Ready to post") return "Pick the version to post";
  if (s.label === "Needs attention") return "Try the AI Director again";
  if (s.group === "footage") return "Upload the clips";
  if (s.group === "working") return "Nothing to do: it's being edited";
  return "";
}

/** A still from the real video (finished file, or the original upload), drawn once and kept on this phone. */
export function Thumb({ v, cover = false }: { v: Video; cover?: boolean }) {
  const box = useRef<HTMLSpanElement>(null);
  const [img, setImg] = useState("");
  useEffect(() => {
    const el = box.current; if (!el) return;
    let live = true, url = "";
    const stop = new AbortController();
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return; io.disconnect();
      void stillOf(v, stop.signal).then(b => { if (b && live) { url = URL.createObjectURL(b); setImg(url); } });
    }, { rootMargin: "200px" });
    io.observe(el);
    return () => { live = false; stop.abort(); io.disconnect(); if (url) URL.revokeObjectURL(url); };
  }, [v.id, v.link, v.upload?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return <span ref={box} className={cover ? "cover-frame" : "thumb"} data-empty={img ? undefined : ""} aria-hidden="true">
    {img ? <img src={img} alt="" /> : <span className="mono-mark">{(v.title || "?").trim()[0]?.toUpperCase() || "?"}</span>}
  </span>;
}

type View = "gallery" | "list" | "board";
export type LibraryFilter = { query: string; status: string };

const GROUPS: { id: Group; title: string; empty?: string }[] = [
  { id: "needs", title: "Needs you", empty: "Nothing waiting on you." },
  { id: "working", title: "Being edited" },
  { id: "footage", title: "Waiting for footage" },
  { id: "done", title: "Done" },
];

export function Projects({ onScript, onOpen, onUpload, onResults, filter, onFilter }: {
  onScript: (id?: string) => void; onOpen: (v: Video) => void; onUpload: () => void; onResults: () => void; filter: LibraryFilter; onFilter: (filter: LibraryFilter) => void;
}) {
  const [videos, setVideos] = useState<Video[] | null>(null);
  const [err, setErr] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [showDone, setShowDone] = useState(false);
  const [view, setView] = useState<View>(() => { try { const x = localStorage.getItem("studio.videosView"); return x === "board" || x === "list" ? x : "gallery"; } catch { return "gallery"; } });
  const pickView = (v: View) => { setView(v); try { localStorage.setItem("studio.videosView", v); } catch { /* private mode */ } };
  useEffect(() => {
    let active = true;
    const request = new AbortController();
    setErr("");
    loadVideos(request.signal).then(rows => { if (active) setVideos(rows); }, e => { if (active) setErr(String(e?.message || e)); });
    return () => { active = false; request.abort(); };
  }, [attempt]);

  const upload = <button className="btn primary wide" onClick={onUpload}>Upload a video</button>;
  if (err) return <section>{upload}<p className="warn">Could not load your videos: {err}</p><button className="btn ghost" onClick={() => setAttempt(n => n + 1)}>Retry</button></section>;
  if (!videos) return <section>{upload}<p className="meta">Loading your videos…</p></section>;

  const query = filter.query.trim().toLowerCase();
  const matched = videos.filter(v => !query || [v.title || "Untitled video", v.id, v.upload?.name].some(t => t?.toLowerCase().includes(query)));
  const groups = GROUPS.map(g => ({ ...g, rows: matched.filter(v => statusOf(v).group === g.id) }));
  const active = groups.find(g => g.id === filter.status);
  let lastId = ""; try { lastId = localStorage.getItem("studio.lastOpen") || ""; } catch { /* private mode */ }
  const last = videos.find(v => v.id === lastId);

  return (
    <section className="video-library">
      <div className="library-heading"><h2>Videos</h2><button className="link" onClick={onResults}>Post results</button></div>
      {last && !query && !active ? <button className="resume" onClick={() => onOpen(last)}>
        <Thumb v={last} />
        <span><span className="meta">Continue editing</span><br /><b>{last.title || "Untitled video"}</b></span><Icon n="right" size={20} />
      </button> : null}
      <label className="sr-only" htmlFor="find">Find a video</label>
      <input id="find" className="find" type="search" value={filter.query} placeholder="Find a video"
        onChange={e => onFilter({ ...filter, query: e.target.value })} />
      <div className="library-filters" role="group" aria-label="Video status">
        {[{id:"", title:"All", rows:matched}, ...groups].map(g =>
          <button key={g.id} aria-pressed={filter.status === g.id} onClick={() => onFilter({...filter, status:g.id})}>
            {g.title} <b>{g.rows.length}</b>
          </button>)}
      </div>
      <div className="view-switch" role="group" aria-label="Show videos as">
        <button aria-pressed={view === "gallery"} onClick={() => pickView("gallery")}>Gallery</button>
        <button aria-pressed={view === "list"} onClick={() => pickView("list")}>List</button>
        <button aria-pressed={view === "board"} onClick={() => pickView("board")}>Pipeline</button>
      </div>
      {view === "board" ? <Board videos={active ? active.rows : matched} query={active ? null : query} onOpen={onOpen} onScript={onScript} /> : null}
      {view === "board" ? null : !(active?.rows ?? matched).length ? <p role="status">No videos here. {query || active ?
        <button className="link" onClick={() => onFilter({query:"",status:""})}>Clear filters</button> : null}</p> : null}
      {view === "board" ? null : (active ? [active] : groups).map(group => {
        const rows = group.rows;
        if (!rows.length) return null;
        const collapsed = group.id === "done" && !showDone && !query && !active;
        return (
          <div key={group.id} className="group">
            <h2>{group.title} <span className="count">{rows.length}</span></h2>
            {!rows.length ? <p className="meta">{group.empty}</p> : collapsed ?
              <button className="link" onClick={() => setShowDone(true)}>Show {rows.length} finished videos</button> :
              view === "gallery" ? <ul className="gallery">{rows.map(v => { const s = statusOf(v), look = stageOf(s), stuck = stuckDays(look, v.updatedAt); return <li key={v.id}><button className="poster" onClick={() => onOpen(v)}>
                <Thumb v={v} cover />
                <span className={`state ${s.tone} stamp st-${look}`}>{s.label}</span>
                <b>{v.title || "Untitled video"}</b>
                <small>{stuck ? `No change in ${stuck} days` : nextOf(v)}</small>
              </button></li>; })}</ul> :
              <ul className="list">
                {rows.map(v => {
                  const s = statusOf(v);
                  const next = nextOf(v);
                  return <li key={v.id}><button className="row" onClick={() => onOpen(v)}>
                    <Thumb v={v} />
                    <span className="row-text"><span className="title">{v.title || "Untitled video"}</span>
                      <span className={`state ${s.tone} stamp st-${stageOf(s)}`}>{s.label}</span>{next ? <span className="next">{next}</span> : null}</span>
                    <Icon n="right" size={20} />
                  </button></li>;
                })}
              </ul>}
          </div>
        );
      })}
      {upload}
      <AddVideo onAdded={onOpen} />
    </section>
  );
}

/** Pipeline: every idea, script and video in the six project phases. Gold edge = your turn; a stuck note = no change for 3+ days. */
function Board({ videos, query, onOpen, onScript }: { videos: Video[]; query: string | null; onOpen: (v: Video) => void; onScript: (id?: string) => void }) {
  const [plan, setPlan] = useState<{ scripts: Doc[]; ideas: Doc[] }>({ scripts: [], ideas: [] }), [err, setErr] = useState(false);
  useEffect(() => { let live = true; Promise.all([loadCollection("scripts"), loadCollection("ideas"), loadVideos()]).then(([scripts, ideas, all]) => {
    // A script whose video is hidden by a filter still counts as made.
    const made = new Set(all.map(v => String((v as Video & { scriptId?: unknown }).scriptId || ""))); if (live) setPlan({ scripts: scripts.filter(s => !made.has(s.id)), ideas }); }, () => { if (live) setErr(true); }); return () => { live = false; }; }, []);
  // A status filter is about videos, so ideas and scripts step aside (query is null).
  const cards = pipeline(videos, query === null ? [] : plan.scripts, query === null ? [] : plan.ideas).filter(c => "video" in c || !query || c.title.toLowerCase().includes(query));
  return <>{err ? <p className="warn">Ideas and scripts didn't load, so only videos show here.</p> : null}<div className="board" role="list" aria-label="Projects by phase">
    {PHASES.map(p => {
      const here = cards.filter(x => x.phase === p.id);
      return <section key={p.id} className={"board-col col-" + p.id} role="listitem" aria-label={`${p.title}, ${here.length}`}>
        <h3>{p.title} <span className="count">{here.length}</span></h3>
        {!here.length ? <p className="meta">Nothing here.</p> : <ul className="list">{here.map(c => {
          if (!("video" in c)) return <li key={c.key}><button className="board-card" onClick={() => onScript("scriptId" in c ? c.scriptId : undefined)}><b>{c.title}</b><small>{c.note}</small></button></li>;
          const s = statusOf(c.video), look = stageOf(s), stuck = stuckDays(look, c.video.updatedAt);
          return <li key={c.key}><button className={"board-card has-still" + (c.video.turn === "you" || look === "review" ? " yours" : "")} onClick={() => onOpen(c.video)}>
            <Thumb v={c.video} /><span><b>{c.title}</b><span className={`state ${s.tone} stamp st-${look}`}>{s.label}</span>{stuck ? <span className="stuck">No change in {stuck} days</span> : null}</span>
          </button></li>; })}</ul>}
      </section>;
    })}
  </div></>;
}
