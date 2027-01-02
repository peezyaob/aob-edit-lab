import { WatchLink } from "./WatchLink";
import { PromptEditor } from "./PromptEditor";
import { customPrompt, direction, validPrompt, revision } from "../../../supabase/functions/_shared/performer.ts";
import { SourceCheck } from "./SourceCheck";
import { PaidList, PaidPrice, about, fromWords, money, usePaid } from "./Extras";
import { planNote, suggestions, when, type Suggestion } from "../lib/clipIdeas";
import { StyleMixer } from "./StyleMixer";
import { useEffect, useMemo, useRef, useState } from "react";
import { catalog } from "../lib/catalog";
import { loadVideos } from "../lib/labDocs";
import { ago } from "../lib/inbox";
import {
  changeDoc, loadCollection, loadDoc, rowsOf, saveClipSnapshot, addDoc, deleteDoc, restoreDoc, today, type Doc,
} from "../lib/studioDocs";

// "Your studio", moved from the classic page (index.html stHouse / stRot / stTeam / stLearn / stGuides / stAi).
// Same documents and the same writes: profile/style {rules, updatedAt}, higgsfield/<id> {status, approvedCredits,
// approvedAt, credits, note, updatedAt}, new higgsfield requests, and delete with a 30-second Undo.
// Everything else here is read-only, as in the classic page.

type Rule = { label?: string; value?: string; group?: string; added?: string; edited?: string; [k: string]: unknown };
const GROUPS = ["Style and look", "Hooks", "Captions", "Cutting and pacing", "Sound", "Versions and posting", "Hard rules", "Your rules"];
const same = (a?: Rule | null, b?: Rule | null) => !!a && !!b && String(a.label) === String(b.label) && String(a.value) === String(b.value);
const TABS = [["house", "House style"], ["rot", "Director's mix"], ["team", "Your team"], ["learn", "Learned"], ["guides", "Guides"], ["ai", "AI clips"]] as const;
type Tab = typeof TABS[number][0];
const arr = (x: unknown) => Array.isArray(x) ? x.filter((y): y is Record<string, unknown> => !!y && typeof y === "object") : [];
const s = (x: unknown) => x == null ? "" : String(x);

export function YourStudio({ only, title, note, clip = "" }: { only: Tab[]; title: string; note: string; clip?: string }) {
  const [tab, setTab] = useState<Tab>(only[0]);
  const [say, setSay] = useState("");
  return <section className="your-studio">
    {title ? <h2>{title}</h2> : null}
    {note ? <p className="meta">{note}</p> : null}
    {only.length > 1 ? <div className="st-tabs" role="tablist" aria-label={title}>
      {TABS.filter(t => only.includes(t[0])).map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "on" : ""} onClick={() => { setTab(id); setSay(""); }}>{label}</button>)}
    </div> : null}
    {say ? <p className="say" role="status">{say}</p> : null}
    {tab === "house" ? <House say={setSay} /> : tab === "rot" ? <Mix /> : tab === "team" ? <Team /> : tab === "learn" ? <Learned />
      : tab === "guides" ? <Guides /> : <AiClips say={setSay} video={clip} />}
  </section>;
}

