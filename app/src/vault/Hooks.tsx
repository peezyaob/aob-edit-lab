import { useEffect, useRef, useState } from "react";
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
  // The browse position and skips are session-only. They never change the saved bank.
  const [picked, setPicked] = useState(""), [skipped, setSkipped] = useState<string[]>([]);
  const touch = useRef<{ x: number; y: number } | null>(null);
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
  const have = new Set(all.map(h => h.text.toLowerCase()));
  const offered = lab.posts.flatMap(p => (workOf(p).made.hook || []).map(c => ({
    text: c.name.trim(), from: p.title, pillar: lab.pillars.find(b => b.id === p.pillar)?.title
  }))).filter((x, i, l) => x.text && !have.has(x.text.toLowerCase()) && l.findIndex(y => y.text.toLowerCase() === x.text.toLowerCase()) === i).slice(0, 12);
  const deck = offered.filter(o => !skipped.includes(o.text));
  const index = Math.max(0, deck.findIndex(o => o.text === picked)), offer = deck[index];
  const hit = all.filter(h => (!type || h.type === type) && (!q.trim() || (h.text + " " + h.from).toLowerCase().includes(q.trim().toLowerCase())));
  function move(by: number) {
    if (busy || deck.length < 2) return;
    setPicked(deck[(index + by + deck.length) % deck.length].text);
  }
  function skip() {
    if (!offer || busy) return;
    setSkipped(s => [...s, offer.text]);
    setPicked(deck[(index + 1) % deck.length]?.text || "");
  }
  function saveOffer() {
    if (!offer || busy) return;
    const next = deck.length > 1 ? deck[(index + 1) % deck.length].text : "";
    void keep(offer.text, offer.from, () => { setPicked(next); });
  }
  return <section className="hb hb-studio" aria-label="Ideas and hook bank">
    <div className="hb-discover">
      <div className="hb-heading"><h2>Discover an opening</h2></div>
      {offer ? <div className="hb-deck">
        <div className="hb-deck-top"><span>From your videos</span><span aria-live="polite">{index + 1} of {deck.length}</span></div>
        <article className="hb-deck-body" aria-label="Suggested hook"
          onPointerDown={e => { if (e.pointerType === "touch") touch.current = { x: e.clientX, y: e.clientY }; }}
          onPointerCancel={() => { touch.current = null; }}
          onPointerUp={e => { const start = touch.current; touch.current = null; if (!start || e.pointerType !== "touch") return; const dx = e.clientX - start.x, dy = e.clientY - start.y; if (Math.abs(dx) > 54 && Math.abs(dx) > Math.abs(dy) * 1.4) move(dx < 0 ? 1 : -1); }}>
          <div className="hb-hook-card" aria-live="polite" aria-atomic="true">
            <span className="hb-kind">{typeName(guess(offer.text))}</span>
            <p className="hb-quote">{offer.text}</p>
            <div className="hb-fit"><b>Why it fits</b><p>Already suggested for “{offer.from}”.{offer.pillar ? ` This video belongs to your ${offer.pillar} pillar.` : ""}</p></div>
          </div>
        </article>
        <div className="hb-browse-nav" role="group" aria-label="Browse suggested hooks">
          <button type="button" aria-label="Previous hook" disabled={busy || deck.length < 2} onClick={() => move(-1)}>‹</button>
          <span>Swipe or use arrows</span>
          <button type="button" aria-label="Next hook" disabled={busy || deck.length < 2} onClick={() => move(1)}>›</button>
        </div>
        <div className="hb-save-controls"><button className="line-btn" type="button" disabled={busy} onClick={skip}>Skip</button><button className="gold" type="button" disabled={busy} onClick={saveOffer}>Save hook</button></div>
        {skipped.length ? <button type="button" className="r-text hb-reset" onClick={() => setSkipped([])} disabled={busy}>Review skipped hooks</button> : null}
      </div> : <div className="hb-deck hb-deck-empty">
        <div className="hb-empty-icon" aria-hidden="true"><span>“</span></div>
        <h3>{offered.length ? "You've reviewed these hooks" : "No new hooks yet"}</h3>
        <p>{offered.length ? "Nothing was deleted." : "Open a project and choose its hooks, or add an opening to your bank."}</p>
        {offered.length ? <button className="line-btn" type="button" onClick={() => setSkipped([])}>Review skipped hooks</button> : <a className="hb-route" href="#create/projects">Go to projects <span aria-hidden="true">›</span></a>}
      </div>}
      <div className="hb-related">
        <a className="hb-route" href="#brain/niche">Explore your saved research <span aria-hidden="true">›</span></a>
        <a className="hb-route" href="#brain/works">Remake a posted video <span aria-hidden="true">›</span></a>
      </div>
    </div>
    <div className="hb-saved">
      <div className="hb-heading"><h2>Your hook bank</h2><span>{all.length} saved</span></div>
      <form className="r-line hb-add" onSubmit={e => { e.preventDefault(); void keep(text, "", () => setText("")); }}>
        <input aria-label="New hook" placeholder="A first line worth keeping" maxLength={300} value={text} onChange={e => setText(e.target.value)} /><Mic value={text} set={s => setText(s.slice(0, 300))} tell={lab.tell} name="Say the hook" /><button className="gold" disabled={busy || !text.trim()}>Save</button>
      </form>
      {all.length > 0 ? <input type="search" className="hb-search" aria-label="Search your hooks" placeholder="Search your hooks" value={q} onChange={e => setQ(e.target.value)} /> : null}
      {all.length > 0 ? <div className="rp-steps" role="group" aria-label="Kind of hook"><button aria-pressed={!type} onClick={() => setType("")}>All <small>{all.length}</small></button>{TYPES.map(([id, name]) => { const n = all.filter(h => h.type === id).length; return n ? <button key={id} aria-pressed={type === id} onClick={() => setType(type === id ? "" : id)}>{name} <small>{n}</small></button> : null; })}</div>
        : <div className="hb-bank-empty"><p>No hooks saved yet.</p><small>Save a suggestion or write one above.</small></div>}
      {all.length > 0 && !hit.length ? <p className="hb-bank-empty">No hook matches.</p> : null}
      <ul className="hb-list">{hit.map(h => <li key={h.id}>{edit === h.id ? <textarea aria-label="Change the hook" rows={2} maxLength={300} defaultValue={h.text} autoFocus onBlur={e => { const t = e.target.value.trim(); setEdit(""); if (t && t !== h.text) void changeHook(h.id, { text: t }).then(load, fail("save")); }} /> : <button className="hb-text" aria-label={`Change: ${h.text}`} onClick={() => setEdit(h.id)}>{h.text}</button>}
        {h.from ? <small className="hb-source">From {h.from}</small> : null}
        <div className="hb-saved-actions"><select aria-label={`Kind of hook: ${h.text}`} value={h.type} onChange={e => void changeHook(h.id, { type: e.target.value }).then(load, fail("save"))}>{TYPES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select><button className="r-text" onClick={() => void drop(h)}>Delete</button><button className="line-btn hb-start" onClick={() => void start(h)}>{lab.posts.some(p => p.id === h.post) ? "Open its video" : "Make a video"}</button></div>
      </li>)}</ul>
    </div>
  </section>;
}
