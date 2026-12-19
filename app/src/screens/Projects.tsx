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

export function Projects({ onOpen }: { onOpen: (v: Video) => void }) {
  const [videos, setVideos] = useState<Video[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { loadVideos().then(setVideos, (e) => setErr(String(e?.message || e))); }, []);

  if (err) return <p className="warn">Could not load projects: {err}</p>;
  if (!videos) return <p className="meta">Loading projects…</p>;
  if (!videos.length) return <p className="meta">No projects yet.</p>;
  return (
    <section>
      <h2>Projects</h2>
      <ul className="list">
        {videos.map((v) => {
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
