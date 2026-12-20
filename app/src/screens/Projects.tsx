import { useEffect, useState } from "react";
import { loadVideos, type Video } from "../lib/labDocs";

export function statusOf(v: Video): { label: string; tone: "ok" | "busy" | "warn" | "idle" } {
  // Only real fields — no invented progress.
  if (v.directorStatus === "needs_retry") return { label: "Needs attention", tone: "warn" };
  if (v.directorStatus === "analyzing") return { label: "Analyzing", tone: "busy" };
  if (!v.upload?.done) return { label: "Waiting for upload", tone: "idle" };
  if (v.directorStatus === "ready") return { label: v.stage === "review" ? "Ready for review" : "Planned", tone: "ok" };
  return { label: v.stage ? v.stage[0].toUpperCase() + v.stage.slice(1) : "Uploaded", tone: "idle" };
}

export type LibraryFilter = { query: string; status: string };

export function Projects({ onOpen, filter, onFilter }: {
  onOpen: (v: Video) => void; filter: LibraryFilter; onFilter: (filter: LibraryFilter) => void;
}) {
  const [videos, setVideos] = useState<Video[] | null>(null);
  const [err, setErr] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    const request = new AbortController();
    setErr("");
    loadVideos(request.signal).then(rows => { if (active) setVideos(rows); }, e => { if (active) setErr(String(e?.message || e)); });
    return () => { active = false; request.abort(); };
  }, [attempt]);

  if (err) return <section><p className="warn">Could not load projects: {err}</p><button className="btn" onClick={() => setAttempt(n => n + 1)}>Retry</button></section>;
  if (!videos) return <p className="meta">Loading projects…</p>;
  if (!videos.length) return <p className="meta">No projects yet.</p>;
  const query = filter.query.trim().toLowerCase();
  const statuses = Array.from(new Set(videos.map(v => statusOf(v).label))).sort();
  const matched = videos.filter(v => (!filter.status || statusOf(v).label === filter.status) &&
    (!query || [v.title || "Untitled video", v.id, v.upload?.name].some(text => text?.toLowerCase().includes(query))));
  return (
    <section>
      <h2>Projects</h2>
      <div className="project-filters">
        <label>Find a project<input type="search" value={filter.query} placeholder="Title, clip name or ID"
          onChange={e => onFilter({ ...filter, query: e.target.value })} /></label>
        <label>Status<select value={filter.status} onChange={e => onFilter({ ...filter, status: e.target.value })}>
          <option value="">All statuses</option>
          {Array.from(new Set([...statuses, ...(filter.status ? [filter.status] : [])])).map(s => <option key={s}>{s}</option>)}
        </select></label>
      </div>
      {(filter.query || filter.status) && <p className="meta" role="status">{matched.length} of {videos.length} projects · <button className="link" onClick={() => onFilter({query:"",status:""})}>Clear filters</button></p>}
      <ul className="list">
        {matched.map((v) => {
          const s = statusOf(v);
          return (
            <li key={v.id}>
              <button className="row" onClick={() => onOpen(v)}>
                <span className="title">{v.title || "Untitled video"}</span>
                <span className={`tag ${s.tone}`}>{s.label}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
