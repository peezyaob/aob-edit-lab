import { useEffect, useRef, useState } from "react";
import { closerLines, editPatch, editStart, FILMHOOKS, FILMHOW, hookList, KIND, loadScripts, okDate, patchScript, PILLARS, restoreScript, scriptText, snapPrev, trashScript, type Script } from "../lib/scripts";

type Undo = { id: string; label: string; prev?: Record<string, unknown>; whole?: Record<string, unknown> };
const FAIL = "That change did not save. Check your connection and try again.";
const newest = (a: Script, b: Script) => String(b.createdAt || "").localeCompare(String(a.createdAt || ""));

/** Don's scripts, moved from the classic page's Scripts tab (same fields, same writes). */
export function Scripts() {
  const [list, setList] = useState<Script[] | null>(null);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [showFilmed, setShowFilmed] = useState(false);
  const [say, setSay] = useState("");
  const [undo, setUndo] = useState<Undo | null>(null);
  const timer = useRef<number>();
  const reload = () => loadScripts().then(setList, e => setErr(String(e?.message || e)));
  useEffect(() => { void reload(); return () => window.clearTimeout(timer.current); }, []);

  function offerUndo(u: Undo) {
    setUndo(u); window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setUndo(null), 30000);
  }
  const swap = (s: Script) => setList(l => (l || []).map(x => x.id === s.id ? s : x));
  async function set(s: Script, p: Record<string, unknown>, label?: string, fail = FAIL) {
    const prev = snapPrev(s, p);
    try {
      swap(await patchScript(s.id, { ...p, updatedAt: new Date().toISOString() })); setSay("");
      if (label) offerUndo({ id: s.id, label, prev });
      return true;
    } catch { setSay(fail); return false; }
  }
  async function trash(s: Script) {
    try {
      const whole = await trashScript(s);
      setList(l => (l || []).filter(x => x.id !== s.id)); setSay("");
      offerUndo({ id: s.id, label: "Script trashed.", whole });
    } catch { setSay("That did not delete. Check your connection and try again."); }
  }
  async function putBack() {
    const u = undo; if (!u) return;
    setUndo(null);
    try {
      if (u.whole) await restoreScript(u.id, u.whole); else if (u.prev) await patchScript(u.id, u.prev);
      await reload(); setSay("Undone.");
    } catch { setSay("That could not be undone. Check your connection and try again."); }
  }

  if (err) return <section><p className="warn">Could not load your scripts: {err}</p><button className="btn ghost" onClick={() => { setErr(""); void reload(); }}>Retry</button></section>;
  if (!list) return <section><p className="meta">Loading your scripts…</p></section>;
  const live = list.filter(x => x.status !== "skipped");
  const todo = live.filter(x => x.status !== "filmed").sort(newest);
  const filmed = live.filter(x => x.status === "filmed").sort(newest);
  const card = (s: Script) => <li key={s.id}><ScriptCard s={s} open={open === s.id} onToggle={() => setOpen(o => o === s.id ? null : s.id)}
    onSet={(p, label) => set(s, p, label)} onTrash={() => trash(s)} /></li>;
  return (
    <section className="scripts">
      <h2>To film <span className="count">{todo.length}</span></h2>
      <p className="meta">Don's scripts, newest first. Tap one to read it.</p>
      {say ? <p className="say" role="status">{say}</p> : null}
      {undo ? <p className="say" role="status">{undo.label} <button className="link" onClick={putBack}>Undo</button></p> : null}
      {todo.length ? <ul className="list">{todo.map(card)}</ul> : <p className="meta">Nothing waiting to film. Don's next five arrive tonight.</p>}
      {filmed.length ? <div className="group">
        <h2>Filmed <span className="count">{filmed.length}</span></h2>
        {showFilmed ? <ul className="list">{filmed.map(card)}</ul>
          : <button className="link" onClick={() => setShowFilmed(true)}>Show {filmed.length} filmed scripts</button>}
      </div> : null}
      <p className="meta later">Regenerate, the teleprompter and recording are still in the current Lab for now.</p>
    </section>
  );
}