function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [v, setV] = useState<T | null>(null), [err, setErr] = useState("");
  const [n, setN] = useState(0);
  useEffect(() => { let live = true; fn().then(x => { if (live) setV(x); }, e => { if (live) setErr(String(e?.message || e)); }); return () => { live = false; }; }, [n, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
  return { v, err, reload: () => setN(x => x + 1), set: setV };
}
const Loading = ({ err }: { err: string }) => err ? <p className="warn">Couldn't load this: {err}</p> : <p className="meta wait">Loading…</p>;

function House({ say }: { say: (m: string) => void }) {
  const style = useLoad(() => loadDoc("profile", "style").then(d => d || {}));
  const learned = useLoad(() => loadCollection("learned"));
  const [edit, setEdit] = useState<Rule | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<Rule | null>(null);
  if (!style.v && style.err) return <Loading err={style.err} />;
  if (style.v === null && !style.err) return <Loading err="" />;
  const rules: Rule[] = Array.isArray(style.v?.rules) ? (style.v!.rules as Rule[]) : [];
  const nLearn = (learned.v || []).reduce((n, e) => n + (Array.isArray(e.items) ? e.items.length : 0), 0);
  /** `change` works on the rules saved right now, not on this screen's copy. Null means the rule it was for has changed since. */
  async function save(change: (now: Rule[]) => Rule[] | null, msg: string) {
    if (busy) return; setBusy(true); let moved = false;
    // classic stSave: {rules, updatedAt: date}, update when the doc exists, set it when it doesn't
    try { await changeDoc("profile", "style", d => { const next = change(rowsOf(d, "rules")); if (!next) { moved = true; throw new Error("moved"); } return { rules: next, updatedAt: today() }; }); setEdit(null); setConfirm(null); style.reload(); say(msg); }
    catch { say(!moved ? "That did not save. Check your connection and try again." : edit ? "That rule was changed somewhere else since you opened it, so yours wasn't saved. Copy your words, then tap Cancel to see the newest rules." : "That rule was changed somewhere else, so nothing was removed. The newest rules are below."); if (moved && !edit) { setConfirm(null); style.reload(); } }
    setBusy(false);
  }
  const groups: Record<string, Rule[]> = {};
  for (const r of rules) { const g = GROUPS.includes(String(r.group)) ? String(r.group) : "Your rules"; (groups[g] = groups[g] || []).push(r); }
  return <div className="st-body">
    <p className="meta">{rules.length} rule{rules.length === 1 ? "" : "s"}. Safety rules stay locked.{nLearn ? ` Plus ${nLearn} lessons you saved with Learn from this.` : ""}</p>
    {GROUPS.map(g => {
      const list = groups[g] || [];
      if (!list.length && g !== "Your rules") return null;
      return <details key={g} className="st-grp" open={list.some(r => same(edit, r))}>
        <summary>{g} · {list.length}</summary>
        {!list.length ? <p className="meta">Rules you add without a section show up here.</p> : null}
        {list.map((r, i) => same(edit, r)
          ? <RuleForm key={i} rule={r} busy={busy} onCancel={() => { setEdit(null); style.reload(); }} onSave={(l, v, grp) => save(now => now.some(x => same(x, r)) ? now.map(x => same(x, r)
              ? { ...x, label: l, value: v, group: grp === "Your rules" ? undefined : grp, edited: today() } : x) : null, "Rule saved. Your team follows it from the next video.")} />
          : <div key={i} className="st-rule"><b>{s(r.label)}</b><span>{s(r.value)}</span>
            <div className="st-row">
              <button className="btn ghost" onClick={() => setEdit(r)}>Edit</button>
              {same(confirm, r)
                ? <button className="btn" disabled={busy} onClick={() => void save(now => now.some(x => same(x, r)) ? now.filter(x => !same(x, r)) : null, "Rule removed.")}>Tap again to remove</button>
                : <button className="btn ghost" onClick={() => setConfirm(r)}>Remove</button>}
            </div></div>)}
      </details>;
    })}
    <details className="st-grp"><summary>Add a rule</summary>
      <RuleForm busy={busy} onSave={(l, v, grp) => {
        const o: Rule = { label: l, value: v, added: today() }; if (grp !== "Your rules") o.group = grp;
        void save(now => now.concat([o]), "Rule saved. Your team follows it from the next video.");
      }} />
    </details>
  </div>;
}

function RuleForm({ rule, busy, onSave, onCancel }: { rule?: Rule; busy: boolean; onSave: (l: string, v: string, g: string) => void; onCancel?: () => void }) {
  const [l, setL] = useState(s(rule?.label)), [v, setV] = useState(s(rule?.value));
  const [g, setG] = useState(GROUPS.includes(String(rule?.group)) ? String(rule!.group) : "Your rules");
  const [err, setErr] = useState("");
  return <div className="st-rule form">
    <label>Short name<input maxLength={40} value={l} placeholder="Captions" onChange={e => setL(e.target.value)} /></label>
    <label>The rule<textarea rows={3} maxLength={400} value={v} placeholder="Never more than 3 words on screen at once" onChange={e => setV(e.target.value)} /></label>
    <label>Section<select value={g} onChange={e => setG(e.target.value)}>{GROUPS.map(x => <option key={x} value={x}>{x}</option>)}</select></label>
    {err ? <p className="warn">{err}</p> : null}
    <div className="st-row">
      <button className="btn" disabled={busy} onClick={() => { if (!l.trim() || !v.trim()) { setErr("Give the rule a short name and write the rule."); return; } onSave(l.trim(), v.trim(), g); }}>{rule ? "Save" : "Save rule"}</button>
      {onCancel ? <button className="btn ghost" onClick={onCancel}>Cancel</button> : null}
    </div>
  </div>;
}

/** What the AI Director can draw from in every version. The numbers are the real lists it is sent. */
function Mix() {
  const data = useLoad(() => loadCollection("styles"));
  if (!data.v) return <Loading err={data.err} />;
  const styles = data.v, many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
  const ideas: [string, string[]][] = [["Opening effects", catalog.effects.map(x => x.name)], ["Visuals", catalog.visuals.map(x => x.name)],
    ["Layouts", catalog.base.map(x => x.name)], ["Your saved styles", styles.map(x => s(x.name) || "Saved style")]];
  return <div className="st-body">
    <p>There is one style: the AI Director mixes everything and uses what fits each moment. It can draw on {many(catalog.effects.length, "opening effect")}, {many(catalog.visuals.length, "visual")}{styles.length ? `, ${many(catalog.base.length, "layout")} and ${many(styles.length, "saved style")}` : ` and ${many(catalog.base.length, "layout")}`}.</p>
    <details className="st-grp"><summary>What it can use</summary>
      {ideas.map(([t, l]) => l.length ? <div key={t}><h4>{t} ({l.length})</h4><div className="st-chips">{l.map((x, i) => <span key={i} className="st-chip">{x}</span>)}</div></div> : null)}
      <p className="meta">Comment thread, Email arrives, DM arrives and Inbox fan-out are used only once a keyword is marked Tested under Library, Footage.</p></details>
    <StyleMixer styles={styles} onSaved={data.reload} />
  </div>;
}

const STALE: Record<string, number> = { don: 30, editor: 16, coach: 30, stan: 192, joan: 192 };
const TEAM: [string, string, string, string[], string][] = [
  ["editor", "Editor", "Edits every clip you drop into 3 versions.", ["Your house style rules", "Editing lessons you saved"], "10:17am and 5:17pm"],
  ["", "AI Director", "Makes one finished video right after you upload, mixing whatever fits. Other styles when you ask.", ["Every effect and visual", "All your saved styles", "What you kept or changed before"], "Right after each upload"],
  ["don", "Don", "Writes 5 scripts a day with hooks, filming plans and captions.", ["Your content pillars rules", "Your growth playbook (GROWTHN)", "Hooks and script lessons you saved"], "6:47pm daily"],
  ["coach", "Coach", "Learns from your edits, picks and results every night, and keeps your saved lessons safe.", ["Every edit and pick you make", "Your results and leads per post", "Lessons you saved (never dropped)"], "10:13pm daily"],
  ["stan", "Stan and Peggy", "Turns your Reels into carousels and a Reel from each carousel.", ["Your carousel playbook", "Carousel lessons you saved"], "Wednesdays 1:13pm"],
  ["joan", "Joan", "Writes your weekly report and what to film next.", ["What posted and how it did", "Leads and sign-ups"], "Mondays 11:43am"],
];
const hoursSince = (t: unknown) => { const d = new Date(String(t)).getTime(); return isNaN(d) ? 1e9 : (Date.now() - d) / 3600000; };

function Team() {
  const data = useLoad(async () => ({ health: await loadCollection("health"), growth: await loadDoc("profile", "growth").catch(() => null) }));
  if (!data.v) return <Loading err={data.err} />;
  const growthN = Array.isArray(data.v.growth?.list) ? (data.v.growth!.list as unknown[]).length : 0;
  return <div className="st-body">
    {TEAM.map(t => {
      const d = t[0] ? data.v!.health.find(x => x.id === t[0]) : undefined;
      const bad = d?.ok === false, stale = !!d && !!STALE[t[0]] && hoursSince(d.at) > STALE[t[0]];
      return <div key={t[1]} className="st-team">
        <b><span className={"st-dot" + (bad || stale ? " bad" : d ? "" : " idle")} aria-hidden="true" />{t[1]}{bad || stale ? <span className="sr-only"> (needs a look)</span> : null}</b>
        <span>{t[2]}</span>
        <span className="meta">Reads: {t[3].join(", ").replace("GROWTHN", growthN + " tips")}</span>
        <span className="meta">Runs: {t[4]}</span>
        {d ? <span className="meta">{(bad ? "Last run had a problem: " : stale ? `Late. Last run ${ago(s(d.at))}: ` : `Last run ${ago(s(d.at))}: `) + s(d.note).slice(0, 180)}</span>
          : t[0] ? <span className="meta">No run recorded yet.</span> : null}
      </div>;
    })}
  </div>;
}

const LV: Record<string, string> = { proven: "Proven", leaning: "Leaning", testing: "Testing" };
const Level = ({ l }: { l: unknown }) => { const k = String(l || "testing").toLowerCase(); return <span className={"lv " + (LV[k] ? k : "testing")}>{LV[k] || "Testing"}</span>; };
function Group({ title, note, children }: { title: string; note?: string; children: React.ReactNode[] }) {
  if (!children.length) return null;
  return <div className="st-grp"><h3>{title}</h3>{note ? <p className="meta">{note}</p> : null}{children}</div>;
}
function Learned() {
  const data = useLoad(() => loadDoc("profile", "playbook").then(d => d || {}));
  if (!data.v) return <Loading err={data.err} />;
  const pb = data.v;
  if (!Object.keys(pb).length) return <p className="meta">Nothing yet. The Coach studies your edits, picks and results every night at 10:13pm and writes what it learns here.</p>;
  const log = arr(pb.log), last = log[log.length - 1];
  const rules = (list: unknown) => arr(list).map((r, i) => <div key={i} className="st-learn-item"><span>{s(r.rule)}<Level l={r.level} /></span>
    {r.why ? <span className="meta">Why: {s(r.why)}</span> : null}{r.evidence ? <span className="meta">Based on: {s(r.evidence)}</span> : null}</div>);
  return <div className="st-body">
    <p className="meta">Testing means one data point, not a fact yet.</p>
    {pb.updatedAt ? <p className="meta">Updated {ago(s(pb.updatedAt))}{pb.run ? ` (night ${s(pb.run)})` : ""}.</p> : null}
    {last?.line ? <p><b>Latest: </b>{s(last.line)}</p> : null}
    <Group title="For your edits" note="What the Editor does differently now.">{rules(pb.editor)}</Group>
    <Group title="For your scripts" note="What Don does differently now.">{rules(pb.don)}</Group>
    <Group title="Filming tips" note="Don puts these in your filming plans.">{rules(pb.film)}</Group>
    <Group title="What's winning" note="Built only from your own picks and your numbers. A part gets a winner once enough posts back it up.">{arr(pb.leaderboard).map((e, i) => {
      const top = arr(e.top);
      return <div key={i} className="st-learn-item"><span>{s(e.part)}: {e.leader ? s(e.leader) : "no winner yet"}</span>
        <span className="meta">{top.length ? top.map(t => `${s(t.option)} (${s(t.result)})`).join("; ") : "Not enough posts to compare."}</span></div>;
    })}</Group>
    <Group title="Testing next" note="One change at a time, so each result teaches something.">{arr(pb.tests).map((t, i) => <div key={i} className="st-learn-item"><span>{s(t.what)}</span>{t.how ? <span className="meta">{s(t.how)}</span> : null}</div>)}</Group>
    <Group title="Ideas the team will try" note="Used fewer than 2 times so far.">{arr(pb.explore).map((x, i) => <div key={i} className="st-learn-item"><span>{s(x.option)}{x.part ? ` (${s(x.part)})` : ""}</span>{x.why ? <span className="meta">{s(x.why)}</span> : null}</div>)}</Group>
    <Group title="Retired rules" note="Rules the Coach dropped, and why.">{arr(pb.retired).map((r, i) => <div key={i} className="st-learn-item"><span>{s(r.rule)}</span>{r.why ? <span className="meta">{s(r.why)}</span> : null}</div>)}</Group>
    <Group title="Night by night">{log.slice(-7).reverse().map((l, i) => <div key={i} className="st-learn-item"><span className="meta">{l.at ? ago(s(l.at)) : ""}</span><span>{s(l.line)}</span></div>)}</Group>
  </div>;
}

const GD: [string, string, string][] = [["colorgrade", "Color grading", "How the Editor grades a video when you pick a light grade, and the looks for music videos."],
  ["musicvideo", "Music video toolkit", "Cuts, transitions, effects and text from the music videos you sent. Pieces marked OK for AOB can go on credit videos."],
  ["higgsfield", "Higgsfield", "How your team makes AI clips with Higgsfield and keeps your credits safe."]];
const GD_LABEL: Record<string, string> = { order: "Steps in order", skin: "Skin", mood: "Color and mood", focus: "Keep the eye on you", ai: "Matching clips with AI", looks: "Named looks", autograde: "Auto grade starting point", match: "Matching every clip", recipes: "Recipes with exact settings", pacing: "Pacing", transitions: "Transitions", effects: "Effects", text: "Text and titles", openings: "Openings", filming: "Filming tips", connect: "Connecting it", credits: "Saving credits", elements: "Elements (saved characters, places, props)", prompts: "Writing the prompt", voice: "Voice and lip sync", tools: "Which tool for what", workflows: "Ways to use it", finish: "Finishing AI clips", apiTools: "What your team calls" };
const GD_SKIP = new Set(["note", "updatedAt", "status"]);
function GdItem({ x }: { x: unknown }) {
  if (x == null) return null;
  if (typeof x !== "object") return <li>{s(x)}</li>;
  const o = x as Record<string, unknown>, head = s(o.name || o.app || o.id);
  return <li>{head ? <b>{head}</b> : null}{["app", "how", "use", "values", "result", "why", "aob", "from", "steps", "seen"].map(k => {
    const v = o[k]; if (v == null || v === "" || (k === "app" && head === o.app)) return null;
    if (k === "steps" && Array.isArray(v)) return <ol key={k}>{v.map((t, i) => <li key={i}>{s(t)}</li>)}</ol>;
    if (k === "seen") return <span key={k} className="meta">Seen in {s(v)} of the videos</span>;
    if (k === "aob") return <span key={k} className="meta">{typeof v === "boolean" ? (v ? "OK on AOB videos" : "Music videos and personal footage only") : "For AOB: " + s(v)}</span>;
    if (k === "from") return <span key={k} className="meta">From: {s(v)}</span>;
    return <div key={k}>{s(v)}</div>;
  })}</li>;
}
function Guides() {
  const data = useLoad(async () => Object.fromEntries(await Promise.all(GD.map(async g => [g[0], await loadDoc("profile", g[0]).catch(() => null)] as const))));
  if (!data.v) return <Loading err={data.err} />;
  return <div className="st-body">
    <p className="meta">What your team learned from the videos you sent. The Editor and Don read these. Read-only here; send Claude a note to change one.</p>
    {GD.map(([id, title, what]) => {
      const d = data.v![id] as Record<string, unknown> | null;
      const keys = d ? [...Object.keys(GD_LABEL).filter(k => k in d), ...Object.keys(d).filter(k => !(k in GD_LABEL))].filter(k => !GD_SKIP.has(k)) : [];
      return <details key={id} className="gd-sec"><summary>{title}</summary><p className="meta">{what}</p>
        {!d ? <p className="meta">Not saved yet.</p> : <>
          {d.note ? <p>{s(d.note)}</p> : null}{d.updatedAt ? <p className="meta">Updated {s(d.updatedAt).slice(0, 10)}</p> : null}
          {keys.map(k => { const v = d[k]; return <div key={k}><h4>{GD_LABEL[k] || k}</h4>
            {Array.isArray(v) ? <ul>{v.map((x, i) => <GdItem key={i} x={x} />)}</ul>
              : v && typeof v === "object" ? <ul>{Object.entries(v as Record<string, unknown>).map(([kk, vv]) => Array.isArray(vv)
                ? <li key={kk}><b>{kk === "steps" ? "Steps" : kk === "targets" ? "Targets" : kk}</b><ul>{vv.map((x, i) => <GdItem key={i} x={x} />)}</ul></li>
                : <li key={kk}>{s(vv)}</li>)}</ul>
              : <p>{s(v)}</p>}</div>; })}
        </>}
      </details>;
    })}
  </div>;
}

const AI_ST: Record<string, string> = { suggested: "Waiting for a price", quoted: "Needs your OK", approved: "Approved, making next", making: "Making it", done: "Ready", failed: "Didn't work", skipped: "Skipped" };
// One place to ask for an AI clip (2027-01-02): Higgsfield on his credits, or the tools paid in dollars. Each keeps its own
// records and its own approval. `video`: the one picked when the page opens.
const EXTRA = [["Night city", "Night skyline with warm gold reflections and a slow camera push."], ["Film grain", "Subtle 35mm grain, soft highlights and warm natural skin tones."], ["Light trails", "Burgundy and gold light trails behind the subject. Keep the face clear."]];
function AiClips({ say, video }: { say: (m: string) => void; video: string }) {
  const data = useLoad(async () => ({ videos: await loadVideos(), reqs: await loadCollection("higgsfield"), hf: await loadDoc("profile", "higgsfield").catch(() => null) }));
  const [ask, setAsk] = useState(""), [source, setSource] = useState(video), [how, setHow] = useState("credits"), [len, setLen] = useState("5"), [from, setFrom] = useState("0");
  const [note, setNote] = useState(""), [used, setUsed] = useState("");
  const form = useRef<HTMLDivElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<{token: string; text: string} | null>(null);
  const [review, setReview] = useState("");
  const [arm, setArm] = useState(""); // delete: tap twice
  const undo = useRef<{ id: string; data: Record<string, unknown>; t: ReturnType<typeof setTimeout> } | null>(null);
  const [undoId, setUndoId] = useState("");
  const list = useMemo(() => (data.v?.reqs || []).slice().sort((a, b) => s(b.at).localeCompare(s(a.at))), [data.v]);
  const sources = (data.v?.videos || []).filter(v => v.upload?.id && v.upload.done !== false);
  const selected = sources.find(v => v.id === source), uploadId = selected?.upload?.id || "";
  const paid = usePaid(uploadId), opt = paid.opts.find(o => o.provider + "/" + o.model === how); // none: his credits
  if (!data.v) return <Loading err={data.err} />;
  const secs = Math.min(30, Math.max(1, Math.round(Number(len)) || 5)), start = Math.max(0, Math.round((parseFloat(from) || 0) * 10) / 10);
  function toolTo(x: string) { setHow(x); if (x === "credits" && !["5", "8", "10"].includes(len)) setLen(secs < 7 ? "5" : secs < 9 ? "8" : "10"); }
  const ideas = selected ? suggestions(selected) : [];
  function pick(x: Suggestion) {
    if (fromWords(opt)) toolTo("credits"); // a suggestion is about his own footage
    setAsk(x.prompt); setFrom(String(x.at)); setLen(String(x.seconds)); setNote(x.from === "director" ? "" : planNote(x.edits, x.effects)); setUsed(x.id);
    form.current?.scrollIntoView({ block: "center" }); form.current?.querySelector("textarea")?.focus({ preventScroll: true });
  }
  const st = (data.v.hf?.status || null) as Record<string, unknown> | null;
  const bal = st && typeof st.credits === "number" ? st.credits : null;
  async function save(snapshot: Doc, patch: Record<string, unknown>, msg: string) {
    if (busy) return; setBusy(true);
    try {
      const saved = await saveClipSnapshot(snapshot, patch);
      setReview(""); setEdit(null); data.reload();
      say(saved ? msg : "This request changed. Review the latest version and price.");
    }
    catch { say("That did not save. Check your connection and try again."); }
    setBusy(false);
  }
  async function submit() {
    const t = customPrompt(ask); if (!selected?.upload?.id || !t) { say("Say what the clip should show first."); return; }
    if (busy) return; setBusy(true);
    try {
      await addDoc("higgsfield", { videoId: selected.id, uploadId: selected.upload.id, title: ask.trim().slice(0, 80), ask: t, kind: "restyle", duration: parseInt(len, 10), startSeconds: start, aspect: "9:16", by: "Peezy", status: "suggested", ...(note.trim() ? { why: note.trim() } : {}), at: new Date().toISOString() });
      setAsk(""); setNote(""); setUsed(""); data.reload(); say("Saved. Your team prices it on its next check and it shows here with the cost.");
    } catch { say("That did not save. Check your connection and try again."); }
    setBusy(false);
  }
  async function remove(r: Doc) {
    if (arm !== r.id) { setArm(r.id); return; }
    setArm(""); setBusy(true);
    try {
      const copy = await deleteDoc("higgsfield", r);
      if (undo.current) clearTimeout(undo.current.t);
      undo.current = { id: r.id, data: copy, t: setTimeout(() => { undo.current = null; setUndoId(""); }, 30000) };
      setUndoId(r.id); data.reload(); say("AI clip request deleted.");
    } catch { say("That did not delete. Check your connection and try again."); }
    setBusy(false);
  }
  async function putBack() {
    const u = undo.current; if (!u) return;
    clearTimeout(u.t); undo.current = null; setUndoId("");
    try { await restoreDoc("higgsfield", u.id, u.data); data.reload(); say("Put back."); } catch { say("Couldn't put it back. Check your connection."); }
  }
  return <div className="st-body">
    <p className="meta">Choose an upload with one clear performer. Keep the same person in frame throughout. Check the original before approving credits.</p>
    <p><b>{st?.connected ? "Higgsfield connected. " : "Higgsfield not connected yet. "}</b>
      {bal !== null ? `Balance ${bal} credits${st?.checkedAt ? ` (checked ${s(st.checkedAt).slice(0, 10)})` : ""}. ` : ""}{st?.sampleQuote ? s(st.sampleQuote) + "." : ""}</p>
    {undoId ? <p className="say">Request deleted. <button className="link" onClick={() => void putBack()}>Undo</button></p> : null}
    <form className="stack" onSubmit={e => { e.preventDefault(); if (!opt) void submit(); }}>
      <label>Original footage<select required disabled={busy} value={selected ? source : ""} onChange={e => { setSource(e.target.value); if (used) { setAsk(""); setNote(""); setFrom("0"); setLen("5"); setUsed(""); } }}>
        <option value="">Choose an uploaded video</option>
        {sources.map(v => <option key={v.id} value={v.id}>{v.title || v.upload?.name || v.id}</option>)}
      </select></label>
      {video && !selected ? <p className="meta" role="status">That video's original footage isn't here. Pick another.</p> : null}
      {selected ? <a className="link" href={"#video/" + encodeURIComponent(selected.id)}>Open this video</a> : null}
      {ideas.length ? <section className="clip-ideas" aria-label="Suggested clips">
        <h2 className="clips-h">Suggested clips</h2>
        <p className="meta">{ideas[0].from === "plan" ? "Planned for this video." : ideas[0].from === "director" ? "From the AI Director, then starting points that fit most videos." : "Starting points that fit most videos. Check the start time."} Free. Pick one, then change anything.</p>
        {ideas.map(x => <div key={x.id} className="clip-idea">
          <p><b>{x.title}</b> · {when(x)}</p>
          <p>{x.prompt}</p>
          {x.edits ? <p className="meta">{x.from === "director" ? "Why" : "Edit"}: {x.edits}</p> : null}
          {x.effects ? <p className="meta">Effects: {x.effects}</p> : null}
          <button type="button" className="btn ghost" aria-label={"Use " + x.title} disabled={busy} onClick={() => pick(x)}>{used === x.id ? "Use it again" : "Use this"}</button>
        </div>)}
      </section> : null}
      <div ref={form} className="stack">
        <label>Make it with<select value={opt ? how : "credits"} disabled={busy} onChange={e => toolTo(e.target.value)}>
          <option value="credits">Higgsfield, with your credits</option>
          {paid.opts.map(o => <option key={o.provider + o.model} value={o.provider + "/" + o.model}>{`${o.label}, about ${money(about(o, secs))}`}</option>)}
        </select></label>
        <p className="meta">{opt ? `You get the price right away.${paid.budget ? ` This month: ${money(paid.budget.spent)} of ${money(paid.budget.cap)} used.` : ""}` : "Your team prices it on its next check. Then you approve it below."}
          {paid.err ? <> {paid.err} <button type="button" className="link" onClick={paid.reload}>Try again</button></> : null}</p>
        {fromWords(opt) ? <label>What should the new shot show?<textarea rows={3} value={ask} maxLength={1000} disabled={busy} placeholder="Slow push in on a city street at night, gold light on wet ground" onChange={e => setAsk(e.target.value)} /></label>
          : <PromptEditor by={opt?.provider === "runway" ? "Runway" : "Higgsfield"} value={ask} change={setAsk} disabled={busy} />}
        {opt?.provider === "runway" ? <div className="chips" role="group" aria-label="Add to the prompt">{EXTRA.map(([label, text]) => <button className="chip" key={label} type="button"
          disabled={busy || ask.includes(text) || ask.length + text.length + 1 > (fromWords(opt) ? 1000 : 600)} onClick={() => setAsk([ask.trim(), text].filter(Boolean).join(" "))}>+ {label}</button>)}</div> : null}
      </div>
      {opt ? null : <label>Edit and effects notes<textarea rows={3} maxLength={600} disabled={busy} value={note} onChange={e => setNote(e.target.value)} placeholder="Where it goes in the video, and what happens around it." /></label>}
      <label>Start at (seconds)<input type="number" inputMode="decimal" min={0} step={0.1} required disabled={busy} value={from} onChange={e => setFrom(e.target.value)} /></label>
      {opt ? <label>Length (1 to 30 seconds)<input type="number" inputMode="numeric" min={1} max={30} disabled={busy} value={len} onChange={e => setLen(e.target.value)} onBlur={() => setLen(String(secs))} /></label>
        : <label>Length<select value={len} disabled={busy} onChange={e => setLen(e.target.value)}>{[["5", "5 seconds"], ["8", "8 seconds"], ["10", "10 seconds"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>}
      {opt ? <PaidPrice key={JSON.stringify([uploadId, how, ask, start, secs])} uploadId={uploadId} opt={opt} text={ask} start={start} secs={secs} busy={busy} setBusy={setBusy}
          onStarted={() => { setAsk(""); setNote(""); setUsed(""); paid.refresh(); paid.reload(); say("Started. It shows below when it's done."); }} />
        : <button className="btn" type="submit" disabled={busy || !selected || !customPrompt(ask)}>Ask for a price</button>}
    </form>
    <h2 className="clips-h">Your clips</h2>
    {paid.listErr ? <p className="meta" role="status">Clips paid in dollars didn't load. <button className="link" onClick={paid.refresh}>Try again</button></p> : null}
    <PaidList uploadId={uploadId} items={paid.items} />
    {!list.length && !paid.items.length ? <p className="meta">No clips asked for yet.</p> : list.slice(0, 30).map(r => {
      const stt = s(r.status || "suggested"), cr = typeof r.credits === "number" ? r.credits : null, short = cr !== null && bal !== null && cr > bal;
      const original = sources.find(v => v.id === r.videoId && v.upload?.id === r.uploadId);
      const eligible = !!original && validPrompt(r.ask) && r.kind === "restyle";
      const from = typeof r.startSeconds === "number" ? r.startSeconds : null, range = from !== null && Number(r.duration) > 0 ? { start: from, seconds: Number(r.duration) } : {};
      const token = JSON.stringify([r.id, r.uploadId, r.ask, r.quoteAt, cr, r.model, from]);
      const editing = edit?.token === token;
      const url = (r.result as Record<string, unknown> | undefined)?.url;
      return <div key={r.id} className="ai-req">
        {original && <span className="meta">Original · {original.title || original.upload?.name || original.id}</span>}
        {!editing && eligible && (stt === "quoted" || stt === "done") && <SourceCheck checked={review === token} key={token} id={s(r.uploadId)} {...range} confirm={stt === "quoted" ? ok => setReview(ok ? token : "") : undefined} />}
        {eligible && stt === "quoted" && from === null ? <p className="meta">This request has no start time saved. Ask your team which seconds it covers before you approve.</p> : null}
        {!eligible && ["suggested","quoted"].includes(stt) && <p className="meta">Choose an upload and request a new performer effect above.</p>}
        {stt === "done" && <p className="meta">Compare face, movement and lip sync with the original before using this clip.</p>}
        <b>{s(r.title || r.ask || "AI clip")}<span className="ai-pill">{AI_ST[stt] || stt}</span></b>
        {eligible && ["suggested", "quoted"].includes(stt) && (editing && edit ?
          <div className="stack">
            <PromptEditor value={edit.text} reset={direction(r.ask)} disabled={busy} change={text => setEdit({ token, text })} />
            <p className="meta">Saving replaces this prompt and requests a new price. Nothing runs until you approve.</p>
            <button className="btn" disabled={busy || !customPrompt(edit.text) || customPrompt(edit.text) === r.ask}
              onClick={() => void save(r, revision(edit.text), "Prompt saved. Waiting for a new price.")}>Save and reprice</button>
            <button className="btn ghost" disabled={busy} onClick={() => setEdit(null)}>Cancel edit</button>
          </div> :
          <button className="btn ghost" disabled={busy}
            onClick={() => { setReview(""); setEdit({ token, text: direction(r.ask) }); }}>Edit prompt</button>)}
        {!editing && r.ask && r.ask !== r.title ? <span style={{overflowWrap:"anywhere"}}>{s(r.ask)}</span> : null}
        <span className="meta">{[r.by ? "Asked by " + s(r.by) : "", r.duration ? s(r.duration) + " s" + (from !== null ? " from " + from + " s" : "") : "", r.model ? s(r.model) : "", cr !== null ? cr + " credits" : "", r.at ? ago(s(r.at)) : ""].filter(Boolean).join(" · ")}</span>
        {r.why ? <span className="meta">{r.by === "Peezy" ? "Notes" : "Why"}: {s(r.why)}</span> : null}{r.note ? <span className="meta">{s(r.note)}</span> : null}
        {typeof url === "string" && /^https:\/\//.test(url) ? <WatchLink className="link" url={url}>{stt === "done" ? "Open the clip" : "Open the previous clip"}</WatchLink> : null}
        <div className="st-row" hidden={editing}>
          {!editing && eligible && stt === "quoted" && cr !== null && Number.isFinite(cr) && cr >= 0 ? <button className="btn" disabled={short || busy || review !== token} onClick={() => void save(r, { status: "approved", approvedCredits: cr, approvedAt: new Date().toISOString() }, "Approved. Your team makes it on its next check.")}>
            {short ? `Not enough credits (${cr})` : `Approve (${cr} credits)`}</button> : null}
          {!editing && ["suggested", "quoted", "approved"].includes(stt) ? <button className="btn ghost" disabled={busy} onClick={() => void save(r, { status: "skipped" }, "Skipped. Nothing will be made.")}>Skip</button> : null}
          {eligible && ["done", "failed", "skipped"].includes(stt) ? <button className="btn ghost" disabled={busy} onClick={() => void save(r, { status: "suggested", credits: null, note: "Asked again" }, "Asked again. It gets a new price on the next check.")}>Ask again</button> : null}
          {!editing && stt !== "approved" && stt !== "making" ? <button className={arm === r.id ? "btn" : "btn ghost"} disabled={busy} onClick={() => void remove(r)}>{arm === r.id ? "Tap again to delete" : "Delete"}</button> : null}
        </div>
      </div>;
    })}
  </div>;
}
