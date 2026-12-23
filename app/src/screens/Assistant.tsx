import "./assistant.css";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MutableRefObject } from "react";
import { Icon } from "./icons";
import { statusOf } from "./Projects";
import { loadInbox } from "../lib/inbox";
import { loadRenderReview, loadVideos, renderLine, type Video } from "../lib/labDocs";
import { addDoc, loadCollection } from "../lib/studioDocs";
import type { Act, Answer, LabData, Live, Option, Seen, Where } from "../lib/assistant";

// One place to ask: the classic search plus questions, places, ideas, changes and notes. The words are read by the fixed
// rules in lib/assistant.ts (no AI, and the box says so). Reading is free; the only writes are the note and the idea, each
// behind its own button. A change request only opens the project with the words filled in.
type Form = { kind: "note" | "idea"; to: string; text: string };
const LIMIT = { note: 800, idea: 600 };
const later = () => { try { return JSON.parse(localStorage.getItem("aob.decide.later") || "{}") as Record<string, number>; } catch { return {}; } };

export function Assistant({ words = "", sending, onVideo, onScript, onCarousel, onDesign, onGo, onClose }: { words?: string; /** True while a note or idea is on its way. */ sending: MutableRefObject<boolean>; onDesign: (id: string, asked: string) => void; onVideo: (v: Video, words?: string) => void; onScript: (id: string, filmed: boolean) => void; onCarousel: (id: string) => void; onGo: (to: Where) => void; onClose: () => void }) {
  const [rules, setRules] = useState<typeof import("../lib/assistant") | null>(null), [data, setData] = useState<LabData | null>(null), [err, setErr] = useState(false);
  const [q, setQ] = useState(words), [at, setAt] = useState(0), [live, setLive] = useState<Live | null>(null), [form, setForm] = useState<Form | null>(null), [busy, setBusy] = useState(false), [say, setSay] = useState("");
  const box = useRef<HTMLInputElement>(null), list = useRef<HTMLDivElement>(null), who = useRef<Record<string, string>>({}), gone = useRef(false);

  function load() {
    setErr(false);
    // The rules and the list of designs on this device come with the first question, not with the app.
    Promise.all([import("../lib/assistant"), import("../lib/notes"), loadVideos(), loadCollection("scripts"), loadCollection("carousels"), loadInbox().catch(() => null), import("../lib/designStore").then(m => m.savedDesigns().list, () => [])])
      .then(([r, notes, videos, scripts, cars, inbox, designs]) => {
        if (gone.current) return;
        who.current = notes.WHO; setRules(r);
        setData({ videos: videos as never, scripts, cars, designs, inbox: inbox as never, later: later(), status: v => statusOf(v as unknown as Video) });
      }, () => { if (!gone.current) setErr(true); });
  }
  // The header button opens this, so it is ready to type in as soon as it shows.
  useEffect(() => { gone.current = false; box.current?.focus(); load(); return () => { gone.current = true; }; }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const first = useMemo<Answer | null>(() => rules && data && q.trim() ? rules.understand(q, data) : null, [rules, data, q]);
  const asked = first?.live;
  // Asking about renders reads each video's render status, so it waits for the typing to stop and runs once.
  useEffect(() => {
    if (!asked || !rules || !data || live) return;
    const wait = setTimeout(async () => {
      let now: Live = { seen: {}, clips: null, team: null, done: false }; const put = (x: Partial<Live>) => { now = { ...now, ...x }; if (!gone.current) setLive(now); };
      put({});
      const todo = rules.toCheck(data.videos), lane = async () => { for (let v = todo.shift(); v; v = todo.shift()) {
        let one: Seen[string]; try { one = { rows: (await loadRenderReview(v.upload.id)).renders as Seen[string]["rows"] }; } catch { one = { err: true }; }
        if (gone.current) return; put({ seen: { ...now.seen, [v.id]: one } });
      } };
      await Promise.all([lane(), lane(), loadCollection("higgsfield").then(clips => put({ clips }), () => {}), loadCollection("health").then(team => put({ team }), () => {})]);
      put({ done: true });
    }, 450);
    return () => clearTimeout(wait);
  }, [asked, rules, data, live]);

  const answer = asked && rules && data ? rules.withFound(rules.liveAnswer(asked, data, live || { seen: {}, clips: null, team: null, done: false }, r => renderLine(r as never)), first!.options) : first;
  const options = answer?.options || [], on = Math.min(at, options.length - 1), tries = useMemo(() => rules && data ? rules.examples(data) : [], [rules, data]);
  const saying = answer?.say || "";
  const type = (t: string) => { setQ(t); setAt(0); setSay(""); setForm(null); };

  function act(a: Act) {
    if (a.go === "note" || a.go === "idea") { setSay(""); setForm({ kind: a.go, to: a.go === "note" ? a.to : "don", text: a.text.slice(0, LIMIT[a.go]) }); return; }
    if (a.go === "video" || a.go === "change") { const v = data?.videos.find(x => x.id === a.id); if (v) onVideo(v as unknown as Video, a.go === "change" ? a.words : undefined); }
    else if (a.go === "script") onScript(a.id, a.filmed); else if (a.go === "carousel") onCarousel(a.id); else if (a.go === "design") onDesign(a.id, q); else onGo(a.to);
  }
  function keys(e: KeyboardEvent) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape") { e.preventDefault(); if (busy) return; if (q) type(""); else onClose(); return; }
    if (form || !options.length) return; // a note being written is never replaced from up here
    if (e.key === "Enter") { e.preventDefault(); act(options[on].act); return; }
    const to = e.key === "ArrowDown" ? (on + 1) % options.length : e.key === "ArrowUp" ? (on - 1 + options.length) % options.length : -1;
    if (to >= 0) { e.preventDefault(); setAt(to); list.current?.children[to]?.scrollIntoView({ block: "nearest" }); }
  }
  async function send() {
    if (!form || busy || !form.text.trim()) return;
    setBusy(true); setSay(""); sending.current = true;
    try {
      if (form.kind === "note") { await (await import("../lib/notes")).sendNote(form.to, form.text.trim()); setSay("Sent. They read it at the start of their next run."); }
      else { const now = new Date().toISOString(); await addDoc("ideas", { text: form.text.trim().slice(0, 600), link: "", status: "new", at: now, createdAt: now }); setSay("Idea saved. Don turns it into a script on his next run."); }
      setForm(null); setQ(""); box.current?.focus();
    } catch { setSay("That did not save. Your words are still here. Check your connection and try again."); }
    setBusy(false); sending.current = false;
  }
  const row = (o: Option, i: number) => <button key={o.key} id={"ask-" + i} type="button" role="option" tabIndex={-1} aria-selected={i === on} onClick={() => act(o.act)}>
    <Icon n={o.icon} size={20} /><span><b>{o.title}</b><small>{o.detail}</small></span></button>;

  return <div className="opt labsearch ask-lab" role="search">
    <label className="label" htmlFor="lab-q">Search or ask your Lab</label>
    <input ref={box} id="lab-q" type="search" autoComplete="off" autoCapitalize="none" enterKeyHint="go" placeholder="A title, a place, or what you need" readOnly={busy} value={q} onChange={e => type(e.target.value)} onKeyDown={keys}
      role="combobox" aria-expanded={!form && options.length > 0} aria-controls="lab-found" aria-autocomplete="list" aria-activedescendant={!form && options.length ? "ask-" + on : undefined} aria-describedby="lab-how" />
    {form ? <form className="ask-form" onSubmit={e => { e.preventDefault(); void send(); }}>
      {form.kind === "note" ? <label>Who is it for<select value={form.to} disabled={busy} onChange={e => setForm({ ...form, to: e.target.value })}>{Object.keys(who.current).reverse().map(k => <option key={k} value={k}>{who.current[k]}</option>)}</select></label> : null}
      <label>{form.kind === "note" ? "Your note" : "Your idea"}<textarea autoFocus readOnly={busy} maxLength={LIMIT[form.kind]} value={form.text} onChange={e => setForm({ ...form, text: e.target.value })} /></label>
      <div className="ask-row"><button type="button" className="btn ghost" disabled={busy} onClick={() => { setForm(null); box.current?.focus(); }}>Cancel</button><button className="btn" disabled={busy || !form.text.trim()}>{busy ? "Saving…" : form.kind === "note" ? "Send note" : "Save idea"}</button></div>
    </form> : null}
    <div role="status">{say ? <p className="say">{say}</p> : saying && !form ? <p className="meta">{saying}</p> : null}</div>
    {err ? <p className="warn" role="alert">Search could not load. Check your connection. <button className="link" onClick={load}>Try again</button></p> : null}
    <div className="lab-results" id="lab-found" role="listbox" aria-label="Matches" ref={list} hidden={!!form || !options.length}>{form ? null : options.map(row)}</div>
    {!q.trim() && !form ? tries.length ? <div className="ask-tries"><span className="meta" id="ask-try">Try</span><ul aria-labelledby="ask-try">{tries.map(t => <li key={t}><button type="button" className="chip" onClick={() => { type(t); box.current?.focus(); }}>{t}</button></li>)}</ul></div> : err ? null : <p className="meta">Loading…</p> : null}
    {q.trim() && !data && !err ? <p className="meta">Loading…</p> : null}
    <p className="meta ask-how" id="lab-how">Plain word matching, not AI. Nothing is sent or changed until you press the button for it.</p>
  </div>;
}
