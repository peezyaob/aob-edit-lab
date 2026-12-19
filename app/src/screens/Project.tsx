import { useEffect, useState } from "react";
import { loadRenders, renderLine, type RenderRow, type Treatment, type Video } from "../lib/labDocs";
import { tool, isReady } from "../lib/registry";
import { statusOf } from "./Projects";
import { CinematicEffects, OpenInResolve } from "./Extras";

function problems(t: Treatment): string[] {
  const out: string[] = [];
  const fx = tool("hookfx", t.hookFx);
  if (t.hookFx && !isReady(fx)) out.push(`Hook effect "${t.fxName || t.hookFx}" won't render`);
  else if (fx?.status === "approximate") out.push(`"${fx.name}" renders as a simpler version`);
  for (const id of t.visuals || []) {
    const v = tool("visual", id);
    if (!isReady(v)) out.push(`Visual "${v?.name || id}" won't render`);
  }
  return out;
}

export function Project({ video, onBack }: { video: Video; onBack: () => void }) {
  const [renders, setRenders] = useState<RenderRow[] | null>(null);
  const [rErr, setRErr] = useState("");
  const versions = video.directorPlan?.versions || [];
  const s = statusOf(video);
  const uploadId = video.upload?.id;

  useEffect(() => {
    if (!uploadId || !video.directorPlan) { setRenders([]); return; }
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => loadRenders(uploadId).then((rows) => {
      if (stop) return;
      setRenders(rows);
      // Keep checking while anything is still in line or rendering, so the step updates live.
      if (rows.some((r) => r.status === "queued" || r.status === "rendering")) timer = setTimeout(check, 15000);
    }, (e) => { if (!stop) setRErr(String(e?.message || e)); });
    check();
    return () => { stop = true; if (timer) clearTimeout(timer); };
  }, [uploadId, video.directorPlan]);

  const playable = (renders || []).find((r) => r.status === "completed" && r.output_url);

  return (
    <section>
      <button className="link" onClick={onBack}>← All projects</button>
      <h2>{video.title || "Untitled video"}</h2>
      <p><span className={`tag ${s.tone}`}>{s.label}</span>{video.directorPlan?.model ? <span className="meta"> · planned by {video.directorPlan.model.includes("opus") ? "Opus 5.5 (backup)" : "Sonnet 5.5"}</span> : null}</p>
      {video.directorError ? <p className="warn">{video.directorError}</p> : null}

      <div className="player">
        {playable?.output_url ? <video src={playable.output_url} controls playsInline preload="metadata" /> : <p className="meta">{rErr ? "Playback unavailable: " + rErr : renders === null ? "Checking renders…" : "No finished render yet."}</p>}
      </div>

      {versions.length ? <h3>AI Director treatments</h3> : <p className="meta">The AI Director hasn't planned this video yet.</p>}
      <ol className="treatments">
        {versions.map((t, i) => {
          const r = (renders || []).find((x) => x.version_index === i);
          const issues = problems(t);
          return (
            <li key={i} className={i === 0 ? "rec" : ""}>
              <div className="th"><b>{t.name || `Version ${i + 1}`}</b>{i === 0 ? <span className="pill">Recommended</span> : null}</div>
              <p className="meta">{[t.styleName, t.renderFamily, t.color].filter(Boolean).join(" · ")}</p>
              {t.why ? <p>{t.why}</p> : null}
              <p className="meta">Render: {renderLine(r)}{r?.error ? ` — ${r.error}` : ""}</p>
              {issues.length ? <ul className="issues">{issues.map((x) => <li key={x}>{x}</li>)}</ul> : null}
            </li>
          );
        })}
      </ol>

      {uploadId ? <CinematicEffects uploadId={uploadId} /> : null}
      {uploadId && video.directorPlan ? <OpenInResolve uploadId={uploadId} /> : null}
    </section>
  );
}
