import { useEffect, useState } from "react";
import { forget } from "../lib/cache";
import playbook from "./playbook.html?raw";
import { loadDoc } from "../lib/studioDocs";
import { sb } from "../lib/supabase";

// Your creator profile, story bank, hook templates, formats and content playbook, moved from the classic
// Plan page (index.html renderVoice, renderStories, pbHooks, pbFormats, #playbook). Same writes:
// profile/voice set {level, spots, samples, uses, never, updatedAt}; profile/stories set {list, updatedAt}
// with items {id, text, kind, at} (last 60 kept). Hook templates and formats are read-only.
// The playbook text is the classic page's own static text (app/src/screens/playbook.html).

async function setDoc(collection: string, id: string, data: Record<string, unknown>) {
  const { error } = await sb.from("lab_docs").upsert({ collection, id, data }, { onConflict: "collection,id" });
  forget();
  if (error) throw error;
}
const s = (x: unknown) => x == null ? "" : String(x);
const STKIND: [string, string][] = [["origin", "Why I started"], ["loss", "A loss and what it taught me"], ["turn", "A turning point"], ["view", "Where I see it differently"], ["moment", "Something that happened this week"]];
const code = () => { const a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", r = crypto.getRandomValues(new Uint8Array(4)); return Array.from(r, x => a[x % a.length]).join(""); };

export function Profile() {
  const [say, setSay] = useState("");
  const [voice, setVoice] = useState<Record<string, unknown> | null | undefined>(undefined);
  const [stories, setStories] = useState<Record<string, any>[]>([]);
  const [hooks, setHooks] = useState<Record<string, any>[]>([]), [formats, setFormats] = useState<Record<string, any>[]>([]);
  useEffect(() => {
    loadDoc("profile", "voice").then(v => setVoice(v || {}), () => setVoice({}));
    loadDoc("profile", "stories").then(d => setStories(Array.isArray(d?.list) ? (d!.list as any[]).filter(x => x && x.text) : []), () => {});
    loadDoc("profile", "hooks2027").then(d => setHooks(Array.isArray(d?.list) ? (d!.list as any[]).filter(Boolean) : []), () => {});
    loadDoc("profile", "formats").then(d => setFormats(Array.isArray(d?.list) ? (d!.list as any[]).filter(Boolean) : []), () => {});
  }, []);
  return <div className="profile-pages">
    {say ? <p className="say" role="status">{say}</p> : null}
    <details className="box-s"><summary>Your creator profile</summary>{voice === undefined ? <p className="meta">Loading…</p> : <Voice v={voice || {}} say={setSay} />}</details>
    <details className="box-s"><summary>Your story bank</summary><Stories list={stories} setList={setStories} say={setSay} /></details>
    <details className="box-s"><summary>{hooks.length || 20} hook templates</summary>
      <p className="meta">Fill in the blanks and say it like you are talking to a friend. Put a short version on screen. Don uses these too. The ones marked "needs your real story" only work with something that really happened to you.</p>
      {!hooks.length ? <p className="meta">Nothing here yet.</p> : hooks.map((x, i) => <div key={i} className="st-learn-item">
        <b>{i + 1}. {s(x.name)}</b><span className="meta">{s(x.type)}{x.yours ? " · needs your real story" : ""}</span>
        <p>{s(x.template)}</p>{x.example ? <p className="meta">Like: {s(x.example)}</p> : null}
        <div className="st-row"><button className="btn ghost" onClick={() => navigator.clipboard?.writeText(s(x.template)).then(() => setSay("Copied."), () => setSay("Copy did not work here."))}>Copy</button></div>
      </div>)}</details>
    <details className="box-s"><summary>{formats.length || 3} formats to film</summary>
      <p className="meta">Green screen, walk and talk, and B-roll with text. Don labels each script with the one that fits.</p>
      {!formats.length ? <p className="meta">Nothing here yet.</p> : formats.map((x, i) => <div key={i} className="st-learn-item">
        <b>{s(x.name)}</b><p>{s(x.what)}</p>{x.bestFor ? <span className="meta">Best for: {s(x.bestFor)}</span> : null}
        {(Array.isArray(x.rules) ? x.rules : []).map((r: unknown, k: number) => <p key={k} className="meta">• {s(r)}</p>)}
      </div>)}</details>
    <details className="box-s playbook"><summary>Your content playbook</summary><div dangerouslySetInnerHTML={{ __html: playbook }} /></details>
  </div>;
}

function Voice({ v, say }: { v: Record<string, unknown>; say: (m: string) => void }) {
  const [samples, setSamples] = useState(s(v.samples)), [uses, setUses] = useState(s(v.uses)), [never, setNever] = useState(s(v.never));
  const [level, setLevel] = useState(s(v.level) || "ok"), [spots, setSpots] = useState(s(v.spots)), [busy, setBusy] = useState(false);
  async function save() {
    if (busy) return; setBusy(true);
    try { await setDoc("profile", "voice", { level, spots: spots.trim(), samples: samples.trim(), uses: uses.trim(), never: never.trim(), updatedAt: new Date().toISOString() }); say("Saved your creator profile."); }
    catch { say("That did not save. Check your connection and try again."); }
    setBusy(false);
  }
  return <div className="stack">
    <p className="meta">The team writes closer to you when it has your real words. This goes along with every script you send Don from the builder.</p>
    <label>Lines you wrote yourself<textarea maxLength={1500} rows={4} value={samples} placeholder="Paste 3 to 5 captions or lines you wrote yourself, exactly how you wrote them." onChange={e => setSamples(e.target.value)} /></label>
    <label>Words and phrases you use<input maxLength={300} value={uses} placeholder="real talk, run it up, listen" onChange={e => setUses(e.target.value)} /></label>
    <label>Words you never use<input maxLength={300} value={never} placeholder="journey, unlock, game-changer" onChange={e => setNever(e.target.value)} /></label>
    <label>Your level<select value={level} onChange={e => setLevel(e.target.value)}><option value="new">New to filming myself</option><option value="ok">Comfortable on camera</option><option value="pro">I film all the time</option></select>
      <span className="meta">The team keeps shots simpler or more ambitious to match.</span></label>
    <label>Your filming spots<input maxLength={300} value={spots} placeholder="desk, couch, car, kitchen, front door" onChange={e => setSpots(e.target.value)} />
      <span className="meta">Separate them with commas. They show up as choices when you plan a shoot.</span></label>
    <button className="btn" disabled={busy} onClick={() => void save()}>Save my profile</button>
  </div>;
}

function Stories({ list, setList, say }: { list: Record<string, any>[]; setList: (l: Record<string, any>[]) => void; say: (m: string) => void }) {
  const [t, setT] = useState(""), [k, setK] = useState("origin"), [busy, setBusy] = useState(false);
  async function put(next: Record<string, any>[], msg: string) {
    if (busy) return; setBusy(true);
    try { await setDoc("profile", "stories", { list: next, updatedAt: new Date().toISOString() }); setList(next); say(msg); }
    catch { say("That did not save. Check your connection and try again."); }
    setBusy(false);
  }
  return <div className="stack">
    <p className="meta">Only things that really happened to you. Don pulls your stories from here and never makes one up. No client names, no account details.</p>
    <label>Add a story<textarea maxLength={1200} rows={4} value={t} placeholder="What happened, what was at stake, what you learned. Messy is fine." onChange={e => setT(e.target.value)} /></label>
    <label>What kind<select value={k} onChange={e => setK(e.target.value)}>{STKIND.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
    <button className="btn" disabled={busy} onClick={() => { const x = t.trim(); if (!x) { say("Type the story first."); return; }
      void put(list.concat([{ id: (code() + code()).toLowerCase(), text: x.slice(0, 1200), kind: k, at: new Date().toISOString() }]).slice(-60), "Saved to your story bank.").then(() => setT("")); }}>Save this story</button>
    {!list.length ? <p className="meta">Nothing saved yet. Start with why you got into credit.</p> : <>
      <p className="label">Saved ({list.length})</p>
      {list.slice().reverse().map((x, i) => { const nm = (STKIND.find(o => o[0] === x.kind) || ["", ""])[1]; return <div key={x.id || i} className="st-learn-item">
        {nm ? <span className="meta">{nm}</span> : null}<span>{s(x.text)}</span>
        <div className="st-row"><button className="btn ghost" disabled={busy} onClick={() => void put(list.filter(y => y !== x), "Removed.")}>Remove</button></div></div>; })}
    </>}
  </div>;
}