function ScriptCard({ s, open, onToggle, onSet, onTrash }: {
  s: Script; open: boolean; onToggle: () => void;
  onSet: OnSet; onTrash: () => Promise<void>;
}) {
  const filmed = s.status === "filmed";
  const [editing, setEditing] = useState(false);
  const score = Number(s.grade?.score), hasScore = score >= 1 && score <= 10;
  const [armed, setArmed] = useState(false);
  useEffect(() => { if (!armed) return; const t = window.setTimeout(() => setArmed(false), 6000); return () => window.clearTimeout(t); }, [armed]);
  return (
    <article className={"msg script" + (filmed ? "" : " unread")}>
      <button className="script-head" aria-expanded={open} onClick={onToggle}>
        <span className="chips">
          <span className={"tag " + (filmed || s.approved ? "ok" : "busy")}>{filmed ? "Filmed" : s.approved ? "Approved to film" : "Ready to film"}</span>
          <span className="tag idle">{KIND[String(s.kind)] || "Script"}</span>
          {s.topic ? <span className="tag idle">{String(s.topic)}</span> : null}
          {s.gate?.verdict === "FIX" ? <span className="tag warn">Needs a look</span> : null}
          {hasScore ? <span className="tag idle">{Math.round(score)}/10</span> : null}
        </span>
        <b>{String(s.title || "Untitled script")}</b>
        {PILLARS[String(s.pillar)] ? <span className="meta">Pillar: {PILLARS[String(s.pillar)]}</span> : null}
        {s.onScreenHook || s.hookType ? <span className="meta">{String(s.onScreenHook || s.hookType + " hook")}</span> : null}
      </button>
      {open ? <div className="script-body">
        {s.onScreenHook ? <Field label="On-screen hook"><p className="hooktext">{String(s.onScreenHook)}</p></Field> : null}
        <Gate s={s} />
        <Grade s={s} />
        {s.hook3 && (s.hook3.see || s.hook3.read || s.hook3.hear) ? <Field label="Your hook in three parts"><dl className="facts">
          {(["See", "Read", "Hear"] as const).map(k => { const v = s.hook3?.[k.toLowerCase() as "see"]; return v ? <div key={k}><dt>{k}</dt><dd>{String(v)}</dd></div> : null; })}
        </dl></Field> : null}
        <HookPick s={s} onSet={onSet} />
        {filmed ? null : <PostDate s={s} onSet={onSet} />}
        {filmed ? null : <FilmHook s={s} onSet={onSet} />}
        {editing && !filmed ? <EditScript s={s} onSet={onSet} onDone={() => setEditing(false)} />
          : <Field label="What you say">{scriptText(s).map((p, i) => <p key={i}>{p}</p>)}</Field>}
        {Array.isArray(s.shots) && s.shots.length ? <Field label="Shot list"><ol>{s.shots.map((x, i) =>
          <li key={i}>{String(x?.what || "")}{x?.where ? <span className="meta"> · {String(x.where)}</span> : null}</li>)}</ol></Field> : null}
        {s.filming ? <Field label="Filming plan"><p>{String(s.filming)}</p></Field> : null}
        {s.cover ? <Field label="Cover headline"><p>{String(s.cover)}</p></Field> : null}
        <Personal s={s} onSet={onSet} />
        {s.angle ? <Field label="Why this angle"><p>{String(s.angle)}</p></Field> : null}
        <div className="msg-actions">
          {filmed ? null : s.approved
            ? <button className="btn ghost" onClick={() => void onSet({ approved: false }, "Saved.")}>Approved. Undo</button>
            : <button className="btn" onClick={() => void onSet({ approved: true, approvedAt: new Date().toISOString() }, "Saved.")}>Approve</button>}
          {filmed ? null : <button className="btn ghost" aria-expanded={editing} onClick={() => setEditing(e => !e)}>{editing ? "Close edit" : "Edit"}</button>}
          {filmed ? <button className="btn ghost" onClick={() => void onSet({ status: "new" }, "Saved.")}>Not filmed yet</button>
            : <button className="btn ghost" onClick={() => void onSet({ status: "filmed" }, "Marked as filmed.")}>I filmed this</button>}
          {filmed ? null : <button className="btn ghost" onClick={() => void onSet({ status: "skipped" }, "Script skipped.")}>Skip</button>}
        </div>
        {!filmed && s.prevText && typeof s.prevText === "object" && s.prevText.hook ? <button className="btn ghost wide" onClick={() => {
          const p = s.prevText!;
          void onSet({ hook: String(p.hook || ""), hooks: Array.isArray(p.hooks) ? p.hooks : [], body: Array.isArray(p.body) ? p.body : [], cta: String(p.cta || ""),
            onScreenHook: String(p.onScreenHook || ""), cover: String(p.cover || ""), prevText: null, recheck: false, regenAt: null }, "Saved.");
        }}>Undo the rewrite</button> : null}
        {s.recheck ? <p className="meta">You changed this script in the Lab. Don runs the safety check on it again on his next run.</p> : null}
        <div className="msg-actions">
          <button className="btn ghost" onClick={async () => { if (!armed) { setArmed(true); return; } setArmed(false); await onTrash(); }}>
            {armed ? "Tap again to trash this script" : "Trash script"}</button>
        </div>
      </div> : null}
    </article>
  );
}

