import { sourceVisualReady, type VisualResolution } from "../../../supabase/functions/_shared/visualRunner";
import { useRef, useState } from "react";
import { addDoc, loadDoc } from "../lib/studioDocs";
import { loadSourceUrl } from "../lib/labDocs";
import { read, workOf, type Post } from "../room/posts";
import type { Clip } from "./beats";
import { visualChoices, visualDirection, visualRequest, validRange, type VisualBeat, type VisualChoice, type VisualEdit } from "./visualDirector";
import { beatKey } from "../../../supabase/functions/_shared/visualPlacement";
import "./visualDirector.css";

export function VisualDirector({ post, beat, index, clips = [], pick, locked = false, preview = false }: {
  post: Post; beat: VisualBeat; index: number; clips?: Clip[]; pick?: (choice: VisualChoice) => Promise<boolean>; locked?: boolean; preview?: boolean;
}) {
  const uploadId = workOf(post).clips?.id || "";
  const options = visualChoices(beat, clips, !!uploadId);
  const [mode, setMode] = useState<VisualEdit | null>(null), [prompt, setPrompt] = useState(""), [source, setSource] = useState(""), [total, setTotal] = useState(0), [start, setStart] = useState<number | null>(null), [duration, setDuration] = useState(5), [checked, setChecked] = useState(false), [busy, setBusy] = useState(false), [message, setMessage] = useState(""), [saved, setSaved] = useState(false);
  const [resolution,setResolution]=useState<VisualResolution>("720p"), [connected,setConnected]=useState<boolean|null>(null);
  async function checkConnection() {
    setConnected(null);
    const ready=sourceVisualReady(await loadDoc("health","higgsfield").catch(()=>null));
    setConnected(ready); return ready;
  }
  const video = useRef<HTMLVideoElement>(null), pending = useRef(false);
  function open(kind: VisualEdit, angle = "") {
    setMode(kind); setPrompt(visualDirection(kind, angle)); setChecked(false); setSaved(false); setMessage(""); void checkConnection();
  }
  async function sourcePreview() {
    if (pending.current || !uploadId) return;
    pending.current = true; setBusy(true); setMessage(""); setSource(""); setStart(null); setTotal(0); setChecked(false);
    try { setSource(await loadSourceUrl(uploadId, true)); }
    catch { setMessage("Original footage is not ready to preview. Try again after the upload or first render."); }
    finally { pending.current = false; setBusy(false); }
  }
  async function quote() {
    if (!mode || !checked || start === null || pending.current || saved || locked) return;
    const request = visualRequest({ postId: post.id, uploadId, title: post.title, beat: index, beatKey:beatKey(beat), kind: mode, resolution, prompt, start, duration, total, at: new Date().toISOString() });
    if (!request) { setMessage("Choose a valid source range and direction."); return; }
    pending.current = true; setBusy(true); setMessage("");
    try {
      if (!await checkConnection()) throw new Error("Source editing is not connected. Your real-shot ideas are still available.");
      const fresh = await loadDoc("room_posts", post.id);
      if (!fresh) throw new Error("Project changed or was deleted.");
      const current = read({ ...fresh, id: post.id }), work = workOf(current);
      if (current.mode !== "cinematic" || work.clips?.id !== uploadId || !work.shots[index] || work.shots[index].locked || beatKey(work.shots[index]) !== beatKey(beat)) throw new Error("This beat or upload changed. Reopen the latest plan.");
      await addDoc("higgsfield", request);
      setSaved(true); setChecked(false); setMessage("Quote requested. Review the price and source in AI clips. Nothing has been generated.");
    } catch (e) { setMessage(e instanceof Error ? e.message : "Could not save the request. Try again."); }
    finally { pending.current = false; setBusy(false); }
  }
  return <details className="visual-director"><summary>Visual Director · 3 realistic ideas</summary>
    <ol className="visual-options">{options.map((o, i) => <li key={o.id}><b>{i === 0 ? "Recommended · " : ""}{o.name}</b><span>{o.angle}</span><small>{o.why}</small>
      {!preview && !locked && o.kind !== "angle" && pick ? <button type="button" className="line-btn" onClick={() => void pick(o).then(ok => { if (ok) setMessage("Plan saved. Your original remains unchanged."); })}>Use this plan</button> : null}
      {!preview && !locked && o.kind === "angle" && uploadId ? <button type="button" className="line-btn" onClick={() => open("angle", o.angle)}>Plan an AI angle</button> : null}
    </li>)}</ol>
    {preview ? <small>Choose a shot or request a source edit in your storyboard.</small> : locked ? <small>Unlock the beat to change its plan.</small> : <>
      {uploadId ? <div className="r-row"><button type="button" className="line-btn" disabled={busy} onClick={() => open("angle")}>Different angle</button><button type="button" className="line-btn" disabled={busy} onClick={() => open("cleanup")}>Clean up my room</button></div> : <p className="meta">Upload your real clips to request an alternate view or tidy up the actual room.</p>}
      {mode && uploadId ? <section className="visual-form" aria-label={mode === "cleanup" ? "Room cleanup" : "Different angle"}>
        <b>{mode === "cleanup" ? "Clean up the existing room" : "Alternate view of your footage"}</b>
        <p className="meta">An AI-generated alternate, not a second recorded camera. Keep the original and review the result.</p>
        {connected !== true ? <div className="meta" role="status">{connected === null ? "Checking source-edit connection…" : "AI source editing is not verified yet. Your real-shot plans still work."}{connected === false ? <button type="button" className="line-btn" disabled={busy} onClick={()=>void checkConnection()}>Check connection</button> : null}</div> : null}
        {source ? <><video ref={video} src={source} controls playsInline preload="metadata" onLoadedMetadata={e => setTotal(e.currentTarget.duration)} onError={() => { setSource(""); setStart(null); setTotal(0); setChecked(false); setMessage("Preview failed. Try again."); }} />
          <button type="button" className="line-btn" disabled={!total || busy || saved} onClick={() => { const v = video.current; if (v) { v.pause(); setStart(Math.floor(v.currentTime * 10) / 10); setChecked(false); } }}>Use this moment</button>
          {start !== null ? <small>Start: {start.toFixed(1)} s · original source time</small> : null}
        </> : <button type="button" className="line-btn" disabled={busy} onClick={() => void sourcePreview()}>Preview original footage</button>}
        <label>Clip length<select disabled={busy || saved} value={duration} onChange={e => { setDuration(Number(e.target.value)); setChecked(false); }}>{[5,8,10].map(n => <option value={n} key={n}>{n} seconds</option>)}</select></label>
        <label>AI clip quality<select disabled={busy||saved} value={resolution} onChange={e=>{setResolution(e.target.value==="1080p"?"1080p":"720p");setChecked(false);}}><option value="720p">720p · save credits</option><option value="1080p">1080p · higher quality</option></select></label>
        <label>Editable direction<textarea rows={4} maxLength={600} disabled={busy || saved} value={prompt} onChange={e => { setPrompt(e.target.value); setChecked(false); }} /></label>
        {start !== null && !validRange(start,duration,total) ? <small role="alert">Selection is longer than the footage remaining. Choose an earlier moment or shorter clip.</small> : null}
        {start !== null && validRange(start,duration,total) ? <label className="visual-check"><input type="checkbox" checked={checked} disabled={busy || saved} onChange={e => setChecked(e.target.checked)} />I checked this moment. Send only this excerpt to Higgsfield for a price, not generation.</label> : null}
        <button type="button" className="gold" disabled={connected !== true || busy || saved || !checked || start === null || !validRange(start,duration,total) || !prompt.trim()} onClick={() => void quote()}>{saved ? "Quote requested" : busy ? "Saving…" : "Ask for a price"}</button>
        <button type="button" className="r-text" disabled={busy} onClick={() => setMode(null)}>Close</button>
      </section> : null}</>}
    {message ? <p role="status">{message}</p> : null}{saved ? <a className="line-btn" href="#brain/spend">Open AI clips</a> : null}
  </details>;
}

