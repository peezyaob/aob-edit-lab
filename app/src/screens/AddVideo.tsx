import { useEffect, useState } from "react";
import type { Video } from "../lib/labDocs";
import { addDoc, loadCollection } from "../lib/studioDocs";
import { layouts, type Style } from "../lib/videoCard";

// The classic "Add a video" form (index.html #add): makes the card first, with a 4-character code
// he types in the Drop Box note. Same write: adds a `videos` document with
// {title, kind, source, stage: "dropped", turn: "editor", color, layout, code, draftFirst, notes: [], createdAt, updatedAt}.
const newCode = () => { const a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; let o = ""; for (let i = 0; i < 4; i++) o += a.charAt(Math.floor(Math.random() * a.length)); return o; };

export function AddVideo({ onAdded }: { onAdded: (v: Video) => void }) {
  const [styles, setStyles] = useState<Style[]>([]);
  const [title, setTitle] = useState(""), [kind, setKind] = useState("straight"), [source, setSource] = useState("aob");
  const [color, setColor] = useState("original"), [layout, setLayout] = useState("full");
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState("");
  useEffect(() => { loadCollection("styles").then(x => setStyles(x as Style[]), () => setStyles([])); }, []);
  async function add(e: React.FormEvent) {
    e.preventDefault();
    const t = title.trim(); if (!t) return;
    setBusy(true); setMsg("");
    const now = new Date().toISOString();
    const data = { title: t, kind, source, stage: "dropped", turn: "editor", color, layout: layout || "full", code: newCode(), draftFirst: source !== "personal", notes: [], createdAt: now, updatedAt: now };
    try { const id = await addDoc("videos", data); setTitle(""); onAdded({ ...data, id } as Video); }
    catch { setMsg("That video did not save. Check your connection and try again."); }
    finally { setBusy(false); }
  }
  return <details className="opt addvid">
    <summary>Add a video card first (Drop Box)</summary>
    <p className="meta">Add the card first. You get a short code to type in the Drop Box note, so the editor ties your clip to these choices.</p>
    <form className="field" onSubmit={add}>
      <label className="field">What is it about?<input maxLength={90} required placeholder="Why your dispute got denied" autoComplete="off" value={title} onChange={e => setTitle(e.target.value)} /></label>
      <label className="field">What kind of video?<select value={kind} onChange={e => setKind(e.target.value)}>
        <option value="straight">Straight talk</option><option value="yap">Yap</option><option value="storytime">Storytime</option></select></label>
      <label className="field">Who is it for?<select value={source} onChange={e => setSource(e.target.value)}>
        <option value="aob">AOB, edit and queue it</option><option value="personal">Personal, edit only and never post</option></select></label>
      <label className="field">Color<select value={color} onChange={e => setColor(e.target.value)}>
        <option value="original">Original phone color</option><option value="grade">Light grade</option></select></label>
      <label className="field">Style<select value={layout} onChange={e => setLayout(e.target.value)}>
        {layouts(styles).map(l => <option key={l[0]} value={l[0]}>{l[1]}</option>)}</select></label>
      {msg ? <p className="warn" role="alert">{msg}</p> : null}
      <button className="btn" type="submit" disabled={busy}>Add to the Lab</button>
    </form>
  </details>;
}
