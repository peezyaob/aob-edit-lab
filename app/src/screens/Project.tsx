import { useEffect, useRef, useState } from "react";
import { loadRenderReview, renderLine, type SourceTranscript, type Assessment, type RenderRow, type Treatment, type Video } from "../lib/labDocs";
import { tool, isReady } from "../lib/registry";
import { statusOf } from "./Projects";
import { CutNotes } from "./CutNotes";
import { ProjectDebrief } from "./ProjectDebrief";
import { TranscriptReview } from "./TranscriptReview";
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
  return <ProjectDetail key={video.id + "/" + (video.upload?.id || "")} video={video} onBack={onBack} />;
}

function ProjectDetail({ video, onBack }: { video: Video; onBack: () => void }) {
  const firstPlayer = useRef<HTMLVideoElement>(null);
  const otherPlayer = useRef<HTMLVideoElement>(null);
  const [compare, setCompare] = useState(false);
  const [secondId, setSecondId] = useState("");
  const [comparisonError, setComparisonError] = useState("");
  const [availableSecond, setAvailableSecond] = useState("");
  const [selected, setSelected] = useState("");
  const [renders, setRenders] = useState<RenderRow[] | null>(null);
  const [latestTranscript, setLatestTranscript] = useState<SourceTranscript>();
  const [assessment, setAssessment] = useState<Assessment>();
  const [playbackError, setPlaybackError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [rErr, setRErr] = useState("");
  const versions = video.directorPlan?.versions || [];
  const s = statusOf(video);
  const uploadId = video.upload?.id;

  useEffect(() => {
    let current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setRErr(""); setPlaybackError("");
    if (!uploadId || !video.directorPlan) { setRenders([]); return; }
    const id = uploadId;
    async function refreshReview(keepPlaying: boolean) {
      try {
        const review = await loadRenderReview(id);
        if (!current) return;
        setRenders(previous => review.renders.map(row => {
          const prior = keepPlaying && previous?.find(p => p.id === row.id && p.status === "completed");
          return prior && prior.output_url && row.output_url ? { ...row, output_url: prior.output_url } : row;
        }));
        setRErr(""); setAssessment(review.assessment); setLatestTranscript(review.transcript);
        if (review.renders.some(row => ["queued","rendering"].includes(row.status))) {
          timer = setTimeout(() => refreshReview(true), 15000);
        }
      } catch (error) {
        if (current) setRErr(error instanceof Error ? error.message : "Could not refresh renders.");
      }
    }
    void refreshReview(false);
    return () => { current = false; clearTimeout(timer); };
  }, [uploadId, video.directorPlan, refresh]);

  const finished = (renders || []).filter((r) => r.status === "completed" && r.output_url);

  const playable = finished.find(r => r.id === selected) || finished[0];
  const alternatives = finished.filter(row => row.id !== playable?.id);
  const second = alternatives.find(row => row.id === secondId) || alternatives[0];
  const comparing = compare && !!second;
  const label = (row: RenderRow) => row.version_name || "Version " + (row.version_index + 1);

  function alignSecond() {
    const original = firstPlayer.current, other = otherPlayer.current;
    if (!original || !other || !Number.isFinite(other.duration)) return;
    original.pause(); other.pause();
    other.currentTime = Math.min(original.currentTime, other.duration);
  }
  return (
    <section>
      <button className="link" onClick={onBack}>← All projects</button>
      <h2>{video.title || "Untitled video"}</h2>
      <p><span className={`tag ${s.tone}`}>{s.label}</span>{video.directorPlan?.model ? <span className="meta"> · planned by {video.directorPlan.model.includes("opus") ? "Opus 5.5 (backup)" : "Sonnet 5.5"}</span> : null}</p>
      {video.directorError ? <p className="warn">{video.directorError}</p> : null}

      {finished.length > 1 && <label className="version-select">Review version
        <select value={playable.id} onChange={e => { setSelected(e.target.value); setPlaybackError(""); }}>
          {finished.map(r => <option key={r.id} value={r.id}>{r.version_name || "Version " + (r.version_index + 1)}</option>)}
        </select>
      </label>}
      {finished.length > 1 && <button className="link" aria-expanded={comparing} onClick={() => {
        setCompare(!comparing); setComparisonError(""); setAvailableSecond("");
      }}>{comparing ? "Close comparison" : "Compare two cuts"}</button>}
      <div className={comparing ? "cut-pair" : undefined}>
        <div className="player">
          {comparing && <b>{label(playable)}</b>}
          {playable?.output_url ? <video key={playable.output_url} ref={firstPlayer} src={playable.output_url}
            onPlay={() => otherPlayer.current?.pause()} onError={() => setPlaybackError("This render could not be played.")}
            controls playsInline preload="metadata" /> : <p className="meta">{rErr ? "Playback unavailable: " + rErr : renders === null ? "Checking renders…" : "No finished render yet."}</p>}
        </div>
        {comparing && <div className="player">
          <label className="version-select">Compare with
            <select value={second.id} onChange={e => { setSecondId(e.target.value); setComparisonError(""); }}>
              {alternatives.map(row => <option key={row.id} value={row.id}>{label(row)}</option>)}
            </select>
          </label>
          <video key={second.output_url} ref={otherPlayer} src={second.output_url!} controls playsInline preload="metadata"
            onLoadedMetadata={() => { setAvailableSecond(second.output_url!); setComparisonError(""); }}
            onPlay={() => firstPlayer.current?.pause()} onError={() => { setComparisonError(second.output_url!); setAvailableSecond(""); }} />
          {comparisonError === second.output_url && <p className="warn" role="status">Comparison playback failed. Refresh render status to retry.</p>}
        </div>}
      </div>
      {comparing && <button className="link" disabled={availableSecond !== second.output_url} onClick={alignSecond}>
        Match second cut to first timestamp
      </button>}
      {playable && <CutNotes player={firstPlayer} cutId={playable.id} name={label(playable)} />}
      {rErr && playable && <p className="warn" role="status">Render status refresh failed. You can retry below.</p>}
      {playbackError && <p role="status" className="warn">{playbackError}</p>}
      {uploadId && video.directorPlan && <button className="link" disabled={renders === null && !rErr} onClick={() => setRefresh(n => n + 1)}>Refresh render status</button>}
      <AssessmentPanel assessment={assessment && Object.keys(assessment).length ? assessment : video.directorPlan?.assessment} />
      <TranscriptReview video={video} latest={latestTranscript} />
      <ProjectDebrief video={video} />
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

function AssessmentPanel({ assessment }: { assessment?: Assessment }) {
  const categories = [["hook", "Hook clarity"], ["retention", "Retention potential"], ["visual", "Visual engagement"], ["audio", "Audio quality"], ["cta", "Call to action"]];
  const supported = categories.flatMap(([key, label]) => {
    const item = assessment?.[key];
    if (!item || typeof item.score !== "number" || !Number.isInteger(item.score) || item.score < 0 || item.score > 100 ||
        typeof item.evidence !== "string" || !item.evidence.trim() || typeof item.next !== "string" || !item.next.trim()) return [];
    return [{ label, score: item.score, evidence: item.evidence, next: item.next }];
  });
  if (!supported.length) return null;
  const average = Math.round(supported.reduce((sum, item) => sum + item.score, 0) / supported.length);
  return <details className="transcript-review">
    <summary>Director assessment · {average}/100</summary>
    <p className="meta">Creative quality estimate across {supported.length} of 5 categories.</p>
    {supported.map(item => <div key={item.label}><b>{item.label} · {item.score}/100</b><p>{item.evidence}</p><p className="meta">Next edit: {item.next}</p></div>)}
  </details>;
}
