import { useEffect, useRef, useState } from "react";
import { ago } from "../lib/inbox";
import { loadNotes, sendNote, WHO, type Note } from "../lib/notes";

const QUICK: [string, string][] = [
  ["don", "Write 5 more scripts in my voice tonight."],
  ["editor", "Make 3 new trial hooks for my latest approved video."],
  ["joan", "Plan my posting week from what is approved."],
];

/** "Tell your team", moved from the classic page: a note the team reads at the start of its next run. */
export function TellTeam() {
  const [to, setTo] = useState("all");
  const [text, setText] = useState("");
  const [notes, setNotes] = useState<Note[]>([]);
  const [say, setSay] = useState("");
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { loadNotes().then(setNotes, () => {}); }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true);
    try { const n = await sendNote(to, t); setNotes(list => [n, ...list]); setText(""); setSay("Sent."); }
    catch { setSay("That did not send. Check your connection and try again."); }
    setBusy(false);
  }
  return (
    <section className="tell">
      <h2>Tell your team</h2>
      <p className="meta">A note or a change. They read it at the start of their next run.</p>
      <div className="msg-actions">{QUICK.map(([who, line]) =>
        <button key={who} className="btn ghost" type="button" onClick={() => { setTo(who); setText(line); box.current?.focus(); }}>{line}</button>)}</div>
      <form className="msg-form" onSubmit={submit}>
        <label>Who is it for
          <select value={to} onChange={e => setTo(e.target.value)}>
            {Object.keys(WHO).reverse().map(k => <option key={k} value={k}>{WHO[k]}</option>)}
          </select></label>
        <label>Your note
          <textarea ref={box} maxLength={800} value={text} onChange={e => setText(e.target.value)}
            placeholder="Like: no more car topics this week. Or: redo script 3 as a storytime." /></label>
        <button className="btn" type="submit" disabled={busy || !text.trim()}>Send to my team</button>
      </form>
      {say ? <p className="say" role="status">{say}</p> : null}
      <ul className="list">{notes.slice(0, 4).map(n => {
        const seen = n.seenBy && typeof n.seenBy === "object" ? Object.keys(n.seenBy) : [];
        return <li key={n.id} className="msg">
          <span>{String(n.text || "")}</span>
          <span className="meta">To {WHO[String(n.to)] || "Everyone"} · {ago(n.at)} · {seen.length
            ? "Seen by " + seen.map(k => (WHO[k] || k).split(",")[0]).join(", ") : "Not seen yet"}</span>
          {n.reply ? <p>Reply: {String(n.reply)}</p> : null}
        </li>;
      })}</ul>
    </section>
  );
}
