import { useEffect, useState } from "react";
import { loadCollection, loadDoc, addDoc, deleteDoc, restoreDoc, type Doc } from "../lib/studioDocs";
import { useWords } from "../lib/words";

// "Send Don an idea" and "What your comments keep asking", moved from the classic page (index.html
// #idea form, renderIdeas). Same writes: ideas add {text, link, status: "new", createdAt}; comment
// questions add {text, from: "comments", status: "new", createdAt}; Remove deletes the idea document.
// Remove gets a 30-second Undo that puts the whole document back.

export function Ideas() {
  const [ideas, setIdeas] = useState<Doc[] | null>(null);
  const [cmts, setCmts] = useState<Record<string, unknown> | null>(null);
  const [text, setText] = useWords("idea"), [link, setLink] = useWords("idea.link");
  const [busy, setBusy] = useState(false), [say, setSay] = useState("");
  const [sent, setSent] = useState<Record<string, boolean>>({});
  const [undo, setUndo] = useState<{ id: string; data: Record<string, unknown> } | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    loadCollection("ideas").then(x => { if (live) setIdeas(x); }, () => { if (live) setIdeas([]); });
    loadDoc("profile", "comments").then(x => { if (live) setCmts(x); }, () => {});
    return () => { live = false; };
  }, [n]);
  useEffect(() => { if (!undo) return; const t = setTimeout(() => setUndo(null), 30000); return () => clearTimeout(t); }, [undo]);

  async function send() {
    const t = text.trim(), l = link.trim();
    if (!t && !l) return;
    if (l && !l.startsWith("https://")) { setSay("The link has to start with https://"); return; }
    if (busy) return; setBusy(true);
    try { await addDoc("ideas", { text: t, link: l, status: "new", createdAt: new Date().toISOString() }); setText(""); setLink(""); setSay("Sent. Don turns it into a script on his next run."); setN(x => x + 1); }
    catch { setSay("Your idea did not save. Check your connection and try again."); }
    setBusy(false);
  }
  async function fromComment(q: string, key: string) {
    if (sent[key]) return;
    setSent(s => ({ ...s, [key]: true }));
    try { await addDoc("ideas", { text: q, from: "comments", status: "new", createdAt: new Date().toISOString() }); setN(x => x + 1); }
    catch { setSent(s => ({ ...s, [key]: false })); setSay("That did not save. Check your connection and try again."); }
  }
  async function remove(x: Doc) {
    try { const copy = await deleteDoc("ideas", x); setUndo({ id: x.id, data: copy }); setN(v => v + 1); setSay(""); }
    catch { setSay("That did not delete. Check your connection and try again."); }
  }
  async function putBack() {
    if (!undo) return; const u = undo; setUndo(null);
    try { await restoreDoc("ideas", u.id, u.data); setN(v => v + 1); } catch { setSay("Couldn't put it back. Check your connection."); }
  }
  const open = (ideas || []).filter(x => x.status !== "done").sort((a, b) => String(b.createdAt || b.at || "").localeCompare(String(a.createdAt || a.at || "")));
  const qs = cmts && Array.isArray(cmts.questions) ? (cmts.questions as Record<string, unknown>[]).filter(x => x && typeof x === "object").slice(0, 10) : [];

  return <section className="ideas later">
    <h2>Send Don an idea</h2>
    <p className="meta">Type it, or use your keyboard's mic. Paste a Reel or TikTok link if the idea came from one. Don turns it into a script in your voice on his next run.</p>
    <form className="stack" onSubmit={e => { e.preventDefault(); void send(); }}>
      <label>The idea<textarea maxLength={600} rows={3} value={text} placeholder="What do you want to say?" onChange={e => setText(e.target.value)} /></label>
      <label>Link, if there is one<input inputMode="url" maxLength={300} value={link} placeholder="https://" autoComplete="off" onChange={e => setLink(e.target.value)} /></label>
      <button className="btn" type="submit" disabled={busy || (!text.trim() && !link.trim())}>Send to Don</button>
    </form>
    {say ? <p className="say" role="status">{say}</p> : null}
    {undo ? <p className="say">Idea removed. <button className="link" onClick={() => void putBack()}>Undo</button></p> : null}
    {open.length ? <ul className="list idea-list">{open.map(x => <li key={x.id} className="st-rule">
      <b>{x.status === "working" ? "Don is on it" : "Waiting for Don"}</b><span>{String(x.text || x.link || "")}</span>
      <div className="st-row"><button className="btn ghost" onClick={() => void remove(x)}>Remove</button></div>
    </li>)}</ul> : ideas ? <p className="meta">No ideas waiting.</p> : null}

    {qs.length ? <>
      <h2>What your comments keep asking</h2>
      {cmts?.updatedAt ? <p className="meta">Pulled from your comments, {new Date(String(cmts.updatedAt)).toLocaleDateString()}.</p> : null}
      <ul className="list">{qs.map((x, i) => {
        const key = String(i) + String(x.q);
        return <li key={key} className="st-rule"><b>{x.count ? `Asked ${x.count} times` : "Asked"}</b><span>{String(x.q || "")}</span>
          <div className="st-row"><button className="btn ghost" disabled={!!sent[key]} onClick={() => void fromComment(String(x.q || ""), key)}>{sent[key] ? "Sent to Don" : "Make this a script"}</button></div></li>;
      })}</ul>
    </> : null}
  </section>;
}