type OnSet = (p: Record<string, unknown>, label?: string, fail?: string) => Promise<boolean>;

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="field"><span className="label">{label}</span>{children}</div>;
}

function Gate({ s }: { s: Script }) {
  const g = s.gate; if (!g || typeof g !== "object") return null;
  const fx = Array.isArray(g.fixes) ? g.fixes : [];
  return <Field label="Safety check">
    <p className={g.verdict === "FIX" ? "warn" : ""}>{g.verdict === "FIX" ? "Needs a look before you film or post." : "Passed. No risky promises or unverified claims found."}</p>
    {fx.length ? <ul>{fx.map((f, i) => <li key={i}>{String(f)}</li>)}</ul> : null}
  </Field>;
}

function Grade({ s }: { s: Script }) {
  const g = s.grade && typeof s.grade === "object" ? s.grade : null;
  const ck = (Array.isArray(s.check) ? s.check : []).filter(x => x && x.item).slice(0, 8);
  const n = g ? Number(g.score) : NaN, has = n >= 1 && n <= 10;
  if (!has && !ck.length) return null;
  return <Field label="Script score and checklist">
    {has ? <p><b>{Math.round(n)} out of 10</b></p> : null}
    {g?.strong ? <p>Strongest part: {String(g.strong)}</p> : null}
    {g?.weak ? <p>Weakest line: {String(g.weak)}</p> : null}
    {g?.rewrite ? <p>Try instead: {String(g.rewrite)}</p> : null}
    {ck.length ? <ul>{ck.map((x, i) => <li key={i} className={x.ok === false ? "warn" : ""}>{(x.ok === false ? "Fix: " : "Passed: ") + String(x.item) + (x.note ? ". " + String(x.note) : "")}</li>)}</ul> : null}
    <p className="meta">Don grades the writing before you film. It is his read, not a promise about views.</p>
  </Field>;
}

function HookPick({ s, onSet }: { s: Script; onSet: OnSet }) {
  const hs = hookList(s); if (hs.length < 2) return null;
  const cur = s.hookPick == null ? "0" : String(s.hookPick);
  return <Field label="Pick your hook"><div className="hookpick">
    {hs.map((x, i) => <button key={i} className="cut" aria-pressed={cur === String(i)} onClick={() => void onSet({ hookPick: String(i) })}>
      {x.type ? <small>{String(x.type)}</small> : null}{String(x.text)}</button>)}
    <button className="cut" aria-pressed={cur === "all"} onClick={() => void onSet({ hookPick: "all" })}>
      <small>Strongest test</small>Film all {hs.length}. Each version opens with a different one.</button>
  </div></Field>;
}

/** Classic dateField: your plan for the content calendar, not a schedule. Saves {postDate} ("" clears it). */
function PostDate({ s, onSet }: { s: Script; onSet: OnSet }) {
  const [v, setV] = useState(okDate(s.postDate) ? s.postDate : "");
  useEffect(() => setV(okDate(s.postDate) ? s.postDate : ""), [s.postDate]);
  const id = "pd-s-" + s.id;
  return <div className="field">
    <label className="label" htmlFor={id}>Planned post date</label>
    <input id={id} type="date" value={v} onChange={e => { const d = e.target.value; setV(d); if (d === "" || okDate(d)) void onSet({ postDate: d }); }} />
    <p className="meta">Shows on your content calendar in the Plan tab. It is your plan, not a schedule: nothing posts from this date.</p>
  </div>;
}

