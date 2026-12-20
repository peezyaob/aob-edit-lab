import { useEffect, useState } from "react";
import { loadVideos, type Video } from "../lib/labDocs";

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

export type LibraryFilter = { query: string; status: string };

const GROUPS: { id: Group; title: string; empty?: string }[] = [
  { id: "needs", title: "Needs you", empty: "Nothing waiting on you." },
  { id: "working", title: "Being edited" },
  { id: "footage", title: "Waiting for footage" },
  { id: "done", title: "Done" },
];

export function Projects({ onOpen, onUpload, filter, onFilter }: {
  onOpen: (v: Video) => void; onUpload: () => void; filter: LibraryFilter; onFilter: (filter: LibraryFilter) => void;
}) {
  const [videos, setVideos] = useState<Video[] | null>(null);
  const [err, setErr] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [showDone, setShowDone] = useState(false);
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
  const counts = { needs: 0, working: 0 };
  for (const v of videos) { const g = statusOf(v).group; if (g === "needs" || g === "working") counts[g]++; }

  return (
    <section>
      {upload}
      <div className="stats" aria-label="Summary">
        <div><b>{counts.needs}</b><span>need you</span></div>
        <div><b>{counts.working}</b><span>being edited</span></div>
      </div>
      <label className="sr-only" htmlFor="find">Find a video</label>
      <input id="find" className="find" type="search" value={filter.query} placeholder="Find a video"
        onChange={e => onFilter({ ...filter, query: e.target.value })} />
      {GROUPS.map(group => {
        const rows = matched.filter(v => statusOf(v).group === group.id);
        if (!rows.length && !(group.empty && !query)) return null;
        const collapsed = group.id === "done" && !showDone && !query;
        return (
          <div key={group.id} className="group">
            <h2>{group.title} <span className="count">{rows.length}</span></h2>
            {!rows.length ? <p className="meta">{group.empty}</p> : collapsed ?
              <button className="link" onClick={() => setShowDone(true)}>Show {rows.length} finished videos</button> :
              <ul className="list">
                {rows.map(v => {
                  const s = statusOf(v);
                  return <li key={v.id}><button className="row" onClick={() => onOpen(v)}>
                    <span className="row-text"><span className="title">{v.title || "Untitled video"}</span>
                      <span className={`state ${s.tone}`}>{s.label}</span></span>
                    <span aria-hidden="true" className="chev">›</span>
                  </button></li>;
                })}
              </ul>}
          </div>
        );
      })}
    </section>
  );
}
