import { useEffect, useRef, useState, type FormEvent } from "react";
import { changeTalk, keep, loadTalk, type TalkRow } from "./brain";
import { talk } from "./director";
import { cleanWork, modeOf } from "./modes";
import { useKept } from "./parts";
import { addPost } from "./posts";
import { Mic } from "./speech";
import type { Lab } from "./Room";

/** Talk or type, get an answer. One talk for the whole Lab and one for each video. */
export function Talk({ lab, id }: { lab: Lab; id: string }) {
  const post = lab.posts.find(p => p.id === id), where = post ? post.id : "main";
  const [rows, setRows] = useState<TalkRow[] | null>(null), [bad, setBad] = useState(false), [say, setSay] = useKept("room.talk." + where), [busy, setBusy] = useState(false), [wrong, setWrong] = useState(""), [sent, setSent] = useState(0);
  const end = useRef<HTMLDivElement>(null), working = useRef(false);
  const load = () => { setBad(false); loadTalk(where).then(setRows, () => setBad(true)); };
  useEffect(load, [where]);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [rows, busy, wrong]);
  async function answer(now: TalkRow[]) {
    setWrong("");
    try {
      const a = await talk(now, post?.id || "");
      setRows(await changeTalk(where, l => [...l, { who: "lab", text: a.reply, at: new Date().toISOString(), ...(a.script ? { script: a.script, title: a.title } : {}), ...(a.learned.length ? { learned: a.learned } : {}) }]));
    } catch (e) { setWrong(e instanceof Error ? e.message : "That didn't work. Try again."); }
  }
  // What he typed on Home is sent once the talk is open, because he already tapped send there.
  const first = useRef(false);
  useEffect(() => { if (!rows || first.current || post) return; first.current = true; let t = ""; try { t = sessionStorage.getItem("vault.ask") || ""; sessionStorage.removeItem("vault.ask"); } catch { /* private mode */ } if (t) { setSay(t); void send(undefined, t); } }, [rows]); // eslint-disable-line react-hooks/exhaustive-deps
  async function send(e?: FormEvent, words = say) {
    e?.preventDefault(); const text = words.trim();
    if (working.current) return; if (!text) return lab.tell("Say something first.");
    working.current = true; setBusy(true); setSent(n => n + 1);
    try { const now = await changeTalk(where, l => [...l, { who: "you", text, at: new Date().toISOString() }]); setSay(""); setRows(now); await answer(now); }
    catch { lab.tell("That didn't send. Your words are still here."); }
    working.current = false; setBusy(false);
  }
  async function again() { if (working.current || !rows) return; working.current = true; setBusy(true); await answer(rows); working.current = false; setBusy(false); }
  const mark = (r: TalkRow) => changeTalk(where, l => l.map(x => x.at === r.at && x.who === r.who ? { ...x, kept: true } : x)).then(setRows);
  async function remember(r: TalkRow) {
    try { const undo = await keep(r.learned!); await mark(r); lab.tell("Saved to the brain.", () => void undo().then(() => lab.tell("Taken back out."), () => lab.tell("That didn't undo. Take it out in Brain."))); }
    catch { lab.tell("That didn't save. Try again."); }
  }
  /** A script goes to this video, or starts a new Yap with it. */
  async function use(r: TalkRow) {
    const words = r.script!;
    if (post) { if (await lab.change(post.id, now => ({ work: { ...now.work, [now.mode]: { ...cleanWork(now.work[now.mode], modeOf(now.mode)), brief: words } } }), "It's now what this video is about.")) location.hash = "edit/" + post.id; return; }
    try { const p = await addPost(r.title || "New video", "yap", words); lab.add(p); location.hash = "edit/" + p.id; } catch { lab.tell("That didn't save. Try again."); }
  }
  return <div className="talk">
    {post ? <h1>{post.title}</h1> : null}
    {post ? <a className="r-text" href={"#edit/" + post.id}>Back to the video</a> : null}
    {bad ? <div role="alert"><p>Your talk didn't load.</p><button className="line-btn" onClick={load}>Try again</button></div> : !rows ? <p role="status">Loading</p> : <>
      {!rows.length && !busy ? <div><p className="hint">{post ? "Tell the Director what you want to change." : "Ramble. The Director asks one thing at a time and turns it into a script."}</p>{post ? null : <div className="starters">{["I have an idea for a video", "Help me find a topic", "Something happened to me today"].map(t => <button key={t} className="line-btn" onClick={() => setSay(t + ". ")}>{t}</button>)}</div>}</div> : null}
      <ol aria-live="polite">{rows.map(r => <li key={r.who + r.at} className={r.who}><p>{r.text}</p>
        {r.script ? <div className="paper"><p>{r.script}</p><button className="line-btn" onClick={() => void use(r)}>{post ? "Use it for this video" : "Make this a video"}</button></div> : null}
        {r.learned?.length ? <div className="paper"><ul>{r.learned.map(k => <li key={k.title}><b>{k.title}</b> {k.text}</li>)}</ul>{r.kept ? <small>Saved to the brain</small> : <button className="line-btn" onClick={() => void remember(r)}>Remember this</button>}</div> : null}</li>)}
        {busy ? <li className="lab"><p role="status">Thinking</p></li> : null}
        {wrong && !busy ? <li className="lab" role="alert"><p>{wrong}</p><button className="line-btn" onClick={() => void again()}>Try again</button></li> : null}</ol>
      <form onSubmit={send}><textarea aria-label="Your message" rows={2} value={say} maxLength={6000} placeholder="Tap the mic and talk" onChange={e => setSay(e.target.value)} /><Mic key={where + sent} value={say} set={setSay} tell={lab.tell} name="Talk" /><button className="gold" disabled={busy}>Send</button></form></>}
    <div ref={end} />
  </div>;
}
