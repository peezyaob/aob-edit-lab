import { useEffect, useRef, useState } from "react";
import { addDoc } from "../lib/studioDocs";
import { typed } from "../lib/swipe";
import { Icon } from "./icons";
import { usePickClip, type PhoneClip } from "./PhoneEdits";

// The Create button. Only things that really work are here; what's still missing is listed in docs/studio-3/TRACKER.md.
export function CreateSheet({ onClose, onUpload, onPhone, onScript, onRead, onClip, onDesign, onThumbnail, onStoryboard, onStart, onNew }: {
  onClose: () => void; onUpload: (k: "clip" | "music") => void; onPhone: (c: PhoneClip) => void; onScript: () => void; onRead: () => void; onClip: () => void; onDesign: () => void; onThumbnail: () => void; onStoryboard: () => void; onStart: () => void; onNew: () => void;
}) {
  const box = useRef<HTMLDialogElement>(null), [idea, setIdea] = useState(""), [say, setSay] = useState(""), [busy, setBusy] = useState(false);
  const clip = usePickClip(c => { onClose(); onPhone(c); });
  useEffect(() => { const d = box.current; if (d && !d.open) d.showModal(); }, []);
  const pick = (f: () => void) => () => { onClose(); f(); };
  async function save() {
    const t = idea.trim(); if (!t || busy) return; setBusy(true);
    const now = new Date().toISOString();
    // Same document the Home idea box writes.
    try { await addDoc("ideas", { text: t.slice(0, 600), link: "", status: "new", at: now, createdAt: now }); setIdea(""); setSay("Idea saved. Don turns it into a script on his next run."); }
    catch { setSay("That idea did not save. Check your connection and try again."); }
    setBusy(false);
  }
  return <dialog ref={box} className="make-sheet" aria-labelledby="make-h" onClose={onClose} onClick={e => { if (e.target === box.current && !typed(box.current)) box.current.close(); }}>
    <div className="make-in">
      <header><h2 id="make-h">Create</h2><button className="icon-btn" aria-label="Close" onClick={() => box.current?.close()}><Icon n="close" /></button></header>
      <button className="make-main" onClick={pick(onNew)}><Icon n="spark" size={30} /><span><b>Make a video from an idea</b><small>Cinematic, yap or music video, step by step</small></span></button>
      <button className="make-main quiet" onClick={pick(() => onUpload("clip"))}><Icon n="effects" size={30} /><span><b>Upload and auto edit</b><small>The AI Director cuts three versions</small></span></button>
      <button className="make-main quiet" onClick={pick(onStart)}><Icon n="plus" size={26} /><span><b>Start a project</b><small>A video, podcast, commercial or song</small></span></button>
      <div className="make-grid">
        <button disabled={clip.busy} onClick={clip.pick}><Icon n="edit" /><b>{clip.busy ? "Opening…" : "Edit it myself"}</b><small>From this device, no upload</small></button>
        <button onClick={pick(() => onUpload("music"))}><Icon n="music" /><b>Music video</b><small>Clips matched to the song</small></button>
        <button onClick={pick(onScript)}><Icon n="script" /><b>Script</b><small>From your idea</small></button>
        <button onClick={pick(onRead)}><Icon n="record" /><b>Teleprompter</b><small>Read a script to film</small></button>
        <button onClick={pick(onDesign)}><Icon n="image" /><b>Design</b><small>Covers, carousels, quotes</small></button>
        <button onClick={pick(onThumbnail)}><Icon n="canvas" /><b>Thumbnail</b><small>A cover for a video</small></button>
        <button onClick={pick(onStoryboard)}><Icon n="carousel" /><b>Storyboard</b><small>A script's scenes</small></button>
        <button onClick={pick(onClip)}><Icon n="video" /><b>AI clip</b><small>Ask for a price first</small></button>
      </div>
      {clip.input}{clip.err ? <p className="warn" role="alert">{clip.err}</p> : null}
      <form className="qi" onSubmit={e => { e.preventDefault(); void save(); }}>
        <label className="sr-only" htmlFor="make-idea">New idea</label>
        <input id="make-idea" maxLength={600} value={idea} placeholder="Or catch an idea" autoComplete="off" onChange={e => setIdea(e.target.value)} />
        <button className="btn" type="submit" disabled={busy || !idea.trim()}>Save</button>
      </form>
      {say ? <p className="say" role="status">{say}</p> : null}
    </div>
  </dialog>;
}
