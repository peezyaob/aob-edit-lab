import { useRef, useState } from "react";
import { loadSourceUrl } from "../lib/labDocs";

export function CompareEffect({id, result, start, seconds}: {
  id:string; result:string; start:number; seconds:number
}) {
  const [source,setSource] = useState("");
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [time,setTime] = useState(0);
  const [playing,setPlaying] = useState(false);
  const a = useRef<HTMLVideoElement>(null);
  const b = useRef<HTMLVideoElement>(null);
  function pause() { a.current?.pause(); b.current?.pause(); setPlaying(false); }
  function close() { pause(); setSource(""); setTime(0); }
  function fail() { close(); setError("Comparison unavailable. Reload the project to refresh playback links."); }
  async function open() {
    setBusy(true); setError("");
    try { setSource(await loadSourceUrl(id)); } catch { fail(); } finally { setBusy(false); }
  }
  function seek(t:number) {
    if (!a.current || !b.current) return;
    a.current.currentTime = start+t; b.current.currentTime = t; setTime(t);
  }
  async function toggle() {
    const left=a.current, right=b.current;
    if (!left || !right || playing) return pause();
    if (time >= seconds-.06 || right.ended) seek(0);
    try { await Promise.all([left.play(),right.play()]); setPlaying(true); }
    catch { pause(); setError("Drag the slider to compare individual frames."); }
  }
  return <div className="hf-review">
    {!source ? <>
      <video controls playsInline preload="none" src={result} />
      <button type="button" disabled={busy} onClick={open}>{busy ? "Loading…" : "Compare with original"}</button>
    </> : <>
      <div className="hf-time">Review <span>{time.toFixed(1)} / {seconds}s</span></div>
      <div className="hf-pair">
        <div>Original<video playsInline ref={a} src={source} preload="metadata" muted onError={fail}
          onLoadedMetadata={e=>{e.currentTarget.currentTime=start;}} /></div>
        <div>Effect<video playsInline ref={b} src={result} preload="metadata" onError={fail} onEnded={pause}
          onTimeUpdate={e=>{
            const t=e.currentTarget.currentTime;
            setTime(t);
            if (a.current && Math.abs(a.current.currentTime-(start+t))>.12) a.current.currentTime=start+t;
            if (t>=seconds) pause();
          }} /></div>
      </div>
      <input type="range" aria-label="Compare frames" min={0} max={seconds} step={.04} value={time}
        onChange={e=>{ pause(); seek(Number(e.target.value)); }} />
      <div className="hf-tools">
        <button type="button" onClick={toggle}>{playing ? "Pause" : "Play both"}</button>
        <button type="button" onClick={close}>Close</button>
      </div>
      <span className="meta">Check the face, movement and lip sync before using this clip.</span>
    </>}
    {error && <span role="alert">{error}</span>}
  </div>;
}
