import { useState } from "react";
import { loadSourceUrl } from "../lib/labDocs";
import "./performer.css";

export function SourceCheck({ id, checked=false, confirm, start=0, seconds }: {
  id: string; checked?: boolean; confirm?: (ok: boolean) => void; start?: number; seconds?: number
}) {
  const [src, setSrc] = useState("");
  const [error, setError] = useState("");
  const [loading,setLoading] = useState(false);
  const [ready, setReady] = useState(false);
  const end = seconds ? start + seconds : Infinity;
  function fail(message:string) { setError(message); setReady(false); setSrc(""); confirm?.(false); }
  async function open() {
    setLoading(true); setError("");
    try { setSrc(await loadSourceUrl(id, true)); }
    catch (e) { fail(e instanceof Error && e.message.startsWith("Available after") ? e.message : "Couldn’t load the original. Retry the preview."); }
    finally { setLoading(false); }
  }
  return <div className="hf-review">
    <div className="hf-time">Original footage {seconds && <span>{start.toFixed(1)} – {end.toFixed(1)} s</span>}</div>
    {src ? <video src={src} controls playsInline preload="metadata"
      onLoadedMetadata={({currentTarget:v}) => {
        if (seconds && end > v.duration + .05) return fail("Selection runs past the end. Shorten the effect or start earlier.");
        v.currentTime = start;
      }}
      onPlay={({currentTarget:v}) => { if (v.currentTime < start || v.currentTime >= end-.04) v.currentTime = start; }}
      onTimeUpdate={({currentTarget:v}) => {
        if (!v.paused && v.currentTime >= start && v.currentTime < end) setReady(true);
        if (v.currentTime >= end) { v.pause(); v.currentTime = start; }
      }}
      onError={() => fail("Playback failed. Retry the preview.")} /> :
      <button type="button" disabled={loading} onClick={open}>{loading ? "Opening…" : error ? "Retry preview" : "Preview original"}</button>}
    {error && <span role="alert">{error}</span>}
    {ready && confirm && <label className="hf-check"><input type="checkbox" checked={checked} onChange={e => confirm(e.target.checked)} /> I checked the original performer and timing.</label>}
  </div>;
}
