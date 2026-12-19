import { useEffect, useRef, useState } from "react";
import { loadSourceUrl, type Video, type SourceTranscript } from "../lib/labDocs";

type Cue = { start: number; end: number; text: string };

export function sourceCues(video: Video): Cue[] {
  for (const treatment of video.directorPlan?.versions || []) {
    if (!Array.isArray(treatment?.captionCues)) continue;
    const cues = treatment.captionCues.filter((cue): cue is Cue =>
      !!cue && typeof cue.text === "string" && !!cue.text.trim() &&
      Number.isFinite(cue.start) && Number.isFinite(cue.end) && cue.start >= 0 && cue.end > cue.start
    );
    if (cues.length) return cues.slice().sort((a, b) => a.start - b.start);
  }
  return [];
}

export function TranscriptReview({ video, latest }: { video: Video; latest?: SourceTranscript }) {
  const cues = latest?.cues?.length ? latest.cues.slice().sort((a,b) => a.start-b.start) : sourceCues(video);
  const transcript = latest?.text || video.directorPlan?.audio?.transcript;
  const upload = video.upload?.id;
  const [source, setSource] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [query, setQuery] = useState("");
  const [time, setTime] = useState(0);
  const player = useRef<HTMLVideoElement>(null);
  const request = useRef(0);
  useEffect(() => () => { request.current++; }, []);

  async function openSource() {
    if (!upload || loading) return;
    const token = ++request.current;
    setLoading(true); setReady(false); setError(""); setSource("");
    try {
      const url = await loadSourceUrl(upload);
      if (request.current === token) setSource(url);
    } catch {
      if (request.current === token) setError("The original could not be opened. Try again.");
    } finally {
      if (request.current === token) setLoading(false);
    }
  }

  if (!cues.length && !transcript) return null;
  const matches = cues.filter(c => c.text.toLowerCase().includes(query.trim().toLowerCase()));
  return <details className="transcript-review">
    <summary>Review source transcript</summary>
    {cues.length && upload ? <>
      <p className="meta">Timestamps follow your original upload. Tap a phrase to seek the original.</p>
      {source && <video ref={player} src={source} controls playsInline preload="metadata"
        onLoadedMetadata={() => setReady(true)} onTimeUpdate={e => setTime(e.currentTarget.currentTime)}
        onError={() => { setReady(false); setError("Original playback failed. Refresh the link to retry."); }} />}
      {(!source || error) && <button className="btn" disabled={loading} onClick={openSource}>
        {loading ? "Opening original…" : "Open original for playback"}
      </button>}
      {error && <p className="warn" role="status">{error}</p>}
      <label>Find a phrase<input type="search" value={query} onChange={e => setQuery(e.target.value)} /></label>
      <ol>{matches.map((cue, i) => <li key={cue.start + "-" + i}>
        <button disabled={!ready} aria-current={ready && time >= cue.start && time < cue.end ? "true" : undefined}
          onClick={() => { if (player.current) { player.current.currentTime = cue.start; setTime(cue.start); } }}>
          <span>{Math.floor(cue.start / 60)}:{String(Math.floor(cue.start % 60)).padStart(2, "0")}</span>{cue.text}
        </button>
      </li>)}</ol>
      {!matches.length && <p className="meta">No phrases match this search.</p>}
    </> : <p>{transcript || cues.map(c => c.text).join(" ")}</p>}
  </details>;
}
