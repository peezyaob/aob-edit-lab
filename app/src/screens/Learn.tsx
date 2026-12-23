import { useEffect, useRef, useState } from "react";
import { clearTray, loadLearned, loadTray, readIt, removeLearned, saveLessons } from "../lib/learn";
import { LR_NAMES, PLATFORM, countLine, fromTray, lrBody, lrTitle, type LearnResult, type Learned } from "../lib/learnModel";

// "Learn from this" at the top of the Plan tab, moved from the classic page (index.html #learn, lrWire,
// renderLearnResult, lrSave, lrUndo, renderLearned). Nothing is saved until Add.

export function Learn() {
  const [url, setUrl] = useState(""), [text, setText] = useState(""), [want, setWant] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const fileIn = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(""), [say, setSay] = useState("");
  const [result, setResult] = useState<LearnResult | null>(null);
  const [off, setOff] = useState<Record<number, true>>({});
  const [past, setPast] = useState<Learned[]>([]);
  const [arm, setArm] = useState("");
  const gone = useRef<Record<string, true>>({});
  const out = useRef<HTMLDivElement>(null);

  async function refresh(useTray: boolean) {
    try { setPast(await loadLearned()); } catch { /* the list is optional */ }
    if (useTray) {
      try {
        const w = fromTray(await loadTray(), gone.current);
        if (w) setResult(cur => cur || { ...w, qid: w.id });
      } catch { /* no tray */ }
    }
  }
  useEffect(() => { void refresh(true); }, []);
  useEffect(() => { if (!arm) return; const t = setTimeout(() => setArm(""), 6000); return () => clearTimeout(t); }, [arm]);

  async function read(e: React.FormEvent) {
    e.preventDefault(); if (busy) return;
    if (!url.trim() && !text.trim() && !files.length) { setSay("Add a link, a screen recording, screenshots or some text first."); return; }
    setBusy("Reading it. This takes about a minute."); setSay("");
    try {
      const r = await readIt({ url: url.trim(), text: text.trim(), want: want.trim(), files }, setBusy);
      setResult({ ...r, items: Array.isArray(r.items) ? r.items : [] }); setOff({});
      setUrl(""); setText(""); setWant(""); setFiles([]); if (fileIn.current) fileIn.current.value = "";
      setTimeout(() => out.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    } catch (err) { setSay(String((err as Error)?.message || "Could not read it. Try a screen recording instead.")); }
    setBusy("");
  }

  function done() {
    if (result?.qid) { gone.current[result.qid] = true; void clearTray(result.qid).catch(() => {}); }
    setResult(null); setOff({});
  }

  async function add() {
    if (!result || busy) return;
    const pick = result.items.filter((_, i) => !off[i]);
    if (!pick.length) { setSay("Tick at least one lesson."); return; }
    setBusy("Adding to your Lab."); setSay("");
    try {
      const n = await saveLessons(result, pick);
      if (result.qid) gone.current[result.qid] = true;
      setResult(null); setOff({});
      setSay(`Added ${n} lesson${n === 1 ? "" : "s"}. Your team uses them from the next script and edit.`);
      void refresh(false);
    } catch { setSay("Some of it did not save. Check your connection and try again."); }
    setBusy("");
  }

  async function undo(e: Learned) {
    if (busy) return;
    if (arm !== e.id) { setArm(e.id); return; }
    setArm(""); setBusy("Removing."); setSay("");
    try { await removeLearned(e); setSay("Removed."); void refresh(false); }
    catch { setSay("That did not fully remove. Try again."); }
    setBusy("");
  }

  const r = result, groups: Record<string, number[]> = {};
  r?.items.forEach((it, i) => { (groups[it.target] = groups[it.target] || []).push(i); });
  const rf = r?.readFrom;

  return <details className="box-s learn" open>
    <summary><h2>Learn from this</h2></summary>
    <p className="meta">Send a post, Reel, YouTube video or tutorial you want your system to learn from: hook lists, CapCut or editing tips, script and storytelling, marketing and Instagram growth, carousels, filming tips, or a video whose look you want copied. It reads it, sorts every lesson into the right place, and you tap Add.</p>
    <form className="lr-form" onSubmit={read}>
      <label>Link (Instagram, TikTok, YouTube or any page)<input type="url" inputMode="url" placeholder="https://www.instagram.com/reel/..." value={url} onChange={e => setUrl(e.target.value)} /></label>
      <label>Or a screen recording or screenshots<span className="lr-files"><input ref={fileIn} type="file" accept="video/*,image/*" multiple onChange={e => setFiles(Array.from(e.target.files || []))} /><span className="btn ghost" aria-hidden="true">{files.length > 1 ? `${files.length} files picked` : files[0]?.name || "Choose files"}</span></span></label>
      <label>Paste the caption or text (optional)<textarea rows={3} maxLength={14000} placeholder="Paste the caption, the list or the slide text" value={text} onChange={e => setText(e.target.value)} /></label>
      <label>What do you want from it (optional)<input maxLength={400} placeholder="Copy the editing style, or just the hooks" value={want} onChange={e => setWant(e.target.value)} /></label>
      <button className="btn primary wide" type="submit" disabled={!!busy}>{busy || "Read it"}</button>
    </form>
    {say ? <p className="say" role="status">{say}</p> : null}

    <div ref={out}>{r ? <div className="lr-out">
      <p><b>{r.kind ? r.kind + ". " : ""}</b>{r.summary || ""}</p>
      {rf?.platform ? <p className="meta">Read from {PLATFORM[rf.platform] || rf.platform}: the caption{rf.transcript ? ", everything said in the video" : ""}{rf.images ? " and " + rf.images + " stills" : ""}.{rf.transcript ? "" : " No spoken words came back, so paste them if it's a talking tutorial."}{rf.note ? " " + rf.note : ""}</p> : null}
      {rf?.blocked ? <p className="meta">{rf.note || "The link was blocked."} Add a screen recording or screenshots next time to get everything.</p> : null}
      {!r.items.length ? <>
        <p>Nothing new to add. It's already in your Lab, or the post had no lesson I could use.</p>
        <button className="btn ghost" onClick={done}>OK</button>
      </> : <>
        <p className="meta">{r.items.length} lesson{r.items.length === 1 ? "" : "s"} found. Untick anything you don't want.</p>
        {Object.keys(groups).map(t => <div className="lr-group" key={t}>
          <p><b>{LR_NAMES[t] || t}</b><span className="meta">  Goes to {r.items[groups[t][0]].who || "your team"}</span></p>
          {groups[t].map(i => { const it = r.items[i]; return <label className="lr-item" key={i}>
            <input type="checkbox" checked={!off[i]} onChange={e => setOff(o => { const n = { ...o }; if (e.target.checked) delete n[i]; else n[i] = true; return n; })} />
            <span><b>{lrTitle(it)}</b>{lrBody(it).slice(0, 6).map((x, k) => <span className="meta" key={k}>{x}</span>)}</span>
          </label>; })}
        </div>)}
        {r.skipped?.length ? <p className="meta">Left out: {r.skipped.join(" ")}</p> : null}
        <div className="actions">
          <button className="btn primary" disabled={!!busy} onClick={() => void add()}>Add to my Lab</button>
          <button className="btn ghost" disabled={!!busy} onClick={done}>Skip</button>
        </div>
      </>}
    </div> : null}</div>

    <details className="lr-past">
      <summary>What your Lab has learned {past.length ? "(" + past.length + ")" : ""}</summary>
      {!past.length ? <p className="meta">Nothing yet. Send your first post above.</p> :
        past.slice().sort((a, b) => String(b.at).localeCompare(String(a.at))).map(e => <div className="lr-group" key={e.id}>
          <b>{String(e.source || "A post you sent")}</b>
          <span className="meta">{String(e.at || "").slice(0, 10)}. {countLine(e)}</span>
          {e.summary ? <span className="meta">{String(e.summary)}</span> : null}
          {e.link && /^https?:\/\//.test(e.link) ? <a className="link" href={e.link} target="_blank" rel="noopener">Open the original</a> : null}
          <button className="btn ghost" disabled={!!busy} onClick={() => void undo(e)}>{arm === e.id ? "Tap again to remove it" : "Remove what this added"}</button>
        </div>)}
    </details>
  </details>;
}
