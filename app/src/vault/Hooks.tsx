import { useEffect, useState } from "react";
import { workOf } from "../room/posts";
import type { Lab } from "../room/Room";
import { Mic } from "../room/speech";
import { useKept } from "../room/parts";
import { makeOnce } from "./again";
import { changeHook, dropHook, keepHook, loadHooks } from "./bank";
import { guess, TYPES, typeName, type Hook, type HookType } from "./hookKinds";

/** The openings he kept, and the ones the Director already offered in his own videos. */
export function Hooks({ lab, onOpen }: { lab: Lab; onOpen: (id: string) => void }) {
  const [all, setAll] = useState<Hook[] | null>(null), [bad, setBad] = useState(false), [text, setText] = useKept("vault.hook"), [q, setQ] = useState(""), [type, setType] = useState<HookType | "">(""), [busy, setBusy] = useState(false), [edit, setEdit] = useState("");
  const load = () => { setBad(false); return loadHooks().then(setAll, () => setBad(true)); };
  useEffect(() => { void load(); }, []);
  const fail = (what: string) => () => lab.tell(`That didn't ${what}. Try again.`);
  async function keep(words: string, from: string, done?: () => void) {
    const t = words.trim(); if (!t || busy) return; setBusy(true);
    try { const fresh = await keepHook({ text: t.slice(0, 300), type: guess(t), from }); done?.(); await load(); lab.tell(fresh ? "Hook saved." : "You already have that one."); } catch { fail("save")(); } setBusy(false);
  }
  const start = (h: Hook) => makeOnce(lab, h.id, h.post, h.text, `Open with: ${h.text}`, id => changeHook(h.id, { post: id })).then(id => { if (id) onOpen(id); }, fail("start"));
  const drop = (h: Hook) => dropHook(h).then(undo => { void load(); lab.tell("Hook deleted.", () => void undo().then(load, fail("come back"))); }, fail("delete"));
  if (bad) return <div className="r-empty" role="alert"><p>Your hooks didn't load.</p><button className="gold" onClick={() => void load()}>Try again</button></div>;
  if (!all) return <p role="status">Loading</p>;
  const have = new Set(all.map(h => h.text.toLowerCase())), offered = lab.posts.flatMap(p => (workOf(p).made.hook || []).map(c => ({ text: c.name.trim(), from: p.title }))).filter((x, i, l) => x.text && !have.has(x.text.toLowerCase()) && l.findIndex(y => y.text === x.text) === i).slice(0, 12);
  const hit = all.filter(h => (!type || h.type === type) && (!q.trim() || (h.text + " " + h.from).toLowerCase().includes(q.trim().toLowerCase())));
  return <section className="hb">
    <form className="r-line" onSubmit={e => { e.preventDefault(); void keep(text, "", () => setText("")); }}><input aria-label="New hook" placeholder="A first line worth keeping" maxLength={300} value={text} onChange={e => setText(e.target.value)} /><Mic value={text} set={s => setText(s.slice(0, 300))} tell={lab.tell} name="Say the hook" /><button className="gold" disabled={busy || !text.trim()}>Save</button></form>
    {all.length > 5 ? <input type="search" aria-label="Search your hooks" placeholder="Search your hooks" value={q} onChange={e => setQ(e.target.value)} /> : null}
    {all.length ? <div className="rp-steps" role="group" aria-label="Kind of hook"><button aria-pressed={!type} onClick={() => setType("")}>All <small>{all.length}</small></button>{TYPES.map(([id, name]) => { const n = all.filter(h => h.type === id).length; return n ? <button key={id} aria-pressed={type === id} onClick={() => setType(type === id ? "" : id)}>{name} <small>{n}</small></button> : null; })}</div>
      : <p>No hooks saved yet. Type one, or keep one from a video below.</p>}
    {all.length && !hit.length ? <p>No hook matches.</p> : null}
    <ul className="hb-list">{hit.map(h => <li key={h.id}>{edit === h.id ? <textarea aria-label="Change the hook" rows={2} maxLength={300} defaultValue={h.text} autoFocus onBlur={e => { const t = e.target.value.trim(); setEdit(""); if (t && t !== h.text) void changeHook(h.id, { text: t }).then(load, fail("save")); }} /> : <button className="hb-text" aria-label={`Change: ${h.text}`} onClick={() => setEdit(h.id)}>{h.text}</button>}
      <div className="r-row"><select aria-label={`Kind of hook: ${h.text}`} value={h.type} onChange={e => void changeHook(h.id, { type: e.target.value }).then(load, fail("save"))}>{TYPES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>{h.from ? <small>{h.from}</small> : null}<button className="r-text" onClick={() => void drop(h)}>Delete</button><button className="line-btn" onClick={() => void start(h)}>{lab.posts.some(p => p.id === h.post) ? "Open its video" : "Make a video"}</button></div></li>)}</ul>
    {offered.length ? <details open={!all.length}><summary>From your videos, {offered.length}</summary><ul className="hb-list">{offered.map(o => <li key={o.text}><p>{o.text}</p><div className="r-row"><small>{typeName(guess(o.text))}, {o.from}</small><button className="line-btn" disabled={busy} onClick={() => void keep(o.text, o.from)}>Keep</button></div></li>)}</ul></details> : null}
  </section>;
}
