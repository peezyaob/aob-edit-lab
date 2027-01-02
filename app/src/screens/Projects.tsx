import { AddVideo } from "./AddVideo";
import { Icon } from "./icons";
import { useEffect, useRef, useState } from "react";
import { loadVideos, saveVideo, type Video } from "../lib/labDocs";
import { decisionsOf } from "../lib/decide";
import { isArchived, isCompleted, stillOn, typeName, typeOf, TYPES } from "../lib/library.ts";
import { coverOf, stillFrom, stillOf, type From } from "../lib/stills";
import { stageOf } from "../lib/stage";
import { stuckDays } from "../lib/board";
import { PHASES, finishedEdit, pipeline } from "../lib/phases";
import { loadCollection, loadDoc, type Doc } from "../lib/studioDocs";
import "./library.css";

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
  // Edited by the Editor from the Drop Box: no upload record and no AI Director, but there is a finished video.
  if (!v.directorStatus && finishedEdit(v)) return v.turn === "you" ? { label: "Review the edit", tone: "ok", group: "needs" } : { label: "Edit finished", tone: "ok", group: "done" };
  if (!v.upload?.done) return { label: "Waiting for footage", tone: "idle", group: "footage" };
  if (v.directorStatus === "ready" && v.directorPlan?.chosenAt) return personal ? { label: "Version chosen", tone: "ok", group: "done" } : { label: "Version chosen, not posted yet", tone: "ok", group: "needs" };
  if (v.directorStatus === "ready") return { label: "Review the video", tone: "ok", group: "needs" };
  return { label: v.stage ? v.stage[0].toUpperCase() + v.stage.slice(1) : "Uploaded", tone: "busy", group: "working" };
}

/** The one thing to do next, in plain words (from the same real fields as the status). */
export function nextOf(v: Video): string {
  const s = statusOf(v);
  if (s.label === "Review the video") return "Watch your finished video";
  if (s.label === "Review the edit" || s.label === "Edit finished") return "Watch the finished edit";
  if (s.label === "Ready to post") return "Pick the version to post";
  if (s.label === "Needs attention") return "Try the AI Director again";
  if (s.group === "footage") return "Upload the clips";
  if (s.label.startsWith("Version chosen")) return v.source === "personal" ? "Save it, edit it or change something" : "Post it, edit it or change something";
  if (s.group === "working") return "Nothing to do: it's being edited";
  return "";
}

/** A still from the real video (finished file, or the original upload), drawn once and kept on this device. `from` is a finished cut that isn't on a card. */
export function Thumb({ v, from, cover = false }: { v?: Video; from?: From; cover?: boolean }) {
  const box = useRef<HTMLSpanElement>(null);
  const ready = v && !from ? coverOf(v) : "", [drawn, setImg] = useState(""), [bad, setBad] = useState(""), img = ready && bad !== ready ? ready : drawn;
  useEffect(() => {
    const el = box.current; if (!el || (ready && bad !== ready)) return;
    let live = true, url = "";
    const stop = new AbortController();
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return; io.disconnect();
      void (from ? stillFrom(from, stop.signal) : v ? stillOf(v, stop.signal) : Promise.resolve(null)).then(b => { if (b && live) { url = URL.createObjectURL(b); setImg(url); } });
    }, { rootMargin: "200px" });
    io.observe(el);
    return () => { live = false; stop.abort(); io.disconnect(); if (url) URL.revokeObjectURL(url); };
  }, [v?.id, v?.link, v?.upload?.id, from?.key, ready, bad]); // eslint-disable-line react-hooks/exhaustive-deps
  return <span ref={box} className={cover ? "cover-frame" : "thumb"} data-empty={img ? undefined : ""} aria-hidden="true">
    {img ? <img src={img} alt="" loading="lazy" onError={() => { if (img === ready) setBad(ready); }} /> : <span className="mono-mark">{(v?.title || "?").trim()[0]?.toUpperCase() || "?"}</span>}
  </span>;
}

type View = "gallery" | "list" | "board";
export type LibraryFilter = { query: string; status: string; type?: string };

const GROUPS: { id: Group; title: string }[] = [
  { id: "needs", title: "Needs you" },
  { id: "working", title: "Being edited" },
  { id: "footage", title: "Waiting for footage" },
  { id: "done", title: "Completed" },
];

