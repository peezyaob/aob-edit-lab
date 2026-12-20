import { useRef, useState, type RefObject } from "react";

type Note = { id: number; seconds: number; text: string };

function timecode(seconds: number) {
  const tenths = Math.floor(seconds * 10);
  return Math.floor(tenths / 600) + ":" + String(Math.floor(tenths / 10) % 60).padStart(2, "0") + "." + tenths % 10;
}

export function CutNotes({ player, cutId, name }: {
  player: RefObject<HTMLVideoElement>; cutId: string; name: string;
}) {
  const [notes, setNotes] = useState<Record<string, Note[]>>({});
  const [draft, setDraft] = useState<{ cut: string; seconds: number; text: string } | null>(null);
  const [message, setMessage] = useState("");
  const nextId = useRef(0);
  const current = notes[cutId] || [];
  const editing = draft?.cut === cutId ? draft : null;

  function pin() {
    const el = player.current;
    if (!el || el.readyState < 1) { setMessage("Wait for the cut to load."); return; }
    el.pause(); setDraft({ cut: cutId, seconds: el.currentTime, text: "" }); setMessage("");
  }
  async function copy() {
    const text = [name, ...current.map(n => timecode(n.seconds) + "  " + n.text)].join("\n");
    try { await navigator.clipboard.writeText(text); setMessage("Notes copied."); }
    catch { setMessage("Select the notes below to copy them manually."); }
  }
  return <details className="transcript-review cut-notes">
    <summary>Timestamped notes · {name} ({current.length})</summary>
    <p className="meta">These notes stay in this project view. Copy them before leaving.</p>
    {!editing && <button className="link" onClick={pin}>Pin a note to the first player</button>}
    {editing && <form onSubmit={e => {
      e.preventDefault();
      const text = editing.text.trim(); if (!text) return;
      const note = { id: ++nextId.current, seconds: editing.seconds, text };
      setNotes(all => ({ ...all, [cutId]: [...(all[cutId] || []), note].sort((a,b) => a.seconds-b.seconds) }));
      setDraft(null); setMessage("Note added.");
    }}>
      <label>Note at {timecode(editing.seconds)}<textarea autoFocus required maxLength={600} value={editing.text}
        onChange={e => setDraft({ ...editing, text: e.target.value })} /></label>
      <button className="btn" disabled={!editing.text.trim()}>Add note</button>
      <button className="link" type="button" onClick={() => setDraft(null)}>Cancel</button>
    </form>}
    <ol>{current.map(n => <li key={n.id}><button onClick={() => {
      if (player.current && player.current.readyState >= 1) { player.current.pause(); player.current.currentTime = n.seconds; }
    }}><span>{timecode(n.seconds)}</span>{n.text}</button>
      <button className="link" aria-label={"Remove note at " + timecode(n.seconds)} onClick={() =>
        setNotes(all => ({ ...all, [cutId]: (all[cutId] || []).filter(item => item.id !== n.id) }))}>Remove</button>
    </li>)}</ol>
    {current.length > 0 && <button className="link" onClick={copy}>Copy notes for this cut</button>}
    <p className="meta" role="status">{message}</p>
  </details>;
}