/** Classic "Visual hook to film": writes {filmHook}; "Use it" copies Don's filmHookPick.id. */
function FilmHook({ s, onSet }: { s: Script; onSet: OnSet }) {
  const cur = String(s.filmHook || ""), pick = s.filmHookPick && typeof s.filmHookPick === "object" ? s.filmHookPick as { id?: string; why?: string } : null;
  const pickId = pick && FILMHOW[String(pick.id)] ? String(pick.id) : "", usingPick = pickId !== "" && cur === pickId;
  const ends = closerLines(s);
  return <Field label="Visual hook to film">
    <div className="hookpick filmhook" role="group" aria-label="Visual hook to film">
      {FILMHOOKS.map(([k, name]) => <button key={k || "none"} className="cut" aria-pressed={cur === k} onClick={() => void onSet({ filmHook: k })}>{name}</button>)}
    </div>
    {cur && FILMHOW[cur] ? <p>{FILMHOW[cur]}</p> : <p className="meta">A move you do on camera in the first second. Optional, but filmed hooks beat edited ones.</p>}
    {ends.length ? <div className="sug ok"><b>How to end this one</b>{ends.map((l, i) => <span key={i} className="meta">{l}</span>)}
      <span className="meta">These are suggestions. The opinion has to be what you really think.</span></div> : null}
    {pickId ? <div className={"sug" + (usingPick ? " ok" : "")}>
      <b>{(usingPick ? "You're using Don's pick: " : "Don suggests: ") + (FILMHOOKS.find(f => f[0] === pickId) || ["", ""])[1]}</b>
      {pick?.why ? <span className="meta">{String(pick.why)}</span> : null}
      {usingPick ? null : <div className="msg-actions"><button className="btn" onClick={() => void onSet({ filmHook: pickId })}>Use it</button></div>}
    </div> : null}
  </Field>;
}

/** Classic scriptEdit: hook + lines (blank line between parts); saves with recheck so Don checks it again. */
function EditScript({ s, onSet, onDone }: { s: Script; onSet: OnSet; onDone: () => void }) {
  const start = editStart(s);
  const [hook, setHook] = useState(start.hook), [body, setBody] = useState(start.body);
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState("");
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const p = editPatch(s, hook, body);
    if (!p) { setMsg("A script needs a hook and at least one line."); return; }
    setMsg(""); setBusy(true);
    const ok = await onSet(p, "Your edit is saved.", "Your edit did not save. Check your connection and try again.");
    setBusy(false); if (ok) onDone();
  }
  return <form className="field msg-form" onSubmit={save}>
    <span className="label">Edit the script</span>
    <label className="field"><span className="meta">Your hook</span>
      <textarea maxLength={300} rows={2} value={hook} onChange={e => setHook(e.target.value)} /></label>
    <label className="field"><span className="meta">What you say. Leave a blank line between parts.</span>
      <textarea className="edit-body" maxLength={4000} rows={6} value={body} onChange={e => setBody(e.target.value)} /></label>
    {msg ? <p className="warn" role="alert">{msg}</p> : null}
    <div className="msg-actions">
      <button className="btn" type="submit" disabled={busy}>Save my edit</button>
      <button className="btn ghost" type="button" onClick={onDone}>Cancel</button>
    </div>
  </form>;
}

/** Classic qSection: Don's questions; saves {answers: {0: "...", ...}, answeredAt}. Optional. */
function Personal({ s, onSet }: { s: Script; onSet: OnSet }) {
  const qs = (Array.isArray(s.questions) ? s.questions : []) as unknown[];
  const had = s.answers && typeof s.answers === "object" ? s.answers as Record<string, unknown> : {};
  const [vals, setVals] = useState(() => qs.map((_, i) => String(had[i] || "")));
  const [busy, setBusy] = useState(false), [saved, setSaved] = useState(false);
  if (!qs.length) return null;
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    const out: Record<string, string> = {}; vals.forEach((v, i) => { out[i] = v.trim(); });
    const ok = await onSet({ answers: out, answeredAt: new Date().toISOString() }, undefined, "Your answers did not save. Check your connection and try again.");
    setBusy(false); setSaved(ok);
  }
  return <details className="opt">
    <summary>Make it more personal (optional)</summary>
    <p className="meta">This script is ready as it is. Answer only if you want your own details in it. Don rewrites it with them on his next run.</p>
    <form className="field msg-form" onSubmit={save}>
      <span className="label">Your own details</span>
      {qs.map((q, i) => <label key={i} className="field"><span>{String(q)}</span>
        <textarea maxLength={600} placeholder="Your real answer. Leave blank to skip." value={vals[i] || ""}
          onChange={e => { const t = e.target.value; setSaved(false); setVals(v => v.map((x, j) => j === i ? t : x)); }} /></label>)}
      <button className="btn ghost" type="submit" disabled={busy}>{saved ? "Saved. Don uses these on his next run" : "Save my answers"}</button>
    </form>
  </details>;
}