export function Projects({ onScript, onOpen, onUpload, onResults, filter, onFilter }: {
  onScript: (id?: string) => void; onOpen: (v: Video) => void; onUpload: () => void; onResults: () => void; filter: LibraryFilter; onFilter: (filter: LibraryFilter) => void;
}) {
  const [videos, setVideos] = useState<Video[] | null>(null);
  const [err, setErr] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [showDone, setShowDone] = useState(false), [organize, setOrganize] = useState(false);
  // Planned posts, read only when something is archived. undefined while loading, null when it did not load.
  const [upcoming, setUpcoming] = useState<unknown>(undefined), stowed = !!videos?.some(isArchived);
  useEffect(() => { if (!stowed) return; let live = true; loadCollection("calendar").then(l => { if (live) setUpcoming(l.find(x => x.id === "current")?.upcoming ?? []); }, () => { if (live) setUpcoming(null); }); return () => { live = false; }; }, [stowed]);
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
  const found = videos.filter(v => !query || [v.title || "Untitled video", v.id, v.upload?.name].some(t => t?.toLowerCase().includes(query)));
  const typed = found.filter(v => !filter.type || typeOf(v) === filter.type), matched = typed.filter(v => !isArchived(v)), put = typed.filter(isArchived);
  // Something hidden here that still waits for Peezy, or still posts, is always named.
  const hot = put.filter(v => stillOn(v, statusOf(v), decisionsOf([v] as never, [], []), upcoming).length);
  const groups = GROUPS.map(g => ({ ...g, rows: matched.filter(v => statusOf(v).group === g.id) }));
  const drafts = { id: "drafts", title: "Drafts", rows: matched.filter(v => !isCompleted(v)) }, stored = { id: "archived", title: "Archived", rows: put };
  const active = [...groups, drafts, stored].find(g => g.id === filter.status), sorting = organize || active === stored;
  const saved = (v: Video) => setVideos(l => (l || []).map(x => x.id === v.id ? v : x));
  let lastId = ""; try { lastId = localStorage.getItem("studio.lastOpen") || ""; } catch { /* private mode */ }
  const last = videos.find(v => v.id === lastId);

  return (
    <section className="video-library">
      <div className="library-heading"><h2>Videos</h2>{active === stored ? null : <button className="link" aria-pressed={organize} onClick={() => setOrganize(!organize)}>{organize ? "Done organizing" : "Organize"}</button>}<button className="link" onClick={onResults}>Post results</button></div>
      {last && !isArchived(last) && !query && !active && !filter.type && !organize ? <button className="resume" onClick={() => onOpen(last)}>
        <Thumb v={last} />
        <span><span className="meta">Continue editing</span><br /><b>{last.title || "Untitled video"}</b></span><Icon n="right" size={20} />
      </button> : null}
      <label className="sr-only" htmlFor="find">Find a video</label>
      <input id="find" className="find" type="search" value={filter.query} placeholder="Find a video"
        onChange={e => onFilter({ ...filter, query: e.target.value })} />
      <div className="library-filters" role="group" aria-label="Video status">
        {[{id:"", title:"All", rows:matched}, drafts, ...groups, stored].map(g =>
          <button key={g.id} aria-pressed={filter.status === g.id} onClick={() => onFilter({...filter, status:g.id})}>
            {g.title} <b>{g.rows.length}</b>
          </button>)}
      </div>
      <div className="type-pick"><label htmlFor="vtype">Type</label><select id="vtype" value={filter.type || ""} onChange={e => onFilter({ ...filter, type: e.target.value })}>
        <option value="">All types</option>{TYPES.map(([id, name]) => <option key={id} value={id}>{name} ({found.filter(v => typeOf(v) === id && !isArchived(v)).length})</option>)}</select></div>
      {hot.length && active !== stored ? <p className="say">{hot.length} archived {hot.length === 1 ? "project still has" : "projects still have"} something going on. <button className="link" onClick={() => onFilter({ ...filter, status: "archived" })}>See {hot.length === 1 ? "it" : "them"}</button></p> : null}
      {sorting ? <Organize rows={active?.rows ?? matched} onOpen={onOpen} onSaved={saved} archive={active === stored} upcoming={upcoming} /> : <>
      <div className="view-switch" role="group" aria-label="Show videos as">
        <button aria-pressed={view === "gallery"} onClick={() => pickView("gallery")}>Gallery</button>
        <button aria-pressed={view === "list"} onClick={() => pickView("list")}>List</button>
        <button aria-pressed={view === "board"} onClick={() => pickView("board")}>Pipeline</button>
      </div>
      {view === "board" ? <Board videos={active ? active.rows : matched} query={active || filter.type ? null : query} onOpen={onOpen} onScript={onScript} /> : null}
      {view === "board" ? null : !(active?.rows ?? matched).length ? <p role="status">No videos here. {query || active || filter.type ?
        <button className="link" onClick={() => onFilter({query:"",status:"",type:""})}>Clear filters</button> : null}</p> : null}
      {view === "board" ? null : (active === drafts ? groups.filter(g => g.id !== "done") : active ? [active] : groups).map(group => {
        const rows = group.rows;
        if (!rows.length) return null;
        const collapsed = group.id === "done" && !showDone && !query && !active && !filter.type;
        return (
          <div key={group.id} className="group">
            <h2>{group.title} <span className="count">{rows.length}</span></h2>
            {collapsed ?
              <button className="link" onClick={() => setShowDone(true)}>Show {rows.length} completed videos</button> :
              view === "gallery" ? <ul className="gallery">{rows.map(v => { const s = statusOf(v), look = stageOf(s), stuck = stuckDays(look, v.updatedAt); return <li key={v.id}><button className="poster" onClick={() => onOpen(v)}>
                <Thumb v={v} cover />
                <span className={`state ${s.tone} stamp st-${look}`}>{s.label}</span>
                <b>{v.title || "Untitled video"}</b>
                <small>{[typeOf(v) === "video" ? "" : typeName(typeOf(v)), stuck ? `No change in ${stuck} days` : nextOf(v)].filter(Boolean).join(". ")}</small>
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
      })}</>}
      {upload}
      <AddVideo onAdded={onOpen} />
    </section>
  );
}

/** Sorting the list: each video's type, and hiding it from Projects. Both save one optional field and nothing else reads them. */
function Organize({ rows, onOpen, onSaved, archive, upcoming }: { upcoming: unknown; rows: Video[]; onOpen: (v: Video) => void; onSaved: (v: Video) => void; archive: boolean }) {
  const [busy, setBusy] = useState(""), [warn, setWarn] = useState(""), [ask, setAsk] = useState<{ id: string; why: string[] } | null>(null), [undo, setUndo] = useState<{ v: Video; on: boolean } | null>(null);
  useEffect(() => { if (!undo) return; const t = setTimeout(() => setUndo(null), 30000); return () => clearTimeout(t); }, [undo]);
  const lock = useRef(false); // a second tap before the buttons grey out
  const once = async (f: () => Promise<unknown>) => { if (lock.current) return; lock.current = true; try { await f(); } finally { lock.current = false; } };
  async function save(v: Video, patch: Record<string, unknown>) {
    setBusy(v.id); setWarn("");
    try { onSaved(await saveVideo(v.id, patch)); return true; } catch { setWarn("That did not save. Check your connection and try again."); return false; } finally { setBusy(""); }
  }
  const hide = async (v: Video, on: boolean, tell = true) => { if (await save(v, { archivedAt: on ? new Date().toISOString() : "" })) { setAsk(null); setUndo(tell ? { v, on } : null); } };
  /** Reads the card and the calendar again first, so what it says is true now. */
  async function check(v: Video) {
    setBusy(v.id); setWarn(""); setAsk(null);
    let why: string[] = [];
    try {
      const doc = await loadDoc("videos", v.id); if (!doc) throw new Error("gone");
      const now = { ...doc, id: v.id } as Video, cal = await loadDoc("calendar", "current").then(c => c || {}, () => null);
      why = stillOn(now, statusOf(now), decisionsOf([now] as never, [], []), cal?.upcoming);
      if (!cal) why.push("The calendar didn't load, so a planned post couldn't be checked.");
    } catch { setWarn("That video couldn't be checked, so nothing was archived. Try again."); setBusy(""); return; }
    setBusy(""); if (why.length) setAsk({ id: v.id, why }); else await hide(v, true);
  }
  return <><p className="meta">Archiving only hides a project from this list. Edits and posts still go on.</p>
    {archive && upcoming === null ? <p className="warn" role="alert">The calendar didn't load, so planned posts are not named below.</p> : null}{warn ? <p className="warn" role="alert">{warn}</p> : null}
    {undo ? <p className="say undo-row" role="status"><span>{undo.v.title || "Untitled video"} {undo.on ? "is archived" : "is back in the list"}.</span><button className="btn ghost" disabled={!!busy} onClick={() => void once(() => hide(undo.v, !undo.on, false))}>Undo</button></p> : null}
    {!rows.length ? <p role="status">{archive ? "Nothing is archived." : "No videos here."}</p> : <ul className="org">{rows.map(v => { const s = statusOf(v), away = isArchived(v), name = v.title || "Untitled video"; return <li key={v.id}>
      <button className="org-open" onClick={() => onOpen(v)}><Thumb v={v} /><span><b>{name}</b><span className={`state ${s.tone} stamp st-${stageOf(s)}`}>{s.label}</span></span></button>
      <div className="org-acts"><label>Type<select aria-label={"Type of " + name} disabled={!!busy} value={typeOf(v)} onChange={e => { const projectType = e.target.value; void once(() => save(v, { projectType })); }}>{TYPES.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
        <button className="btn ghost" aria-label={(away ? "Put back " : "Archive ") + name} disabled={!!busy} onClick={() => void once(() => away ? hide(v, false) : check(v))}>{away ? "Put back" : "Archive"}</button></div>
      {ask?.id === v.id && !away ? <div className="org-ask" role="alert"><b>Archiving hides it, but:</b><ul>{ask.why.map(x => <li key={x}>{x}</li>)}</ul>
        <div className="chips"><button className="btn" disabled={!!busy} onClick={() => void once(() => hide(v, true))}>Archive anyway</button><button className="btn ghost" onClick={() => setAsk(null)}>Keep it here</button></div></div> : null}
      {away ? stillOn(v, s, decisionsOf([v] as never, [], []), upcoming).map(x => <p key={x}>{x}</p>) : null}
    </li>; })}</ul>}
  </>;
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
