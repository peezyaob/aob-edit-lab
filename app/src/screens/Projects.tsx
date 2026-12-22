import { AddVideo } from "./AddVideo";
import { useEffect, useRef, useState } from "react";
import { loadVideos, type Video } from "../lib/labDocs";
import { stageOf } from "../lib/stage";
import { COLUMNS, columnOf, stuckDays } from "../lib/board";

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
  if (s.label === "Needs attention") return "Open it and try the AI Director again";
  if (s.group === "footage") return "Upload the clips";
  if (s.group === "working") return "Nothing to do: it's being edited";
  return "";
}

// Thumbnails: only for videos with a finished file link, drawn one at a time when the row is on screen
// (one decoder at a time; the video element is dropped right after).
let queue: Promise<void> = Promise.resolve();
const isClipUrl = (u?: string) => !!u && /^https:\/\/.+\.(mp4|mov)(\?|$)/i.test(u);
export function Thumb({ v, cover = false }: { v: Video; cover?: boolean }) {
  const box = useRef<HTMLCanvasElement>(null);
  const [loaded, setLoaded] = useState("");
  const url = isClipUrl(v.link) ? v.link! : "";
  useEffect(() => {
    const c = box.current; if (!url || !c) return;
    let live = true;
    let cancel: (() => void) | undefined;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return; io.disconnect();
      queue = queue.then(() => new Promise<void>(done => {
        if (!live) return done();
        const el = document.createElement("video");
        const end = () => {
          el.onloadeddata = null; el.onerror = null;
          clearTimeout(t); cancel = undefined;
          el.removeAttribute("src"); el.load(); done();
        };
        cancel = end;
        const t = setTimeout(end, 8000);
        el.muted = true; el.preload = "metadata"; el.playsInline = true; 
        el.onloadeddata = () => {
          try {
            const ctx = c.getContext("2d");
            if (!live || !ctx || !el.videoWidth || !el.videoHeight) return;
            const scale = Math.max(c.width / el.videoWidth, c.height / el.videoHeight);
            const w = el.videoWidth * scale, h = el.videoHeight * scale;
            ctx.drawImage(el, (c.width - w) / 2, (c.height - h) / 2, w, h);
            setLoaded(url);
          } finally { end(); }
        };
        el.onerror = end;
        el.src = url + "#t=0.5";
      }));
    }, { rootMargin: "200px" });
    io.observe(c);
    return () => { live = false; io.disconnect(); cancel?.(); };
  }, [url]);
  const letter = (v.title || "?").trim()[0]?.toUpperCase() || "?";
  const ok = !!url && loaded === url;
  return <span className={cover ? "cover-frame" : "thumb"} aria-hidden="true">
    {url ? <canvas ref={box} width={cover ? 960 : 96} height={cover ? 540 : 134} style={{opacity: ok ? 1 : 0}} /> : null}
    {!ok && !cover ? letter : null}
  </span>;
}

export type LibraryFilter = { query: string; status: string };

const GROUPS: { id: Group; title: string; empty?: string }[] = [
  { id: "needs", title: "Needs you", empty: "Nothing waiting on you." },
  { id: "working", title: "Being edited" },
  { id: "footage", title: "Waiting for footage" },
  { id: "done", title: "Done" },
];

export function Projects({ onOpen, onUpload, onResults, filter, onFilter }: {
  onOpen: (v: Video) => void; onUpload: () => void; onResults: () => void; filter: LibraryFilter; onFilter: (filter: LibraryFilter) => void;
}) {
  const [videos, setVideos] = useState<Video[] | null>(null);
  const [err, setErr] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [showDone, setShowDone] = useState(false);
  const [view, setView] = useState<"list" | "board">(() => { try { return localStorage.getItem("studio.videosView") === "board" ? "board" : "list"; } catch { return "list"; } });
  const pickView = (v: "list" | "board") => { setView(v); try { localStorage.setItem("studio.videosView", v); } catch { /* private mode */ } };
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
      <div className="library-heading"><h2>Videos</h2><button className="link" onClick={onResults}>Post results ›</button></div>
      {upload}
      {last && !query && !active ? <button className="resume" onClick={() => onOpen(last)}>
        <Thumb v={last} />
        <span><span className="meta">Continue editing</span><br /><b>{last.title || "Untitled video"}</b></span><span aria-hidden="true" className="chev">›</span>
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
        <button aria-pressed={view === "list"} onClick={() => pickView("list")}>List</button>
        <button aria-pressed={view === "board"} onClick={() => pickView("board")}>Board</button>
      </div>
      {view === "board" ? <Board videos={active ? active.rows : matched} onOpen={onOpen} /> : null}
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
              <ul className="list">
                {rows.map(v => {
                  const s = statusOf(v);
                  const next = nextOf(v);
                  return <li key={v.id}><button className="row" onClick={() => onOpen(v)}>
                    <Thumb v={v} />
                    <span className="row-text"><span className="title">{v.title || "Untitled video"}</span>
                      <span className={`state ${s.tone} stamp st-${stageOf(s)}`}>{s.label}</span>{next ? <span className="next">{next}</span> : null}</span>
                    <span aria-hidden="true" className="chev">›</span>
                  </button></li>;
                })}
              </ul>}
          </div>
        );
      })}
      <AddVideo onAdded={onOpen} />
    </section>
  );
}

/** Pipeline board (12 features #2): the same videos in stage columns. Gold edge = your turn; red line = no change for 3+ days. */
function Board({ videos, onOpen }: { videos: Video[]; onOpen: (v: Video) => void }) {
  const cards = videos.map(v => { const s = statusOf(v), look = stageOf(s); return { v, s, look, col: columnOf(look), stuck: stuckDays(look, v.updatedAt) }; });
  return <div className="board" role="list" aria-label="Videos by stage">
    {COLUMNS.map(c => {
      const here = cards.filter(x => x.col === c.id);
      return <section key={c.id} className={"board-col col-" + c.id} role="listitem" aria-label={`${c.title}, ${here.length}`}>
        <h3>{c.title} <span className="count">{here.length}</span></h3>
        {!here.length ? <p className="meta">Nothing here.</p> : <ul className="list">{here.map(({ v, s, look, stuck }) =>
          <li key={v.id}><button className={"board-card" + (v.turn === "you" || look === "review" ? " yours" : "")} onClick={() => onOpen(v)}>
            <b>{v.title || "Untitled video"}</b>
            <span className={`state ${s.tone} stamp st-${look}`}>{s.label}</span>
            {stuck ? <span className="stuck">Stuck · {stuck} days</span> : null}
          </button></li>)}</ul>}
      </section>;
    })}
  </div>;
}
