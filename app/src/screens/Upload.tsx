import { useEffect, useRef, useState } from "react";
import { clipOrder, isClip, loadScripts, mb, titleFromFile, uploadAndDirect, type Script } from "../lib/upload";

// Upload in the Studio (owner, 2026-12-19): pick clips, the AI edits. Saves exactly what the classic
// upload panel saves (see lib/upload.ts); script and song are optional, like the classic panel.
export function Upload({ onBack, onDone }: { onBack: () => void; onDone: (videoId: string) => void }) {
  const [files, setFiles] = useState<File[]>([]);
  const [title, setTitle] = useState("");
  const [autoTitle, setAutoTitle] = useState("");
  const [scripts, setScripts] = useState<Script[] | null>(null);
  const [scriptId, setScriptId] = useState("");
  const [song, setSong] = useState(false);
  const [songTitle, setSongTitle] = useState("");
  const [lyrics, setLyrics] = useState("");
  const [say, setSay] = useState("");
  const [busy, setBusy] = useState(false);
  const [doneId, setDoneId] = useState("");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { loadScripts().then(setScripts, () => setScripts([])); }, []);
  useEffect(() => {
    if (!busy) return;
    const stay = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", stay);
    return () => window.removeEventListener("beforeunload", stay);
  }, [busy]);

  function pick(list: FileList | null) {
    const picked = list ? clipOrder(list) : [];
    setFiles(picked); setSay(""); setDoneId("");
    if (picked.some(f => !isClip(f))) { setSay(picked.length > 1 ? "One of those is not a video file. Pick clips from your camera roll." : "That is not a video file. Pick a clip from your camera roll."); return; }
    if (list && list.length > 10) setSay("Up to 10 clips per video. The first 10 you filmed are used.");
    const t = picked[0] ? titleFromFile(picked[0]) : "";
    if (!title || title === autoTitle) { setTitle(t); setAutoTitle(t); }
  }

  function pickScript(id: string) {
    setScriptId(id);
    const t = String((scripts || []).find(x => x.id === id)?.title || "").slice(0, 90);
    if (t && (!title || title === autoTitle)) { setTitle(t); setAutoTitle(t); }
  }

  async function go(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!files.length) { setSay("Pick your clip first."); return; }
    setBusy(true);
    try {
      const out = await uploadAndDirect({ files, title, scriptId, songTitle: song ? songTitle : "", lyrics: song ? lyrics : "" }, setSay);
      setDoneId(out.videoId);
      setFiles([]); setTitle(""); setAutoTitle(""); setScriptId(""); setSongTitle(""); setLyrics(""); setSong(false);
      if (input.current) input.current.value = "";
    } catch (err) {
      setSay(`The upload did not finish: ${String((err as Error)?.message || err).slice(0, 160)} Nothing was marked as sent. Tap Upload to try again.`);
    }
    setBusy(false);
  }

  const total = files.reduce((t, f) => t + f.size, 0);
  return (
    <section className="upload">
      <button className="link" onClick={onBack} disabled={busy}>‹ All videos</button>
      <h2>Upload a video</h2>
      <p className="meta">Pick your clips. The AI Director plans three versions and they render on their own. You come back to pick one or change something.</p>
      <form onSubmit={go}>
        <label className="pickbox">
          <input ref={input} type="file" accept="video/*,.mov,.mp4,.m4v" multiple disabled={busy} onChange={e => pick(e.target.files)} />
          <span className="btn wide">{files.length ? "Pick different clips" : "Pick clips from your camera roll"}</span>
        </label>
        {files.length > 0 && (
          <p className="meta">{files.length > 1 ? `${files.length} clips, ${mb(total)}. They're joined in the order you filmed them.` : `${files[0].name}, ${mb(total)}`}</p>
        )}
        <label className="field">What's it about?
          <input value={title} maxLength={90} disabled={busy} onChange={e => setTitle(e.target.value)} placeholder="Your credit is your street rep" />
        </label>
        <label className="field"><span>Which script is this? <span className="meta">(optional)</span></span>
          <select value={scriptId} disabled={busy || !scripts} onChange={e => pickScript(e.target.value)}>
            <option value="">No script, I freestyled it</option>
            {(scripts || []).map(s => <option key={s.id} value={s.id}>{String(s.title || "Untitled script").slice(0, 60)}</option>)}
          </select>
        </label>
        {!song ? <button type="button" className="link" disabled={busy} onClick={() => setSong(true)}>+ Add the song (music videos)</button> : (
          <div className="song">
            <label className="field">Song title<input value={songTitle} maxLength={90} disabled={busy} onChange={e => setSongTitle(e.target.value)} /></label>
            <label className="field"><span>Lyrics <span className="meta">(the Editor uses these exact words for captions)</span></span>
              <textarea rows={4} value={lyrics} maxLength={6000} disabled={busy} onChange={e => setLyrics(e.target.value)} />
            </label>
          </div>
        )}
        <button className="btn primary wide" type="submit" disabled={busy || !files.length}>{busy ? "Working… keep this screen open" : "Upload and let the AI edit"}</button>
      </form>
      {say && <p className="say" role="status">{say}</p>}
      {doneId && !busy && <button className="btn wide" onClick={() => onDone(doneId)}>See this video</button>}
    </section>
  );
}
