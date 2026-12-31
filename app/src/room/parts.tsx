import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { MODES, type ModeId } from "./modes";
import { addPost, type Post } from "./posts";
import { short, wants } from "./pillars";
import { Mic } from "./speech";
import type { Lab } from "./Room";

const PATHS: Record<string, string> = { home: "M4 11l8-7 8 7v9h-5v-6H9v6H4z", calendar: "M4 6h16v14H4zM4 10h16M8 3v5M16 3v5", edit: "M4 5h16v14H4zM8 5v14M16 5v14M4 12h16",
  lock: "M7 11V8a5 5 0 0110 0v3M5 11h14v9H5z", back: "M15 5l-7 7 7 7", next: "M9 5l7 7-7 7",
  mic: "M9 5a3 3 0 016 0v6a3 3 0 01-6 0zM5 11a7 7 0 0014 0M12 18v3", stop: "M7 7h10v10H7z", talk: "M4 5h16v11H11l-5 4v-4H4z", brain: "M4 5a3 3 0 013-1h5v16H7a3 3 0 01-3-1zM12 4h5a3 3 0 013 1v14a3 3 0 01-3 1h-5" };
export const Icon = ({ name }: { name: string }) => <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>;
const DRAWN: Record<ModeId, string> = { cinematic: "M4 8h16v11H4zM4 8l3-4 3 4M10 8l3-4 3 4M16 8l3-4", yap: "M12 4a3 3 0 0 1 3 3v4a3 3 0 0 1-6 0V7a3 3 0 0 1 3-3M6 11a6 6 0 0 0 12 0M12 17v3", music: "M9 18a2.5 2.5 0 1 1-2.5-2.5H9zM9 17V6l10-2v11M19 16a2.5 2.5 0 1 1-2.5-2.5H19z" };
/** Stands in until a video has a picture of its own. */
export const Still = ({ mode }: { mode: ModeId }) => <span className="film-blank" aria-hidden="true"><svg viewBox="0 0 24 24"><path d={DRAWN[mode]} /></svg></span>;
export const Stage = ({ children, className = "" }: { children: ReactNode; className?: string }) =>
  <div className={"r-stage " + className}>{children}</div>;

export function ModeKeys({ value, pick, notes = false }: { value: ModeId | ""; pick: (m: ModeId) => void; notes?: boolean }) {
  return <div className="r-modes" role="group" aria-label="Mode">{MODES.map(m =>
    <button key={m.id} type="button" aria-pressed={value === m.id} onClick={() => pick(m.id)}><b>{m.name}</b>{notes ? <span>{m.note}</span> : null}</button>)}</div>;
}

/** What the video is about. Nothing shows until he has pillars. */
export const PillarKeys = ({ lab, value, pick }: { lab: Lab; value: string; pick: (id: string) => void }) => lab.pillars.length
  ? <div className="pair pillars" role="group" aria-label="What it's about">{lab.pillars.map(p => <button key={p.id} type="button" aria-pressed={value === p.id} onClick={() => pick(p.id)}>{p.title}</button>)}</div> : null;

/** Words not saved yet stay on this device until they are. */
export function useKept(key: string) {
  const [text, setText] = useState(() => { try { return localStorage.getItem(key) || ""; } catch { return ""; } });
  useEffect(() => { try { if (text) localStorage.setItem(key, text); else localStorage.removeItem(key); } catch { /* private mode */ } }, [key, text]);
  return [text, setText] as const;
}

/** A box that saves a moment after he stops, and keeps words on the device until they are saved. */
export function Words({ id, saved, name, hint, rows, save, lab, mic = true }: { id: string; saved: string; name: string; hint?: string; rows: number; save: (s: string) => Promise<boolean>; lab: Lab; mic?: boolean }) {
  const [draft, setDraft] = useKept("room.words." + id), [text, setText] = useState(draft || saved), was = useRef(saved), wait = useRef<ReturnType<typeof setTimeout>>(undefined), last = useRef<(() => void) | null>(null);
  useEffect(() => { if (saved !== was.current) { was.current = saved; if (!last.current) setText(saved); } }, [saved]);
  useEffect(() => () => { clearTimeout(wait.current); last.current?.(); }, []);
  function change(s: string) {
    setText(s); setDraft(s); clearTimeout(wait.current);
    last.current = () => { last.current = null; if (s.trim() === was.current) return setDraft(""); void save(s.trim()).then(ok => { if (ok && !last.current) { was.current = s.trim(); setDraft(""); } }); };
    wait.current = setTimeout(() => last.current?.(), 900);
  }
  return <div className="r-say"><textarea aria-label={name} rows={rows} maxLength={6000} value={text} placeholder={hint} onChange={e => change(e.target.value)} onBlur={() => { clearTimeout(wait.current); last.current?.(); }} />{mic ? <Mic value={text} set={change} tell={lab.tell} /> : null}</div>;
}

/** A new idea: one line and a mode. */
export const NAMELESS = "New video";
export function NewIdea({ lab, mode, setMode, button = "Save idea", done }: { lab: Lab; mode: ModeId; setMode?: (m: ModeId) => void; button?: string; done?: (p: Post) => void }) {
  const [text, setText] = useKept("room.idea"), [busy, setBusy] = useState(false), [pillar, setPillar] = useState("");
  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    // With no idea yet, a Cinematic or a Yap opens on its first step, where the Director offers some.
    const idea = text.trim() || (done && mode !== "music" ? NAMELESS : "");
    if (!idea) return lab.tell("Type the idea first.");
    // An idea in his own words needs one tap to say what it's about. With none, it is what the week is short on.
    const about = !wants(mode) ? "" : pillar || (text.trim() ? "" : short(lab.posts, lab.pillars, lab.today));
    if (wants(mode) && lab.pillars.length && !about) return lab.tell("Tap what it's about first.");
    setBusy(true);
    try { const p = await addPost(idea, mode, "", about); setText(""); setPillar(""); lab.add(p); if (done) done(p); else lab.tell(`Saved ${p.title}.`); }
    catch { lab.tell("That didn't save. Your words are still here, so try again."); }
    setBusy(false);
  }
  return <form className="idea" onSubmit={save}>
    <label htmlFor="new-idea">New idea</label>
    <div className="r-line"><input id="new-idea" value={text} maxLength={200} placeholder="Your idea" onChange={e => setText(e.target.value)} /><Mic value={text} set={s => setText(s.slice(0, 200))} tell={lab.tell} name="Say the idea" /><button className="gold" disabled={busy}>{button}</button></div>
    {setMode ? <ModeKeys value={mode} pick={setMode} /> : null}
    {wants(mode) ? <PillarKeys lab={lab} value={pillar} pick={id => setPillar(id === pillar ? "" : id)} /> : null}
  </form>;
}
