import { sourceVisualReady, verifiedVisualQuote, visualApprovalPatch, visualReset, visualRetrySafe } from "../../../supabase/functions/_shared/visualRunner.ts";
import { WatchLink } from "./WatchLink";
import { PromptEditor } from "./PromptEditor";
import { customPrompt, direction, validPrompt, revision } from "../../../supabase/functions/_shared/performer.ts";
import { SourceCheck } from "./SourceCheck";
import { StyleMixer } from "./StyleMixer";
import { read as readRoomPost, workOf as roomWork } from "../room/posts";
import { beatKey } from "../../../supabase/functions/_shared/visualPlacement";
import { useEffect, useMemo, useRef, useState } from "react";
import { catalog } from "../lib/catalog";
import { loadVideos } from "../lib/labDocs";
import { ago } from "../lib/inbox";
import {
  changeDoc, loadCollection, loadDoc, rowsOf, saveClipSnapshot, deleteVisualSnapshot, addDoc, deleteDoc, restoreDoc, today, type Doc,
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

export function YourStudio({ only, title, note }: { only: Tab[]; title: string; note: string }) {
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
      : tab === "guides" ? <Guides /> : <AiClips say={setSay} />}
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
  ["", "AI Director", "Plans 3 versions right after you upload, mixing whatever fits.", ["Every effect and visual", "All your saved styles", "What you kept or changed before"], "Right after each upload"],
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
// Room footage has a content upload ID but no classic video card. Resolve only the specific project.
async function roomOriginal(r: Record<string, unknown>) {
  if (typeof r.roomPostId !== "string" || typeof r.uploadId !== "string") return null;
  const doc = await loadDoc("room_posts", r.roomPostId);
  if (!doc) return null;
  const post = readRoomPost({ ...doc, id: r.roomPostId });
  const w=roomWork(post), shot=typeof r.beatIndex==="number" ? w.shots[r.beatIndex] : undefined;
  return post.mode === "cinematic" && w.clips?.id === r.uploadId && (!r.beatKey || (!!shot && !shot.locked && beatKey(shot)===r.beatKey)) ? post : null;
}
function AiClips({ say }: { say: (m: string) => void }) {
  const data = useLoad(async () => {
    const [videos, reqs, hf, health] = await Promise.all([loadVideos(), loadCollection("higgsfield"), loadDoc("profile", "higgsfield").catch(() => null),loadDoc("health","higgsfield").catch(()=>null)]);
    const recent = reqs.slice().sort((a,b)=>s(b.at).localeCompare(s(a.at))).slice(0,30);
    const rooms = new Map(await Promise.all(recent.filter(r=>typeof r.roomPostId === "string").map(async r=>[r.id,await roomOriginal(r).catch(()=>null)] as const)));
    return { videos,reqs,hf,rooms,health };
  });
  const [ask, setAsk] = useState(""), [source, setSource] = useState(""), [len, setLen] = useState("5"), [from, setFrom] = useState("0");
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<{token: string; text: string} | null>(null);
  const [review, setReview] = useState("");
  const [arm, setArm] = useState(""); // delete: tap twice
  const undo = useRef<{ id: string; data: Record<string, unknown>; t: ReturnType<typeof setTimeout> } | null>(null);
  const [undoId, setUndoId] = useState("");
  const list = useMemo(() => (data.v?.reqs || []).slice().sort((a, b) => s(b.at).localeCompare(s(a.at))), [data.v]);
  if (!data.v) return <Loading err={data.err} />;
  const sources = data.v.videos.filter(v => v.upload?.id && v.upload.done !== false);
  const selected = sources.find(v => v.id === source);
  const st = (data.v.hf?.status || null) as Record<string, unknown> | null;
  const bal = st && typeof st.credits === "number" ? st.credits : null;
  const sourceReady=sourceVisualReady(data.v.health);
  async function save(snapshot: Doc, patch: Record<string, unknown>, msg: string) {
    if (busy) return; setBusy(true);
    try {
      if(snapshot.roomPostId && ["suggested","approved"].includes(String(patch.status)) && !sourceVisualReady(await loadDoc("health","higgsfield").catch(()=>null))){say("AI source editing is not verified yet. No request was sent or approved.");setReview("");data.reload();return;}
      if (patch.status === "approved" && snapshot.roomPostId && !await roomOriginal(snapshot)) { say("The original project upload changed. Request a new quote from the current beat."); setReview(""); data.reload(); setBusy(false); return; }
      if(patch.status==="approved" && snapshot.roomPostId){
        const approval=visualApprovalPatch(snapshot,review,new Date().toISOString());
        if(!approval){say("This source-edit quote is missing, expired or changed. Request a fresh price.");setReview("");data.reload();return;}
        patch=approval;
      }
      const saved = await saveClipSnapshot(snapshot, patch);
      setReview(""); setEdit(null); data.reload();
      say(saved ? msg : "This request changed. Review the latest version and price.");
    }
    catch { say("That did not save. Check your connection and try again."); }
    finally { setBusy(false); }
  }
  async function submit() {
    const t = customPrompt(ask); if (!selected?.upload?.id || !t) { say("Say what the clip should show first."); return; }
    if (busy) return; setBusy(true);
    try {
      await addDoc("higgsfield", { videoId: selected.id, uploadId: selected.upload.id, title: ask.trim().slice(0, 80), ask: t, kind: "restyle", duration: parseInt(len, 10), startSeconds: Math.max(0, Math.round((parseFloat(from) || 0) * 10) / 10), aspect: "9:16", by: "Peezy", status: "suggested", at: new Date().toISOString() });
      setAsk(""); data.reload(); say("Saved. Your team prices it on its next check and it shows here with the cost.");
    } catch { say("That did not save. Check your connection and try again."); }
    setBusy(false);
  }
  async function remove(r: Doc) {
    if (arm !== r.id) { setArm(r.id); return; }
    setArm(""); setBusy(true);
    try {
      const copy = r.roomPostId?await deleteVisualSnapshot(r):await deleteDoc("higgsfield", r);
      if(!copy){say("This request changed. Review its latest status.");data.reload();return;}
      if (undo.current) clearTimeout(undo.current.t);
      undo.current = { id: r.id, data: copy, t: setTimeout(() => { undo.current = null; setUndoId(""); }, 30000) };
      setUndoId(r.id); data.reload(); say("AI clip request deleted.");
    } catch { say("That did not delete. Check your connection and try again."); }
    finally {setBusy(false);}
  }
  async function putBack() {
    const u = undo.current; if (!u) return;
    clearTimeout(u.t); undo.current = null; setUndoId("");
    try { await restoreDoc("higgsfield", u.id, u.data); data.reload(); say("Put back."); } catch { say("Couldn't put it back. Check your connection."); }
  }
  return <div className="st-body">
    <p className="meta">Choose an upload with one clear performer. Keep the same person in frame throughout. Check the original before approving credits.</p>
    <p><b>{st?.connected ? "Higgsfield connection reported. " : "Higgsfield not connected yet. "}</b>
      {bal !== null ? `Balance ${bal} credits${st?.checkedAt ? ` (checked ${s(st.checkedAt).slice(0, 10)})` : ""}. ` : ""}{st?.sampleQuote ? s(st.sampleQuote) + "." : ""}</p>
    <p className="meta">{data.v.health?.at ? (data.v.health.ok===true?"Runner last checked ":"Runner reported an issue ") + ago(s(data.v.health.at)) : "No runner check recorded."}</p>
    <p className="meta" role="status">{sourceReady?"Source-edit runner verified.":"AI angles and room cleanup are not verified yet. Real-shot recommendations remain available."}{!sourceReady ? <button type="button" className="link" disabled={busy} onClick={()=>data.reload()}>Check connection</button> : null}</p>
    {undoId ? <p className="say">Request deleted. <button className="link" onClick={() => void putBack()}>Undo</button></p> : null}
    <form className="stack" onSubmit={e => { e.preventDefault(); void submit(); }}>
      <label>Original footage<select required value={source} onChange={e => setSource(e.target.value)}>
        <option value="">Choose an uploaded video</option>
        {sources.map(v => <option key={v.id} value={v.id}>{v.title || v.upload?.name || v.id}</option>)}
      </select></label>
      <PromptEditor value={ask} change={setAsk} disabled={busy} />
      <label>Start at (seconds)<input type="number" inputMode="decimal" min={0} step={0.1} required value={from} onChange={e => setFrom(e.target.value)} /></label>
      <label>Length<select value={len} onChange={e => setLen(e.target.value)}>{[["5", "5 seconds"], ["8", "8 seconds"], ["10", "10 seconds"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      <button className="btn" type="submit" disabled={busy || !selected || !customPrompt(ask)}>Ask for a price</button>
    </form>
    {!list.length ? <p className="meta">No clips asked for yet.</p> : list.slice(0, 30).map(r => {
      const stt = s(r.status || "suggested"), cr = typeof r.credits === "number" ? r.credits : null, short = cr !== null && bal !== null && cr > bal;
      const original = sources.find(v => v.id === r.videoId && v.upload?.id === r.uploadId);
      const room = data.v?.rooms.get(r.id);
      const eligible = (!!original || !!room) && validPrompt(r.ask) && r.kind === "restyle";
      const from = typeof r.startSeconds === "number" ? r.startSeconds : null, range = from !== null && Number(r.duration) > 0 ? { start: from, seconds: Number(r.duration) } : {};
      const vault=!!r.roomPostId, vq=vault?verifiedVisualQuote(r,Date.now()):null;
      const quoteOK=!vault||!!vq, retryOK=!vault||visualRetrySafe(r), canRequest=!vault||sourceReady;
      const token = vq?.token || JSON.stringify([r.id, r.uploadId, r.ask, r.quoteAt, cr, r.model, from, r.duration, r.roomPostId, r.beatIndex, r.beatKey]);
      const editing = edit?.token === token;
      const url = (r.result as Record<string, unknown> | undefined)?.url;
      return <div key={r.id} className="ai-req">
        {original && <span className="meta">Original · {original.title || original.upload?.name || original.id}</span>}
        {room && <span className="meta">Creator Vault · {room.title}{typeof r.beatIndex === "number" ? " · beat " + (r.beatIndex + 1) : ""}</span>}
        {r.roomPostId && !room ? <p className="meta">Original project upload is unavailable. This request cannot be approved.</p> : null}
        {room && r.visualKind === "cleanup" && <p className="meta">Cosmetic AI visualization, not documentary evidence. Compare the room and performer with the original.</p>}
        {!editing && eligible && (stt === "quoted" || stt === "done") && <SourceCheck checked={review === token} key={token} id={s(r.uploadId)} {...range} confirm={stt === "quoted" && quoteOK && canRequest ? ok => setReview(ok ? token : "") : undefined} />}
        {vault && (stt==="quoted"||stt==="approved") && !quoteOK ? <p className="meta" role="status">Waiting for a verified price for this exact source, model and quality. No approval until the runner confirms it.</p>:null}
        {vault && !retryOK && stt==="failed" ? <p className="meta" role="status">A generation may already have been charged. Do not ask again until its job is reconciled.</p>:null}
        {vault && <span className="meta">{r.visualKind==="angle"?"Source video · camera angle":"Source video · room cleanup"} · {s((r.modelParamsHint as Record<string,unknown>|undefined)?.resolution||"quality not set")}</span>}
        {eligible && stt === "quoted" && from === null ? <p className="meta">This request has no start time saved. Ask your team which seconds it covers before you approve.</p> : null}
        {!eligible && ["suggested","quoted"].includes(stt) && <p className="meta">Choose an upload and request a new performer effect above.</p>}
        {stt === "done" && <p className="meta">Compare face, movement and lip sync with the original before using this clip.</p>}
        <b>{s(r.title || r.ask || "AI clip")}<span className="ai-pill">{AI_ST[stt] || stt}</span></b>
        {eligible && ["suggested", "quoted"].includes(stt) && (editing && edit ?
          <div className="stack">
            <PromptEditor value={edit.text} reset={direction(r.ask)} disabled={busy} change={text => setEdit({ token, text })} />
            <p className="meta">Saving replaces this prompt and requests a new price. Nothing runs until you approve.</p>
            <button className="btn" disabled={!canRequest || busy || !customPrompt(edit.text) || customPrompt(edit.text) === r.ask}
              onClick={() => void save(r, { ...revision(edit.text), ...(r.roomPostId ? visualReset(new Date().toISOString()) : {}) }, "Prompt saved. Waiting for a new price.")}>Save and reprice</button>
            <button className="btn ghost" disabled={busy} onClick={() => setEdit(null)}>Cancel edit</button>
          </div> :
          <button className="btn ghost" disabled={busy}
            onClick={() => { setReview(""); setEdit({ token, text: direction(r.ask) }); }}>Edit prompt</button>)}
        {!editing && r.ask && r.ask !== r.title ? <span style={{overflowWrap:"anywhere"}}>{s(r.ask)}</span> : null}
        <span className="meta">{[r.by ? "Asked by " + s(r.by) : "", r.duration ? s(r.duration) + " s" + (from !== null ? " from " + from + " s" : "") : "", r.model ? s(r.model) : "", cr !== null ? cr + " credits" : "", r.at ? ago(s(r.at)) : ""].filter(Boolean).join(" · ")}</span>
        {r.why ? <span className="meta">Why: {s(r.why)}</span> : null}{r.note ? <span className="meta">{s(r.note)}</span> : null}
        {typeof url === "string" && /^https:\/\//.test(url) ? <WatchLink className="link" url={url}>{stt === "done" ? "Open the clip" : "Open the previous clip"}</WatchLink> : null}
        <div className="st-row" hidden={editing}>
          {!editing && eligible && stt === "quoted" && quoteOK && cr !== null && Number.isFinite(cr) && cr >= 0 ? <button className="btn" disabled={!canRequest || short || busy || review !== token} onClick={() => void save(r, { status: "approved", approvedCredits: cr, approvedAt: new Date().toISOString() }, "Approved. Your team makes it on its next check.")}>
            {short ? `Not enough credits (${cr})` : `Approve (${cr} credits)`}</button> : null}
          {!editing && vault && eligible && (stt==="quoted"||stt==="approved") && !quoteOK && <button className="btn ghost" disabled={!canRequest||busy} onClick={()=>void save(r,{...visualReset(new Date().toISOString()),status:"suggested"},"Requested a new verified price.")}>Request fresh price</button>}
          {!editing && ["suggested", "quoted", "approved"].includes(stt) ? <button className="btn ghost" disabled={busy} onClick={() => void save(r, { status: "skipped" }, "Skipped. Nothing will be made.")}>Skip</button> : null}
          {eligible && retryOK && ["done", "failed", "skipped"].includes(stt) ? <button className="btn ghost" disabled={!canRequest||busy} onClick={() => void save(r, { status: "suggested", credits: null, note: "Asked again", ...(r.roomPostId ? visualReset(new Date().toISOString()) : {}) }, "Asked again. It gets a new price on the next check.")}>Ask again</button> : null}
          {!editing && stt !== "approved" && stt !== "making" && retryOK ? <button className={arm === r.id ? "btn" : "btn ghost"} disabled={busy} onClick={() => void remove(r)}>{arm === r.id ? "Tap again to delete" : "Delete"}</button> : null}
        </div>
      </div>;
    })}
  </div>;
}
