import { Icon } from "./icons";
import { useEffect, useRef, useState } from "react";
import { typeOf } from "../lib/library.ts";
import type { Video } from "../lib/labDocs";
import { keepWords, keptWords, useWords } from "../lib/words";
import { clipOrder, isClip, isSong, loadScripts, mb, titleFromFile, unfinished, uploadAndDirect, VIDEOS, type Script, type Wants } from "../lib/upload";
import { keepAwake } from "../lib/awake";

// Upload in the Studio (owner, 2026-12-19): pick clips, the AI edits. Saves exactly what the classic
// upload panel saves (see lib/upload.ts); script and song are optional, like the classic panel.
// `into`: opened from a project that waits for footage. Its own title and script go along, because the upload finds the card by them.
export function Upload({ onBack, onDone, music = false, into = null }: { music?: boolean; into?: Video | null; onBack: () => void; onDone: (videoId: string) => Promise<boolean> }) {
  const [files, setFiles] = useState<File[]>([]);
  const [preview, setPreview] = useState<File | null>(null);
  const player = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = player.current;
    if (!preview || !video) return;
    const url = URL.createObjectURL(preview);
    video.src = url;
    return () => {
      video.pause();
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
    };
  }, [preview]);

  function arrange(next: File[]) {
    setFiles(next);
    if (preview && !next.includes(preview)) setPreview(null);
    if (!mine && title === autoTitle) {
      const name = next.length ? titleFromFile(next[0]) : "";
      setTitle(name);
      setAutoTitle(name);
    }
    setSay("");
  }
  function move(i: number, step: number) {
    setMineOrder(true); // moving a clip by hand asks for that order; the box can still be unticked
    const next = files.slice();
    const j = i + step;
    [next[i], next[j]] = [next[j], next[i]];
    arrange(next);
  }
  const card = into as (Video & { scriptId?: string; songTitle?: string; lyrics?: string }) | null, [mine, setMine] = useState(card), key = mine ? "upload." + mine.id : "upload";
  const [title, setTitle] = useState(() => card ? String(card.title || "") : keptWords("upload.title"));
  const [autoTitle, setAutoTitle] = useState("");
  const [scripts, setScripts] = useState<Script[] | null>(null);
  const [scriptId, setScriptId] = useState(String(card?.scriptId || ""));
  const [songTitle, setSongTitle] = useWords(key + ".song", card?.songTitle);
  const [lyrics, setLyrics] = useWords(key + ".lyrics", card?.lyrics);
  const [song, setSong] = useState(music || !!songTitle || !!lyrics || (!!card && typeOf(card) === "music"));
  const [old, setOld] = useState(!card && !!(title || songTitle || lyrics)); // words from last time
  const [songFile, setSongFile] = useState<File | null>(null);
  const [seconds, setSeconds] = useState<0 | 30 | 60 | 90>(0), [whole, setWhole] = useState(true), [bar, setBar] = useState(false), [mineOrder, setMineOrder] = useState(false);
  const wants: Wants = { ...(seconds ? { seconds } : {}), framing: whole ? "whole" : "fill", timeline: bar, ...(mineOrder ? { order: "mine" as const } : {}) };
  const songInput = useRef<HTMLInputElement>(null);
  const [say, setSay] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<{ id: string; title: string; analyzed: boolean } | null>(null);
  const [opening, setOpening] = useState(false), [sent, setSent] = useState(false);
  const [openError, setOpenError] = useState(false);
  async function openSaved() {
    if (!saved || opening) return;
    setOpening(true); setOpenError(false);
    try {
      if (!await onDone(saved.id)) setOpenError(true);
    } catch { setOpenError(true); }
    finally { setOpening(false); }
  }
  /** The project it came from is read again once anything was sent: the copy in hand still waits for footage. */
  async function back() {
    if (!into || !sent) { onBack(); return; }
    setOpening(true); setOpenError(false);
    if (!await onDone(into.id).catch(() => false)) { setOpenError(true); if (!saved) setSay("The project didn’t load. Check your connection and try again."); }
    setOpening(false);
  }
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { loadScripts().then(setScripts, () => setScripts([])); }, []);
  useEffect(() => {
    if (!busy) return;
    const stay = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", stay);
    return () => window.removeEventListener("beforeunload", stay);
  }, [busy]);

  function pick(list: FileList | null) {
    if (!list?.length) return;
    const filmed = clipOrder(list), before = unfinished(filmed), picked = before || filmed;
    if (picked.some(f => !isClip(f))) { setSay("Choose video files only. Your selection is unchanged."); return; }
    setPreview(null); setFiles(picked); setSaved(null);
    setSay(before ? "Part of these clips was sent already. Keep the title and the order, and Upload picks up where it stopped." : "");
    if (list && list.length > 10) setSay("Up to 10 clips per video. The first 10 you filmed are used.");
    const t = picked[0] ? titleFromFile(picked[0]) : "";
    if (!mine && (!title || title === autoTitle)) { setTitle(t); setAutoTitle(t); }
  }

  // On a computer, clips can be dropped anywhere on this screen. A file dropped while busy is ignored, never opened by the browser.
  const [over, setOver] = useState(false), drop = useRef<(l: FileList) => void>(() => {}), refuse = useRef(() => {});
  refuse.current = () => { if (!busy && !opening && !saved) setSay("Drop video files only, not folders. Your selection is unchanged."); };
  drop.current = l => { if (busy || opening || saved) return; if (files.length) append(l); else pick(l); };
  useEffect(() => {
    const has = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");
    const move = (e: DragEvent) => { if (has(e)) { e.preventDefault(); setOver(true); } };
    const out = (e: DragEvent) => { if (!e.relatedTarget) setOver(false); };
    const land = (e: DragEvent) => { if (!has(e)) return; e.preventDefault(); setOver(false); const d = e.dataTransfer!; if (!d.files.length) return;
      // Unlike the picker, a drop can hold folders and any kind of file.
      const odd = [...d.items].some(i => i.webkitGetAsEntry?.()?.isDirectory) || [...d.files].some(f => !/^video\//.test(f.type) && !/\.(mov|mp4|m4v)$/i.test(f.name));
      if (odd) refuse.current(); else drop.current(d.files); };
    addEventListener("dragover", move); addEventListener("dragleave", out); addEventListener("drop", land);
    return () => { removeEventListener("dragover", move); removeEventListener("dragleave", out); removeEventListener("drop", land); };
  }, []);

  function append(list: FileList | null) {
    if (!list?.length) return;
    if (files.length + list.length > 10) { setSay("Choose up to " + (10 - files.length) + " more clips. Your selection is unchanged."); return; }
    const added = clipOrder(list);
    if (added.some(f => !isClip(f))) { setSay("Choose video files only. Your selection is unchanged."); return; }
    arrange([...files, ...added]);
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
    setPreview(null); setBusy(true);
    const rest = keepAwake();
    try {
      const out = await uploadAndDirect({ files, manualOrder: true, title, scriptId, songTitle: song ? songTitle : "", lyrics: song ? lyrics : "", song: song ? songFile : null, ...(song ? {} : { wants }) }, setSay);
      setSaved({ id: out.videoId, title: title.trim() || files[0].name, analyzed: out.analyzed });
      setMine(null); setSent(true); setOld(false); keepWords("upload.title", "");
      setFiles([]); setTitle(""); setAutoTitle(""); setScriptId(""); setSongTitle(""); setLyrics(""); setSong(false); setSongFile(null);
      if (input.current) input.current.value = "";
      if (songInput.current) songInput.current.value = "";
    } catch (err) {
      setSay(`The upload did not finish: ${String((err as Error)?.message || err).slice(0, 160)} Tap Upload to pick up where it stopped. If this page closed, pick the same clips first.`);
    }
    rest();
    setBusy(false);
  }

  if (saved) return <section className="upload saved-edit">
    <button className="link back" disabled={opening} onClick={back}><Icon n="left" size={20} />Back</button>
    <div className="receipt">
      <span className="tag ok">Upload saved</span>
      <h2>{saved.title}</h2>
      <p role="status">{saved.analyzed ? say : "Your footage is saved. Open the project to retry AI Director without uploading again."}</p>
      {!saved.analyzed && say ? <details><summary>Analysis details</summary><p className="meta">{say}</p></details> : null}
      {openError ? <p className="warn" role="alert">The project didn’t load, but your upload is saved. Check your connection and try again.</p> : null}
      <button className="btn primary wide" disabled={opening} onClick={openSaved}>
        {opening ? "Opening…" : openError ? "Try opening again" : "Open project"}
      </button>
      <button className="btn ghost wide" disabled={opening} onClick={() => { setSaved(null); setOpenError(false); setSay(""); window.scrollTo(0, 0); }}>Start another edit</button>
    </div>
  </section>;

  const percent = busy ? say.match(/^Uploading .*?(\d+)% of /)?.[1] : undefined;
  const total = files.reduce((t, f) => t + f.size, 0);
  return (
    <section className={over ? "upload over" : "upload"}>
      <button className="link back" onClick={back} disabled={busy || opening}><Icon n="left" size={20} />Back</button>
      <h2>{song ? "New music video" : "New edit"}</h2>
      <p className="meta">Up to 10 clips. The AI Director makes one finished video. Other styles are there if you ask.</p>
      <form onSubmit={go} className={files.length ? "has-clips" : ""}>
        <label className="pickbox">
          <input ref={input} type="file" accept={song ? "video/*,.mov,.mp4,.m4v" : VIDEOS} multiple disabled={busy} onChange={e => pick(e.target.files)} />
          <span className="btn wide">{files.length ? "Replace clips" : "Pick clips from your device"}</span>
          {busy ? null : <span className="drop-hint" aria-hidden="true">{over ? "Let go to add them" : "or drop them anywhere on this page"}</span>}
        </label>
        {files.length > 0 && files.length < 10 && !busy ? <label className="pickbox append">
          <input type="file" aria-label="Add clips" accept={song ? "video/*,.mov,.mp4,.m4v" : VIDEOS} multiple onChange={e => { append(e.target.files); e.target.value = ""; }} />
          <span className="btn wide">＋ Add clips · {files.length}/10</span>
        </label> : null}
        {files.length > 0 && (
          <p className="meta">{files.length > 1 ? `${files.length} clips, ${mb(total)}. ${song && songFile ? "They're lined up with the song." : mineOrder || song ? "They’ll play in the order below." : "The AI places each clip where it fits best."}` : `${files[0].name}, ${mb(total)}`}</p>
        )}
        {files.length > 0 && !busy && (
          <div className="clipQueue">
            {files.map((file, i) => (
              <div key={i}>
                <button type="button" disabled={!isClip(file)} aria-pressed={preview === file}
                  onClick={() => setPreview(preview === file ? null : file)}>
                  {i + 1}. {preview === file ? "Close" : "Preview"} · {file.name}
                </button>
                {!(song && songFile) && files.length > 1 && <>
                  <button type="button" disabled={!i} aria-label={`Move clip ${i + 1} earlier`} onClick={() => move(i, -1)}>↑</button>
                  <button type="button" disabled={i === files.length - 1} aria-label={`Move clip ${i + 1} later`} onClick={() => move(i, 1)}>↓</button>
                </>}
                <button type="button" aria-label={`Remove clip ${i + 1}`} onClick={() => {
                  arrange(files.filter((_, n) => n !== i));
                  if (input.current) input.current.value = "";
                }}>×</button>
              </div>
            ))}
            {preview && <video ref={player} aria-label={preview.name} controls playsInline preload="metadata" />}
            {files.length > 1 && !(song && songFile) &&
              <button type="button" onClick={() => arrange(clipOrder(files))}>Restore filming order</button>}
          </div>
        )}
        {mine ? <p className="say" role="status">This footage goes to <b>{mine.title || "this project"}</b>.</p> : <>
        {old ? <p className="meta">Your words from last time are filled in. <button type="button" className="link" disabled={busy} onClick={() => { setTitle(""); keepWords("upload.title", ""); setSongTitle(""); setLyrics(""); setSong(music); setOld(false); }}>Clear them</button></p> : null}
        <label className="field">What's it about?
          <input value={title} maxLength={90} disabled={busy} onChange={e => { setTitle(e.target.value); keepWords("upload.title", e.target.value); }} placeholder="Your credit is your street rep" />
        </label>
        <label className="field"><span>Which script is this? <span className="meta">(optional)</span></span>
          <select value={scriptId} disabled={busy || !scripts} onChange={e => pickScript(e.target.value)}>
            <option value="">No script, I freestyled it</option>
            {(scripts || []).map(s => <option key={s.id} value={s.id}>{String(s.title || "Untitled script").slice(0, 60)}</option>)}
          </select>
        </label></>}
        {!song ? <fieldset className="edit-wants" disabled={busy}>
          <legend>Length</legend>
          <div className="lengths" role="group" aria-label="Length">{([0, 30, 60, 90] as const).map(n =>
            <button key={n} type="button" aria-pressed={seconds === n} onClick={() => { setSeconds(n); setBar(n > 0); }}>{n ? n + " sec" : "Full"}</button>)}</div>
          {seconds ? <p className="meta">The AI keeps the best moments.</p> : null}
          <label><input type="checkbox" checked={whole} onChange={e => setWhole(e.target.checked)} />Keep my framing, no zoom</label>
          <label><input type="checkbox" checked={bar} onChange={e => setBar(e.target.checked)} />Story timeline with chapter names</label>
          {files.length > 1 ? <label><input type="checkbox" checked={mineOrder} onChange={e => setMineOrder(e.target.checked)} />Play my clips in this order</label> : null}
        </fieldset> : null}
        {!song ? <button type="button" className="link" disabled={busy} onClick={() => setSong(true)}>+ Music video: add the song</button> : (
          <div className="song">
            <label className="pickbox">
              <input ref={songInput} type="file" accept="audio/*,.mp3,.m4a,.wav,.aac" disabled={busy} onChange={e => {
                const f = e.target.files?.[0] || null;
                if (f && !isSong(f)) { setSay("The song must be an .mp3, .m4a, .wav or .aac file."); setSongFile(null); return; }
                setSongFile(f); setSay("");
                if (f && !songTitle) setSongTitle(titleFromFile(f));
              }} />
              <span className="btn wide">{songFile ? `Song: ${songFile.name}` : "Pick the song file (optional)"}</span>
            </label>
            {songFile && <p className="meta">Takes filmed with the song playing stay in sync. Other clips become B-roll.</p>}
            <label className="field">Song title<input value={songTitle} maxLength={90} disabled={busy} onChange={e => setSongTitle(e.target.value)} /></label>
            <label className="field"><span>Lyrics <span className="meta">(the captions use these exact words)</span></span>
              <textarea rows={4} value={lyrics} maxLength={6000} disabled={busy} onChange={e => setLyrics(e.target.value)} />
            </label>
          </div>
        )}
        <button className="btn primary wide" type="submit" disabled={busy || !files.length}>{busy ? "Working… keep this screen open" : "Upload and let the AI edit"}</button>
      </form>
      {busy ? <progress className="transfer" aria-label="Upload progress" max={100} value={percent === undefined ? undefined : Number(percent)} /> : null}
      {say && <p className="say" role="status">{say}</p>}
    </section>
  );
}
