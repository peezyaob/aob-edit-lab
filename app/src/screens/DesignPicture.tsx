import { useEffect, useRef, useState } from "react";
import { frameOf, keepPicture, loadPic, plainError, type Pic } from "../lib/designDraw";
import { loadSourceUrl, loadVideos, type Video } from "../lib/labDocs";
import { listAssets } from "../lib/media";
import { Icon } from "./icons";

// Where a design's picture comes from: a photo on this device, or a real frame from a video. Whatever is
// picked is copied into this device's own storage first, so the saved PNG never holds pixels from another site.
type Source = { name: string; url: string; own: boolean };
const clip = (u?: string) => !!u && /^https:\/\/.+\.(mp4|mov|m4v|webm)(\?|$)/i.test(u);
const usable = (v: Video) => clip(v.link) || !!(v.upload?.done && v.upload.id);

export function Modal({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null); useEffect(() => { const e = box.current!; if (!e.open) e.showModal(); return () => e.close(); }, []);
  return <dialog ref={box} className="ds-modal" aria-label={title} onCancel={e => { e.preventDefault(); onClose(); }} onClick={e => { if (e.target === box.current) onClose(); }}><div className="ds-modal-in"><header><h2>{title}</h2><button className="icon-btn" aria-label={"Close " + title} onClick={onClose}><Icon n="close" /></button></header>{children}</div></dialog>;
}
export function PicturePicker({ videos, onPick, onClose }: { videos?: Video[]; onPick: (asset: string, pic: Pic) => void; onClose: () => void }) {
  const [src, setSrc] = useState<Source | null>(null), [lab, setLab] = useState(false), [say, setSay] = useState(""), [busy, setBusy] = useState(false), [old, setOld] = useState<{ id: string; name: string; url: string }[]>([]), [vids, setVids] = useState<Video[] | null>(videos || null);
  const file = useRef<HTMLInputElement>(null), urls = useRef<string[]>([]), open = useRef(true);
  // Closed, or already handed one over: a picture that turns up late must not change the design.
  const give = (id: string, pic: Pic) => { if (open.current) { open.current = false; onPick(id, pic); } };
  useEffect(() => { let live = true; open.current = true; void listAssets().then(l => { if (!live) return; setOld(l.filter(a => a.type.startsWith("image/")).slice(0, 12).map(a => { const url = URL.createObjectURL(a.blob); urls.current.push(url); return { id: a.id, name: a.name, url }; })); }, () => {}); return () => { live = open.current = false; urls.current.forEach(URL.revokeObjectURL); }; }, []);
  useEffect(() => { if (lab && !vids) loadVideos().then(setVids, () => { setSay("Your videos didn't load. Check your connection and try again."); setLab(false); }); }, [lab]);
  async function take(f: File) { setBusy(true); setSay(""); try { const { asset, pic } = await keepPicture(f); give(asset.id, pic); } catch (e) { setSay(plainError(e)); } setBusy(false); }
  function picked(f?: File) { if (!f) return; setSay(""); if (f.type.startsWith("video/") || /\.(mov|mp4|m4v|webm)$/i.test(f.name)) { const url = URL.createObjectURL(f); urls.current.push(url); setSrc({ name: f.name.replace(/\.\w+$/, ""), url, own: true }); } else void take(f); }
  async function fromLab(v: Video) { setSay(""); setBusy(true); try { setSrc({ name: v.title || "Video", url: clip(v.link) ? v.link! : await loadSourceUrl(v.upload!.id!), own: false }); } catch { setSay("That video couldn't be opened. Try again in a moment."); } setBusy(false); }
  const list = (vids || []).filter(usable);
  return <Modal title={src ? "Pick a frame" : lab ? "Your videos" : "Picture"} onClose={onClose}>
    {say ? <p className="say bad" role="alert">{say}</p> : null}
    {src ? <Frames src={src} busy={busy} onTake={f => void take(f)} onBack={() => setSrc(null)} fail={setSay} /> : lab ? <>
      <button className="link" onClick={() => setLab(false)}><Icon n="back" size={18} />Back</button>
      {!vids ? <p className="meta">Loading…</p> : !list.length ? <p className="empty">No finished or uploaded videos yet.</p> : <ul className="ds-videos">{list.map(v => <li key={v.id}><button disabled={busy} onClick={() => void fromLab(v)}><Icon n="video" /><span><b>{v.title || "Untitled"}</b><small>{clip(v.link) ? "Finished video" : "Your footage"}</small></span><Icon n="right" size={18} /></button></li>)}</ul>}
    </> : <>
      <div className="ds-sources"><button onClick={() => file.current?.click()} disabled={busy}><Icon n="image" /><b>{busy ? "Adding…" : "From this device"}</b><small>A photo, or a video to take a frame from</small></button>
        <button onClick={() => setLab(true)}><Icon n="video" /><b>From a Lab video</b><small>A real frame from your footage</small></button></div>
      <input ref={file} type="file" hidden accept="image/*,video/*,.mov,.mp4" onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; picked(f); }} />
      {old.length ? <><p className="label">Already on this device</p><ul className="ds-old">{old.map(o => <li key={o.id}><button aria-label={"Use " + o.name} onClick={() => void loadPic(o.id).then(p => p ? give(o.id, p) : setSay("This device can't read that picture."), e => setSay(plainError(e)))}><img src={o.url} alt="" loading="lazy" /></button></li>)}</ul></> : null}
      <p className="meta">Pictures stay on this device. Nothing is uploaded.</p></>}
  </Modal>;
}
function Frames({ src, busy, onTake, onBack, fail }: { src: Source; busy: boolean; onTake: (f: File) => void; onBack: () => void; fail: (m: string) => void }) {
  const v = useRef<HTMLVideoElement>(null), want = useRef(-1), [len, setLen] = useState(0), [t, setT] = useState(0), [ready, setReady] = useState(false);
  const go = (s: number) => { const e = v.current; if (!e || !len) return; const to = Math.min(Math.max(0, s), Math.max(0, len - 0.05)); setT(to); setReady(false); want.current = to; e.currentTime = to; };
  // Some hosts only play from the start. Show the time the picture is really from, and say so.
  const landed = () => { const e = v.current; if (!e || want.current < 0) return; if (Math.abs(e.currentTime - want.current) > 0.3) { setT(e.currentTime); fail("This video's host doesn't allow skipping, so only the start can be used. For another frame, save the video to your phone and pick it under From this device."); } setReady(true); };
  const bad = () => { fail(src.own ? "This device can't open that video. Try an MP4 or MOV." : "No frame could be copied from that video. Its host may not allow it, or this browser can't play the file. Save the video to your phone, then pick it under From this device."); onBack(); };
  async function use() { try { onTake(await frameOf(v.current!, `${src.name.slice(0, 40)} ${t.toFixed(1)}s.jpg`)); } catch (e) { fail(plainError(e)); } }
  return <div className="ds-frames"><button className="link" onClick={onBack}><Icon n="back" size={18} />Back</button>
    <video ref={v} src={src.url} muted playsInline preload="auto" crossOrigin="anonymous" aria-label={"Frame from " + src.name} onError={bad} onSeeked={landed}
      onLoadedMetadata={e => { const el = e.currentTarget; if (!el.videoWidth) return bad(); const set = () => { const n = Number.isFinite(el.duration) ? el.duration : 0; if (n) { setLen(n); const s = Math.min(1, n / 3); setT(s); want.current = s; el.currentTime = s; } }; if (Number.isFinite(el.duration)) set(); else { el.ondurationchange = () => { if (Number.isFinite(el.duration)) { el.ondurationchange = null; set(); } }; el.currentTime = 1e7; } }} />
    <label className="ds-slide"><span>Time</span><input type="range" min={0} max={Math.max(0.1, len)} step={0.01} value={t} disabled={!len} onChange={e => go(+e.target.value)} /><output>{t.toFixed(1)}s</output></label>
    <div className="ds-trio"><button className="btn ghost" aria-label="Back a little" disabled={!len} onClick={() => go(t - 0.1)}><Icon n="left" size={20} /></button><button className="btn" disabled={!ready || busy} onClick={() => void use()}>{busy ? "Adding…" : "Use this frame"}</button><button className="btn ghost" aria-label="Forward a little" disabled={!len} onClick={() => go(t + 0.1)}><Icon n="right" size={20} /></button></div>
  </div>;
}
