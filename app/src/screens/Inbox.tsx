import { useEffect, useRef, useState } from "react";
import { ago, deleteMsg, loadInbox, restoreMsg, updateMsg, type InboxMsg } from "../lib/inbox";

const isHttps = (u: unknown): u is string => typeof u === "string" && u.startsWith("https://");
const texts = (a: unknown, n: number) => (Array.isArray(a) ? a : []).filter(Boolean).slice(0, n).map(String);

/** The team's updates, moved from the classic page's Inbox (same fields, same limits). */
export function Inbox({ onUnread }: { onUnread: (n: number) => void }) {
  const [msgs, setMsgs] = useState<InboxMsg[] | null>(null);
  const [err, setErr] = useState("");
  const [showRead, setShowRead] = useState(false);
  const [say, setSay] = useState("");
  const [undo, setUndo] = useState<{ id: string; data: Record<string, unknown> } | null>(null);
  const undoTimer = useRef<number>();

  useEffect(() => { loadInbox().then(setMsgs, e => setErr(String(e?.message || e))); }, []);
  useEffect(() => { if (msgs) onUnread(msgs.filter(m => !m.read).length); }, [msgs, onUnread]);
  useEffect(() => () => window.clearTimeout(undoTimer.current), []);

  const swap = (m: InboxMsg) => setMsgs(list => (list || []).map(x => x.id === m.id ? m : x));
  async function patch(m: InboxMsg, p: Partial<InboxMsg>, done?: string) {
    try { swap(await updateMsg(m.id, p)); if (done) setSay(done); }
    catch { setSay("That did not save. Check your connection and try again."); }
  }
  async function remove(m: InboxMsg) {
    try {
      const data = await deleteMsg(m);
      setMsgs(list => (list || []).filter(x => x.id !== m.id));
      setSay(""); setUndo({ id: m.id, data });
      window.clearTimeout(undoTimer.current);
      undoTimer.current = window.setTimeout(() => setUndo(null), 30000);
    } catch { setSay("That did not delete. Check your connection and try again."); }
  }
  async function putBack() {
    const u = undo; if (!u) return;
    setUndo(null);
    try { await restoreMsg(u.id, u.data); setMsgs(await loadInbox()); setSay("Undone."); }
    catch { setSay("That could not be undone. Check your connection and try again."); }
  }

  if (err) return <section><p className="warn">Could not load your inbox: {err}</p></section>;
  if (!msgs) return <section><p className="meta">Loading your inbox…</p></section>;
  const unread = msgs.filter(m => !m.read);
  const shown = (showRead ? msgs : unread).slice(0, 20);
  return (
    <section className="inbox">
      <h2>Inbox {unread.length ? <span className="count">{unread.length} new</span> : null}</h2>
      <p className="meta">{msgs.length ? (unread.length ? "Updates from your team after each run." : "You're caught up.") : "Your team's updates land here after each run."}</p>
      {say ? <p className="say" role="status">{say}</p> : null}
      {undo ? <p className="say" role="status">Message deleted. <button className="link" onClick={putBack}>Undo</button></p> : null}
      <ul className="list">{shown.map(m => <li key={m.id}><Msg m={m} onPatch={patch} onDelete={remove} /></li>)}</ul>
      {msgs.length > unread.length || unread.length > 1 ? <div className="msg-actions">
        {msgs.length > unread.length ? <button className="btn ghost" onClick={() => setShowRead(s => !s)}>
          {showRead ? "Hide read messages" : `Show read messages (${msgs.length - unread.length})`}</button> : null}
        {unread.length > 1 ? <button className="btn ghost" onClick={() => unread.forEach(m => void patch(m, { read: true }))}>Mark all as read</button> : null}
      </div> : null}
    </section>
  );
}

function Msg({ m, onPatch, onDelete }: {
  m: InboxMsg; onPatch: (m: InboxMsg, p: Partial<InboxMsg>, done?: string) => Promise<void>; onDelete: (m: InboxMsg) => Promise<void>;
}) {
  const lines = texts(m.lines, 14), qs = texts(m.questions, 6);
  const links = (Array.isArray(m.links) ? m.links : []).filter(l => l && isHttps(l.url)).slice(0, 6);
  const [answers, setAnswers] = useState(() => qs.map((_, i) => String(m.answers?.[i] ?? "")));
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!armed) return; const t = window.setTimeout(() => setArmed(false), 6000); return () => window.clearTimeout(t); }, [armed]);
  return (
    <article className={"msg" + (m.read ? "" : " unread")}>
      <b>{String(m.title || "Update")}</b>
      <span className="meta">{String(m.from || "Your team")}{m.at ? " · " + ago(m.at) : ""}</span>
      {m.needs ? <p>Your move: {String(m.needs)}</p> : null}
      {lines.length ? <ul>{lines.map((l, i) => <li key={i}>{l}</li>)}</ul> : null}
      {links.length ? <div className="msg-actions">{links.map((l, i) =>
        <a key={i} className="btn ghost" href={l.url} target="_blank" rel="noopener">{String(l.label || "Open")}</a>)}</div> : null}
      {qs.length ? <form className="msg-form" onSubmit={e => {
        e.preventDefault();
        const out: Record<string, string> = {};
        answers.forEach((a, i) => { out[i] = a.trim(); });
        void onPatch(m, { answers: out, answeredAt: new Date().toISOString(), read: true }, "Saved. Your team reads it on its next run.");
      }}>
        {qs.map((q, i) => <label key={i}>{q}
          <textarea maxLength={600} placeholder="Your answer" value={answers[i]}
            onChange={e => setAnswers(a => a.map((x, j) => j === i ? e.target.value : x))} /></label>)}
        <button className="btn ghost" type="submit">{m.answeredAt ? "Update my answers" : "Send my answers"}</button>
      </form> : null}
      <div className="msg-actions">
        {m.read ? null : <button className="btn ghost" onClick={() => void onPatch(m, { read: true })}>Mark as read</button>}
        <button className="btn ghost" disabled={busy} onClick={async () => {
          if (!armed) { setArmed(true); return; }
          setBusy(true); await onDelete(m); setBusy(false); setArmed(false);
        }}>{armed ? "Tap again to delete" : "Delete message"}</button>
      </div>
    </article>
  );
}
