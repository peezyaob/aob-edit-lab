import { useEffect, useRef, useState, type FormEvent } from "react";
import { isDay, near } from "./dates";
import { VIDEOS } from "../lib/upload";
import { atLast, costOf, cutNow, hold, isFresh, isHeld, limitsOf, redoCut, SONG_COST, VIDEOS2, sendClips, startCut, useSending, watchCuts, type Another, type Check, type Cut, type Placed, type Reel } from "./clips";
import { make, question } from "./director";
import { SONG_STYLES } from "../../../supabase/functions/_shared/songEffects";
import { loadLooks } from "./looks";
import { SaveVideo } from "../screens/SaveVideo";
import { modeOf, stepsOf, type Choice, type Mode, type ModeId, type Shot, type Step, type Work } from "./modes";
import { comingUp, reach, rework, STAGE_SAYS, stageSays, STAGES, waiting, workOf, type Ask, type Post } from "./posts";
import { dayName } from "./ready";
import { dayFor, pillarOf, wants } from "./pillars";
import { Icon, ModeKeys, NAMELESS, NewIdea, PillarKeys, Stage, Still, useKept, Words } from "./parts";
import { Ready } from "./Ready";
import { FilmTips, SongDesk, songKey } from "./Song";
import { Mic } from "./speech";
import { Cussing, Reels, TalkTips, Ways } from "./Yap";
import { Beats } from "../vault/Beats";
import { Debrief } from "../vault/Kit";
import { songNeeds } from "../../../supabase/functions/_shared/song";
import { addSaved, Saved } from "./Saved";
import { HOUSE, keepLocked, left as notFilmed } from "../vault/beats";
import type { Lab } from "./Room";

export function Edit({ lab, id }: { lab: Lab; id: string }) {
  const post = lab.posts.find(p => p.id === id);
  return post ? <Desk lab={lab} post={post} /> : <Pick lab={lab} missing={!!id} />;
}

function Pick({ lab, missing }: { lab: Lab; missing: boolean }) {
  const [mode, setMode] = useState<ModeId>("cinematic"), all = [...comingUp(lab.posts), ...waiting(lab.posts), ...lab.posts.filter(p => p.stage === "posted")];
  return <div className="house choose"><h1>{missing ? "That video isn't here anymore" : "Pick a video"}</h1>
    <NewIdea lab={lab} mode={mode} setMode={setMode} button="Start" done={p => { location.hash = "edit/" + p.id; }} />
    <ul className="reel">{all.map(p => <li key={p.id}><a href={"#edit/" + p.id}><span className="r-frame"><Still mode={p.mode} /></span><span><b>{p.title}</b><small>{stageSays(p)}{p.postDate ? `, ${near(p.postDate, lab.today)}` : ""}</small></span></a></li>)}</ul></div>;
}

/** A step whose first pick is also the first line he says. */
const opens = (mode: Mode, step: Step) => mode.id !== "music" && (step.id === "hook" || step.kind === "script");
const opening = (mode: Mode, w: Work, text: string) => w.lines.map(l => l.part === mode.parts[0].id ? { ...l, text } : l);
/** The Director's one question comes before the script, until he answers or skips it. */
const asking = (step: Step, w: Work, skipped: boolean) => !!step.first && !w.lines.length && !skipped;
const empty = (step: Step, w: Work) => step.kind === "choice" ? !w.made[step.id] : step.kind === "script" ? !w.lines.length : step.kind === "shots" ? !w.shots.length : false;

/** The first cut starts by itself once everything it needs is in. Without the song, or an answer about the cussing, it waits for that. */
const begin = (lab: Lab, id: string) => cutNow(id, async () => {
  let post = null as Post | null; if (!await lab.change(id, now => { post = now; return {}; })) return null;
  const p = post as Post | null, w = p && workOf(p); if (!p || !w?.clips || w.from) return null;
  if (p.mode === "music") return songNeeds(w.song) ? null : { videoId: w.clips.id, kinds: VIDEOS2 };
  if (p.mode === "yap") return w.cuss ? { videoId: w.clips.id, cut: 0 } : null;
  await addSaved(lab, id); return { videoId: w.clips.id, cut: 0 };
});

/** His clips go up, and his cut starts by itself once they're in. */
export function sendTo(lab: Lab, post: Post, files: File[], have?: Work["clips"]) {
  hold(post.id, false);
  void sendClips(post.id, post.mode, post.title, files, have, clips => lab.change(post.id, now => { const { work } = rework({ ...now, mode: post.mode }, x => ({ clips, ...(x.roll && !have ? { roll: { ...x.roll, in: [] } } : {}) })); return { work, stage: reach(now.stage, "filmed") }; })).then(() => begin(lab, post.id));
}

/** One step at a time. The Lab's pick is already chosen, so Next goes all the way through. */
function Desk({ lab, post }: { lab: Lab; post: Post }) {
  const mode = modeOf(post.mode), w = workOf(post), [at, setAt] = useState(w.at), steps = stepsOf(mode, w), n = Math.max(0, steps.findIndex(s => s.id === at)), step = steps[n];
  const [busy, setBusy] = useState(""), [wrong, setWrong] = useState<Record<string, string>>({}), working = useRef(false), top = useRef<HTMLHeadingElement>(null), [skipped, setSkipped] = useState(false);
  const key = mode.id + "/" + step.id, ask = asking(step, w, skipped), set = (how: (w: Work) => Partial<Work>, done?: string) => lab.change(post.id, now => rework(now, how), done);
  async function write(swap?: number, first = ask && !w.question) {
    if (working.current) return; working.current = true; setBusy(key); setWrong(x => ({ ...x, [key]: "" }));
    try {
      const m = await (first ? question(post.id, step.id) : make(post.id, step.id, swap));
      if (first) await lab.change(post.id, now => now.mode !== mode.id ? {} : rework(now, () => ({ question: m.question || "" })));
      else { let old: Shot | null = null;
      await lab.change(post.id, now => now.mode !== mode.id ? {} : rework(now, w => swap !== undefined ? { shots: w.shots.map((s, i) => { if (i !== swap || !m.shots[0]) return s; old = s; return m.shots[0]; }) }
        : { ...(m.choices.length && step.kind !== "shots" ? { made: { ...w.made, [step.id]: m.choices }, picks: { ...w.picks, [step.id]: 0 } } : {}), ...(step.kind === "script" ? { lines: m.lines } : {}), ...(step.kind === "shots" ? { shots: keepLocked(w.shots, m.shots) } : {}),
          ...(step.id === "hook" && m.choices.length ? { lines: opening(mode, w, m.choices[0].name) } : {}) }));
      const back = old as Shot | null; if (back && swap !== undefined) lab.tell("New beat.", () => void set(w => ({ shots: w.shots.map((s, i) => i === swap ? back : s) }))); }
    } catch (e) { const says = e instanceof Error ? e.message : "That didn't work. Try again."; setWrong(x => ({ ...x, [key]: says })); if (swap !== undefined) lab.tell(says); }
    working.current = false; setBusy("");
  }
  // A look or effects still to choose: the cut waits until he reaches the last step.
  useEffect(() => atLast(post.id, step.kind === "watch"), [post.id, step.kind]);
  useEffect(() => { if (empty(step, w) && !(ask && w.question) && !wrong[key] && !busy) void write(); }, [key, busy, skipped]); // eslint-disable-line react-hooks/exhaustive-deps
  function go(i: number) { setAt(steps[i].id); requestAnimationFrame(() => { scrollTo(0, 0); top.current?.focus({ preventScroll: true }); }); }
  /** Saves where he is, and moves the video's stage along when a step finishes it. */
  async function next() {
    const to = steps[n + 1], stage = step.kind === "script" ? "script" as const : step.kind === "shots" && (!cuts || w.clips) ? "filmed" as const : "idea" as const;
    if (await lab.change(post.id, now => ({ ...rework(now, () => ({ at: to.id })), stage: reach(now.stage, stage) }))) go(n + 1);
  }
  const cuts = !(mode.id !== "cinematic" && !w.clips && STAGES.indexOf(post.stage) >= STAGES.indexOf("cut")), sending = useSending(post.id);
  /** His clips go up and he goes on to the cut, so nothing waits on the upload. */
  function film(files: File[], more = false) {
    if (!files.length) return;
    sendTo(lab, post, files, more ? w.clips : undefined);
    if (step.kind === "shots" && !more && files.length <= limitsOf(mode.id).most) go(n + 1);
  }
  const choose = (i: number) => void set(w => ({ picks: { ...w.picks, [step.id]: i }, ...(opens(mode, step) ? { lines: opening(mode, w, w.made[step.id][i].name) } : {}) }));
  /** An idea he taps becomes what the video is about, and its name if it had none. */
  const useIdea = (c: Choice) => lab.change(post.id, now => ({ ...rework(now, () => ({ brief: `${c.name}. ${c.note}` })), ...(now.title === NAMELESS ? { title: c.name.slice(0, 200) } : {}) }));
  const own = (text: string) => set(w => step.kind === "shots" ? { shots: [...w.shots, { text, line: "", on: "broll", how: "", screen: "", spot: "" }] }
    : { made: { ...w.made, [step.id]: [{ name: text, note: "", colors: [] }, ...(w.made[step.id] || []).slice(0, 2)] }, picks: { ...w.picks, [step.id]: 0 }, ...(opens(mode, step) ? { lines: opening(mode, w, text) } : {}) });
  const choices = w.made[step.id] || [], loading = busy === key && empty(step, w), said = step.kind === "script" && opens(mode, step) && choices.length > 0;
  return <div className="desk">
    <div className="titles"><Title lab={lab} post={post} /><a className="line-btn" href={"#talk/" + post.id}><Icon name="mic" />Talk it out</a></div>
    {steps.length > 1 ? <ol className="steps6" data-n={steps.length} aria-label={mode.name + " steps"}>{steps.map((s, i) => <li key={s.id}><button aria-current={i === n ? "step" : undefined} aria-label={`${i + 1}. ${s.name}`} onClick={() => go(i)}><span>{i + 1}</span><b>{s.name}</b></button></li>)}</ol> : null}
    {step.kind === "watch" && cuts ? <Screening key={w.clips?.id || ""} lab={lab} post={post} mode={mode} w={w} add={film} toSong={() => go(0)} /> : step.kind === "watch" ? <Watch lab={lab} post={post} mode={mode} /> : <div className="bench">
      <Stage className="side"><Still mode={mode.id} /></Stage>
      <section className="step" aria-busy={busy === key}>
        <h2 ref={top} tabIndex={-1}>{ask ? "Answer out loud" : step.title}</h2>
        {cuts && step.kind === "shots" ? <Clips id={post.id} mode={mode.id} n={w.clips?.n} add={film} /> : null}
        {mode.id === "cinematic" && step.kind === "shots" && w.shots.length ? <Saved lab={lab} post={post} w={w} /> : null}
        {mode.id === "music" && step.kind === "shots" ? <FilmTips /> : null}
        {n === 0 ? <ModeKeys value={post.mode} pick={m => { if (m !== post.mode) void lab.change(post.id, () => ({ mode: m })).then(ok => { if (ok) setAt(modeOf(m).steps[0].id); }); }} /> : null}
        {n === 0 && wants(post.mode) ? <PillarKeys lab={lab} value={post.pillar} pick={pillar => { if (pillar !== post.pillar) void lab.change(post.id, () => ({ pillar })); }} /> : null}
        {step.kind === "idea" && mode.id === "yap" ? <Ways talk={w.way === "talk"} pick={talk => void set(() => ({ way: talk ? "talk" : undefined }))} /> : null}
        {step.kind === "song" ? <SongDesk lab={lab} post={post} w={w} set={set} /> : null}
        {step.kind === "idea" || step.kind === "song" ? <Words key={key} id={post.id + "." + key} saved={w.brief} name="Tell it more" hint={step.kind === "song" ? "What it's about, or a story for the video" : w.way === "talk" ? "A topic or two, if you have them" : "Say it, or paste a script you have"} rows={step.kind === "song" ? 2 : 5} save={brief => set(() => ({ brief }))} lab={lab} /> : null}
        {step.kind === "idea" && step.ask && w.way !== "talk" ? <div className="ideas3">{choices.map((c, i) => <button key={i} onClick={() => void useIdea(c)}><b>{c.name}</b><small>{c.note}</small>{mode.id === "yap" && c.why ? <small className="you">{c.why}</small> : null}</button>)}
          <button className="line-btn" disabled={!!busy} onClick={() => void write()}>{busy === key ? "Thinking" : choices.length ? "Three more" : "Give me ideas"}</button></div> : null}
        {step.kind === "idea" && w.way === "talk" ? <TalkTips /> : null}
        {ask && w.question ? <div className="asked"><p>{w.question}</p><Words key={key + "said"} id={post.id + "." + key + ".said"} saved={w.said} name="Your answer" hint="Tap the mic and just talk" rows={6} save={said => set(() => ({ said }))} lab={lab} /></div> : null}
        {loading && !(ask && w.question) ? <p className="r-wait" role="status">{ask ? "Thinking of a question" : "Writing it"}</p> : null}
        {wrong[key] ? <div className="paper" role="alert"><p>{wrong[key]}</p><button className="line-btn" onClick={() => void write()}>Try again</button></div> : null}
        {choices.length && step.kind !== "idea" ? <div className="three" role="radiogroup" aria-label={step.title}>{choices.map((c, i) => <button key={i} role="radio" aria-checked={i === w.picks[step.id]} onClick={() => choose(i)}>
          {c.colors.length ? <span className="r-swatch" aria-hidden="true">{c.colors.map((h, j) => <i key={j} style={{ background: h }} />)}</span> : null}<b className={opens(mode, step) ? "spoken" : ""}>{c.name}</b>{c.note ? <small>{c.note}</small> : null}</button>)}</div> : null}
        {step.kind === "choice" && choices[w.picks[step.id] ?? 0]?.why ? <p className="r-why"><b>Why:</b> {choices[w.picks[step.id] ?? 0].why}</p> : null}
        {step.kind === "script" && w.lines.length ? <Script key={key} lab={lab} post={post} mode={mode} w={w} set={set} skip={said} /> : null}
        {step.kind === "script" && !w.lines.length && wrong[key] ? <button className="line-btn" onClick={() => void set(() => ({ lines: mode.parts.map(p => ({ part: p.id, text: p.name + ": ", point: "" })) }))}>Write it myself</button> : null}
        {step.kind === "shots" && w.shots.length ? <Beats lab={lab} post={post} w={w} busy={!!busy} set={set} swap={i => void write(i)} /> : null}
        {!loading && (step.kind === "choice" || step.kind === "shots") ? <Own key={key + "own"} id={post.id + "." + key} hint={step.kind === "shots" ? "Add a shot" : "Or say your own"} add={own} lab={lab} /> : null}
        {step.id === "look" && !loading ? <HouseLooks on={choices[w.picks[step.id] ?? 0]?.name} pick={h => void set(w => ({ made: { ...w.made, look: [{ name: h.name, note: h.note, colors: h.colors }, ...(w.made.look || []).filter(c => c.name !== h.name).slice(0, 2)] }, picks: { ...w.picks, look: 0 } }))} /> : null}
        {cuts && step.id === "look" && !loading ? <OwnColor lut={w.lut || ""} pick={lut => void set(() => ({ lut: lut || undefined }))} /> : null}
        <div className="r-row end">{n ? <button className="r-text" onClick={() => go(n - 1)}>Back</button> : null}{!empty(step, w) && step.ask && step.kind !== "idea" && !(mode.id === "music" && step.id === "look") ? <button className="r-text" disabled={!!busy} onClick={() => void write()}>{busy === key ? "Writing" : step.kind === "script" ? "Write it again" : step.kind === "shots" ? "New list" : "Three more"}</button> : null}
          {ask && w.question ? <><button className="r-text" disabled={!!busy} onClick={() => setSkipped(true)}>Skip</button><button className="gold" disabled={!!busy || !w.said} onClick={() => void lab.change(post.id, () => ({})).then(ok => { if (ok) void write(undefined, false); })}>{busy === key ? "Writing it" : "Write my script"}</button></> : cuts && step.kind === "shots" && !w.clips && !(sending && !sending.wrong) ? <><button className="r-text" onClick={() => go(n + 1)}>Later</button><AddClips label="Add my clips" className="gold r-file" add={film} /></>
            : <button className="gold" disabled={busy === key} onClick={() => void next()}>{step.kind === "shots" && !cuts ? "I filmed it" : "Next"}</button>}</div>
        {n === 0 ? <More lab={lab} post={post} /> : null}
      </section></div>}
  </div>;
}

/** Five looks that are always there. One tap makes it this video's look, and the Director cuts to it. */
const HouseLooks = ({ on, pick }: { on?: string; pick: (h: typeof HOUSE[number]) => void }) => <details className="hl" open={HOUSE.some(h => h.name === on)}><summary>House looks</summary><ul>{HOUSE.map(h => <li key={h.name}><button aria-pressed={on === h.name} onClick={() => pick(h)}><span className="r-swatch" aria-hidden="true">{h.colors.map(c => <i key={c} style={{ background: c }} />)}</span><b>{h.name}</b><small>{h.for}</small></button></li>)}</ul><a className="r-text r-file" href="#brain/niche">Videos you studied</a></details>;

/** His own looks beside the Director's color. Nothing shows until he has one, and a failed load blocks nothing. */
function OwnColor({ lut, pick }: { lut: string; pick: (id: string) => void }) {
  const [all, setAll] = useState<Awaited<ReturnType<typeof loadLooks>> | null>(null); useEffect(() => { loadLooks().then(setAll, () => undefined); }, []);
  if (!all) return null; const own = all.looks.some(l => l.id === lut);
  return <>{all.looks.length ? <div className="r-own"><b>Color</b><div className="pair" role="group" aria-label="Color"><button aria-pressed={!own} onClick={() => pick("")}>Director's pick</button>{all.looks.map(l => <button key={l.id} aria-pressed={l.id === lut} onClick={() => pick(l.id)}>{l.name}</button>)}</div></div> : null}
    {all.camera.profile === "dlogm" && !all.camera.lut ? <p>D-Log M clips will come out flat until DJI's file is in. <a className="r-text r-file" href="#brain/color">Add it</a></p> : null}</>;
}

function Title({ lab, post }: { lab: Lab; post: Post }) {
  const [title, setTitle] = useState(post.title); useEffect(() => setTitle(post.title), [post.title]);
  async function rename() { const t = title.trim(); if (!t) return setTitle(post.title); if (t !== post.title && !await lab.change(post.id, () => ({ title: t }), "Renamed.")) setTitle(t); }
  return <h1 data-title={title}><textarea aria-label="Title" rows={1} value={title} maxLength={200} onChange={e => setTitle(e.target.value.replace(/\n/g, " "))} onBlur={() => void rename()} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }} /></h1>;
}

function Own({ id, hint, add, lab }: { id: string; hint: string; add: (s: string) => Promise<boolean>; lab: Lab }) {
  const [text, setText] = useKept("room.own." + id);
  return <form className="r-line" onSubmit={e => { e.preventDefault(); const t = text.trim(); if (t) void add(t).then(ok => { if (ok) setText(""); }); }}><input aria-label={hint} value={text} maxLength={200} placeholder={hint} onChange={e => setText(e.target.value)} /><Mic value={text} set={s => setText(s.slice(0, 200))} tell={lab.tell} />{text.trim() ? <button className="line-btn">Add</button> : null}</form>;
}
function Script({ lab, post, mode, w, set, skip }: { lab: Lab; post: Post; mode: Mode; w: Work; set: (how: (w: Work) => Partial<Work>) => Promise<boolean>; skip: boolean }) {
  const field = w.form === "points" ? "point" as const : "text" as const;
  return <>{mode.id === "yap" ? <div className="pair" role="group" aria-label="How to read it">{(["script", "points"] as const).map(f => <button key={f} aria-pressed={w.form === f} onClick={() => void set(() => ({ form: f }))}>{f === "script" ? "Full script" : "Talking points"}</button>)}</div> : null}
    <div className="lines">{w.lines.filter(l => !(skip && l.part === mode.parts[0].id)).map(l => <div key={l.part + field}><Words id={`${post.id}.${mode.id}.${l.part}.${field}`} saved={l[field]} name={mode.parts.find(p => p.id === l.part)!.name} rows={Math.min(9, Math.ceil(l[field].length / 42) || 1)} lab={lab} mic={false}
      save={s => set(w => ({ lines: w.lines.map(x => x.part === l.part ? { ...x, [field]: s || x[field] } : x) }))} />{field === "text" && l.added?.length ? <small className="r-new"><b>New, not your words:</b> {l.added.join(" ")}</small> : null}</div>)}</div></>;
}

/** Changes he wants, by part of the video. Tap a part, say it, Add. */
function Changes({ lab, post, mode, cut }: { lab: Lab; post: Post; mode: Mode; cut?: number }) {
  const [partId, setPart] = useState(mode.parts[0].id), part = mode.parts.find(p => p.id === partId) || mode.parts[0], [say, setSay] = useKept("room.note." + post.id), mine = post.asks.filter(a => a.mode === mode.id && forCut(a, cut));
  const drop = (gone: Ask) => lab.change(post.id, now => ({ asks: now.asks.filter(a => !(a.mode === gone.mode && a.part === gone.part && a.text === gone.text && a.cut === gone.cut)) }));
  async function note(e: FormEvent) { e.preventDefault(); const text = say.trim(); if (!text) return lab.tell("Say the change first."); if (await lab.change(post.id, now => now.asks.some(a => a.mode === mode.id && a.part === part.id && a.text === text && a.cut === cut) ? {} : { asks: [...now.asks, { mode: mode.id, part: part.id, text, at: new Date().toISOString(), ...(cut === undefined ? {} : { cut }) }] })) setSay(""); }
  return <><div className="pair r-parts" role="group" aria-label="Part to change">{mode.parts.map(p => <button key={p.id} aria-pressed={p === part} onClick={() => setPart(p.id)}>{p.name}</button>)}</div>
    <form className="r-line" onSubmit={note}><input id="note" aria-label={`Change ${part.name}`} value={say} maxLength={400} placeholder={`Change the ${part.name.toLowerCase()}`} onChange={e => setSay(e.target.value)} /><Mic value={say} set={s => setSay(s.slice(0, 400))} tell={lab.tell} /><button className="line-btn">Add</button></form>
    {mine.length ? <ul className="asks">{mode.parts.flatMap(p => mine.filter(a => a.part === p.id).map(a => <li key={p.id + a.text}><span><b>{p.name}</b> {a.text}</span><button className="r-text" aria-label={`Remove: ${p.name}, ${a.text}`} onClick={() => void drop(a)}>Remove</button></li>))}</ul> : null}</>;
}
const forCut = (a: Ask, cut?: number) => cut === undefined || a.cut === undefined || a.cut === cut;
/** Approving also gives it the next open day of its pillar, so finished videos line up one a day by themselves. */
function Approve({ lab, post, quiet, cut }: { lab: Lab; post: Post; quiet?: boolean; cut?: number }) {
  const at = STAGES.indexOf(post.stage), back = at >= STAGES.indexOf("approved") ? STAGES[at - 1] : null;
  return <>{post.stage === "posted" ? <p className="r-now">Posted.</p> : quiet ? null : <button className="gold big" onClick={() => {
    const to = post.stage === "approved" ? "posted" as const : "approved" as const, day = to === "approved" && !post.postDate && pillarOf(lab.pillars, post) ? dayFor(lab.posts, lab.pillars, post, lab.today) : "";
    void lab.change(post.id, now => ({ stage: reach(now.stage, to), ...(cut !== undefined && to === "approved" ? rework(now, () => ({ cut })) : {}), ...(day && !now.postDate ? { postDate: day } : {}) }), to === "posted" ? "Posted." : day ? `Approved. It posts ${dayName(day)}.` : "Approved."); }}>{post.stage === "approved" ? "I posted it" : "Approve it"}</button>}
    {back ? <button className="r-text" onClick={() => void lab.change(post.id, () => ({ stage: back }), `Back to ${STAGE_SAYS[back]}.`)}>Undo {STAGE_SAYS[post.stage]}</button> : null}</>;
}
const AddClips = ({ label, className, add }: { label: string; className: string; add: (f: File[]) => void }) => <label className={className}>{label}<input type="file" accept={VIDEOS} multiple onChange={e => { const l = [...e.target.files || []]; e.target.value = ""; add(l); }} /></label>;
type Add = (f: File[], more?: boolean) => void;
/** How the raw clips are doing, and a way to send others. */
function Clips({ id, mode, n, add }: { id: string; mode: ModeId; n?: number; add: Add }) {
  const s = useSending(id);
  if (s?.wrong) return <div className="paper" role="alert"><p>{s.wrong}</p><AddClips label="Pick clips" className="line-btn r-file" add={f => add(f, s.more)} /></div>;
  if (s) return <div className="sending"><p role="status">{s.text}{s.part < 1 ? `, ${Math.floor(s.part * 100)}%` : ""}. Keep the Lab open.</p><progress max={1} value={s.part} aria-label="Upload" /></div>;
  return n ? <p className="sending">{n === 1 ? "1 clip is in." : `${n} clips are in.`} {n < limitsOf(mode).most ? <AddClips label="Add more" className="r-text r-file" add={f => add(f, true)} /> : null} <AddClips label="Start over" className="r-text r-file" add={f => add(f)} /></p> : null;
}

const SAYS: Record<Cut["state"], string> = { none: "Not made yet", working: "Cutting", done: "Ready", failed: "Didn't finish" };
/** The cuts of one video to switch between: a song's two videos, or the other ways to cut a Cinematic. */
const Cuts = ({ cuts, at, pick, music }: { cuts: Cut[]; at: number; pick: (n: number) => void; music?: boolean }) => <div className="cuts3" data-n={cuts.length} role="radiogroup" aria-label={music ? "Your videos" : "Ways to cut it"}>{cuts.map((c, n) => <button key={n} role="radio" aria-checked={n === at} data-state={c.state} onClick={() => pick(n)}><b>{c.name}</b><small>{c.about}</small><span className="is">{music && n === 1 && c.state === "none" ? "Comes next" : SAYS[c.state]}</span></button>)}</div>;
/** The last step: the Director makes one finished video from the raw clips. A Cinematic can be cut two other ways, only when he asks (owner, 2027-01-01). A yap is one cut, and a song gets two videos, wide and tall. A cut is only ever shown as ready when its own video is done. */
function Screening({ lab, post, mode, w, add, toSong }: { lab: Lab; post: Post; mode: Mode; w: Work; add: Add; toSong: () => void }) {
  const id = w.clips?.id || "", [cuts, setCuts] = useState<Cut[] | null>(null), [at, setAt] = useState<number | null>(w.cut ?? null), [wrong, setWrong] = useState(""), [busy, setBusy] = useState(false), [reels, setReels] = useState<Reel[]>([]), sending = useSending(post.id), alive = useRef(true), film = useRef<HTMLVideoElement>(null);
  // Until he picks one: the first that is ready, or the recommended one.
  // A yap has one cut here: the whole yap, or the one Reel this video is.
  const yap = mode.id === "yap", music = mode.id === "music", kinds = music ? VIDEOS2 : undefined, singing = useSending(songKey(post.id)), need = !music ? "" : singing && !singing.wrong ? "Your song is still uploading." : songNeeds(w.song), only = yap ? w.from?.cut ?? 0 : null, i = only ?? at ?? Math.max(0, cuts?.findIndex(c => c.state === "done") ?? 0), cut = cuts?.[i], these = only === null ? cuts : cut && [cut], working = !!these?.some(c => c.state === "working"), begun = !!these?.some(c => c.state !== "none"), free = !!cut?.free;
  const [styles, setStyles] = useState(false), [spare, setSpare] = useState<boolean[]>([]), [another, setAnother] = useState<Another | null>(null), of = i === 2 ? another?.of ?? 0 : i === 1 ? 1 : 0, tall = of === 1, ways = !yap && !music, watchable = !!cuts?.some(c => c.state === "done");
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  async function look() {
    try { const { cuts: l, reels, ...song } = await watchCuts(post.id, id, kinds); if (!alive.current) return; setWrong(""); setSpare(song.spare); setAnother(song.another); setReels(reels); setCuts(old => l.map((c, i) => { const o = old?.[i]; return o?.at && o.at === c.at && o.url && c.url ? { ...c, url: o.url } : c; }));
      const mine = only === null ? undefined : l[only];
      if ((mine ? mine.state === "done" : l.some(c => c.state === "done")) && (reach(post.stage, "cut") !== post.stage || (mine?.text && mine.text !== w.said))) void lab.change(post.id, now => ({ stage: reach(now.stage, "cut"), ...(mine?.named && now.title === NAMELESS ? { title: mine.named.slice(0, 200) } : {}), ...(mine?.text ? { ...rework(now, () => ({ said: mine.text })) } : {}) })); }
    catch (e) { if (alive.current) setWrong(e instanceof Error ? e.message : "Couldn't reach the Director."); }
  }
  useEffect(() => { if (id && !sending) void look(); }, [id, !sending]); // eslint-disable-line react-hooks/exhaustive-deps
  // Looking costs nothing. Only while the page is on screen.
  useEffect(() => { if (!working) return; const t = setInterval(() => { if (document.visibilityState === "visible") void look(); }, 8000); return () => clearInterval(t); }, [working, id]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = !need && !(yap && !w.cuss), still = !!id && !sending && !!cuts && !begun;
  useEffect(() => { if (still && set && isFresh(post.id)) void begin(lab, post.id); }, [still, set]); // eslint-disable-line react-hooks/exhaustive-deps
  async function start(one?: number, off?: string[], other?: { style: string; of: number }) {
    if (busy) return; setBusy(true); setWrong("");
    try { if (await lab.change(post.id, () => ({}))) { if (!begun && ways) await addSaved(lab, post.id); await (off && one !== undefined ? redoCut(post.id, id, one, off) : startCut(post.id, id, one, other)); await look(); if (other) { setAt(2); setStyles(false); } } } catch (e) { setWrong(e instanceof Error ? e.message : "That didn't work. Try again."); }
    setBusy(false);
  }
  /** One tap turns something found in the cut into a change. It still waits for his own tap to cut again. */
  const add1 = (c: Check) => lab.change(post.id, now => now.asks.some(a => a.mode === mode.id && a.part === c.part && a.text === c.ask && forCut(a, i)) ? {} : { asks: [...now.asks, { mode: mode.id, part: c.part, text: c.ask, at: new Date().toISOString(), cut: i }] }, "Added to your changes.");
  const play = (t: number) => { const v = film.current; if (v) { v.currentTime = t; v.scrollIntoView({ block: "nearest" }); } };
  const left = w.shots.some(s => s.done || s.state) ? notFilmed(w.shots) : [], fresh = async () => (await watchCuts(post.id, id, kinds)).cuts[i].url;
  const done = cut?.state === "done", news = done ? post.asks.filter(a => a.mode === mode.id && a.at > (cut.asked || cut.at) && forCut(a, i)) : [], wants = news.length > 0;
  if (!music && done && cut.url && STAGES.indexOf(post.stage) >= STAGES.indexOf("approved")) return <Ready more={yap && !w.from ? <Reels lab={lab} post={post} reels={reels} /> : null} lab={lab} post={post} w={w} cut={cut} fresh={fresh} date={<PostDate lab={lab} post={post} />} posted={<Approve lab={lab} post={post} />} />;
  return <div className="bench watching">
    <Stage className={music && !tall ? "r-cut wide" : "r-cut"}>{cut?.url ? <video key={i} ref={film} src={cut.url} controls playsInline preload="metadata" aria-label={cut.name} /> : <div className="r-poster"><Still mode={mode.id} /></div>}</Stage>
    <section className="step" aria-busy={working || busy}><h2>{!begun ? "Ready to cut" : music ? cuts!.every(c => c.state === "done") ? "Watch it" : working ? "Making your video" : "Your videos" : yap ? cut!.state === "done" ? "Watch it" : working ? "Cutting your yap" : w.from ? "Your Reel" : "Your yap" : cut!.state === "done" ? "Watch it" : cut!.state === "working" ? "Cutting your video" : cut!.state === "none" ? cut!.name : "Your video"}</h2>
      {w.from ? <p>From <a className="r-text r-file" href={"#edit/" + w.from.post}>{lab.posts.find(p => p.id === w.from!.post)?.title || "a longer yap"}</a></p> : null}
      {begun && music ? <Cuts cuts={cuts!} at={i} pick={setAt} music /> : null}
      {cut?.state === "working" ? <p className="r-wait" role="status">{cut.says}</p> : null}{working ? <p>You can close the Lab. It keeps going.</p> : null}
      {done && cut.note ? <p>{cut.note}</p> : null}{done && cut.missing ? <p className="miss"><b>Would make it better:</b> {cut.missing}</p> : null}
      {done ? <Found cut={cut} asks={news} add={post.stage === "posted" ? undefined : add1} /> : null}
      {!begun && id && left.length ? <div className="left"><p>{left.length === 1 ? `One shot isn't ticked. The cut works without it.` : `${left.length} shots aren't ticked. The cut works without them.`}</p><ul>{left.map((s, i) => <li key={i}>{s.text}</li>)}</ul></div> : null}
      {cut?.state === "failed" ? <p role="alert">That cut didn't finish. Your clips are safe.</p> : null}
      {wrong ? <div className="paper" role="alert"><p>{wrong}</p><button className="line-btn" onClick={() => void look()}>Try again</button></div> : null}
      {!id && !sending ? <><p>Add the clips you filmed. The Director does the rest.</p><AddClips label="Add my clips" className="gold big r-file" add={add} /></> : null}
      {yap && !w.from && (id || sending) && (!begun || cut?.state === "failed" || wants) ? <Cussing value={w.cuss} pick={cuss => void lab.change(post.id, now => rework(now, () => ({ cuss })))} /> : null}
      {!begun && (sending || id) && need ? <div className="paper"><p>{need}</p><button className="line-btn" onClick={toSong}>Go to the song</button></div> : null}
      {!begun && sending && !sending.wrong && !w.from ? <div className="pay"><p>{isHeld(post.id) ? "It waits for you to start it." : need || (yap && !w.cuss) ? "Your cut starts once that's done and your clips are in." : "Your cut starts by itself when your clips are in."}</p><button className="line-btn" onClick={() => hold(post.id, !isHeld(post.id))}>{isHeld(post.id) ? "Start it by itself" : "Wait, I have more clips"}</button><Cost n={1} song={music ? "both videos" : ""} /></div>
        : !begun && !wrong && (sending || id) ? <div className="pay"><button className="gold big" disabled={busy || !!sending || !!need || !cuts || (yap && !w.cuss)} onClick={() => void start(only ?? (music ? undefined : 0))}>{busy ? "Starting" : yap ? w.from ? "Make this Reel" : "Cut my yap" : "Make my video"}</button><Cost n={1} free={free} song={music ? "both videos" : ""} /></div> : null}
      {begun && !wrong && cut?.state === "failed" ? <div className="pay"><button className="gold big" disabled={busy} onClick={() => void start(i)}>{busy ? "Starting" : free ? "Try again" : "Cut it again"}</button><Cost n={1} free={free} song={music ? "both videos" : ""} /></div> : null}
      {!begun && ways && (id || sending) ? <Saved lab={lab} post={post} w={w} /> : null}
      {!begun && !w.from ? <Clips id={post.id} mode={mode.id} n={w.clips?.n} add={add} /> : null}
      {done ? <>{post.stage !== "posted" ? <Changes lab={lab} post={post} mode={mode} cut={i} /> : null}{wants ? <div className="pay"><button className="gold big" disabled={busy} onClick={() => void start(i)}>{busy ? "Starting" : "Make these changes"}</button><Cost n={1} song={music ? "this one" : ""} /></div> : null}
        <SaveVideo key={i} url={cut.url} title={post.title} version={yap ? "" : cut.name} className="line-btn save" label="Save the video" fresh={fresh} />
        {lab.edit && cut.url && !(music && !tall) ? <button className="line-btn" onClick={() => lab.edit!({ id: `cut-${post.id}-${i}-${cut.at.replace(/\W/g, "")}`, name: post.title, url: cut.url })}>Add effects</button> : null}</> : null}
      {done && music && post.stage === "posted" ? <Debrief lab={lab} post={post} w={w} /> : null}
      {done && !(music && cuts!.slice(0, 2).some(c => c.state === "working")) ? <Approve lab={lab} post={post} quiet={wants} cut={music ? undefined : i} /> : null}
      {begun && ways && (watchable || i > 0) ? <details className="reasons other-cuts" open={styles} onToggle={e => setStyles(e.currentTarget.open)}><summary>Try another style</summary>
        <p>Your video is the one called {cuts![w.cut ?? 0].name}. Another one is a new edit of the same clips.</p><Cuts cuts={cuts!} at={i} pick={setAt} />
        {cut?.state === "none" && !wrong ? <div className="pay"><button className="gold big" disabled={busy} onClick={() => void start(i)}>{busy ? "Starting" : `Make ${cut.name}`}</button><Cost n={1} /></div> : null}</details> : null}
      {done && music && !wants ? <details className="reasons other-cuts" open={styles} onToggle={e => setStyles(e.currentTarget.open)}><summary>Try another style</summary>
        <p>{cuts![2]?.state === "working" ? `${cuts![2].name} is being made. You can ask for another one when it's done.` : `The same song and clips, edited another way. ${tall ? "It makes a Reel" : "It makes a full video"}, and your two videos stay.${cuts![2] ? ` It takes the place of ${cuts![2].name}.` : ""}`}</p>
        {cuts![2]?.state === "working" ? null : <div className="pay"><div className="song-styles">{SONG_STYLES.map(s => <button key={s.id} disabled={busy} onClick={() => void start(2, undefined, { style: s.id, of })}><b>{s.name}</b><small>{s.about[0].toUpperCase() + s.about.slice(1)}</small></button>)}</div>{spare[of] ? <small className="cost">Free. It uses the answer you already paid for.</small> : <Cost n={1} song="this one" />}</div>}</details> : null}
      {done && yap && !w.from && !wants ? <Reels lab={lab} post={post} reels={reels} /> : null}
      {done && cut.touches?.length ? <Added key={i + cut.at} list={cut.touches} play={play} busy={busy} redo={post.stage === "posted" ? undefined : off => void start(i, off)} /> : null}
      {done && cut.rows?.some(r => r.why) ? <Reasons rows={cut.rows} mode={mode} play={play} /> : null}
      <More lab={lab} post={post} /></section></div>;
}
const Cost = ({ n, free, song }: { n: number; free?: boolean; /** Music video: what the price is for. */ song?: string }) => free ? <small className="cost">Free. The Director already found it.</small> : song ? <small className="cost">{SONG_COST} for {song}. It's an estimate: a longer song or more clips cost more.</small> : <small className="cost">{costOf(n)} for {n === 1 ? "this video" : `${n} videos`}. It's an estimate: longer footage costs more.</small>;

/** What the check found in the finished cut: a line missing or twice, a part he didn't ask to change, a shot no clip has. */
function Found({ cut, asks, add }: { cut: Cut; asks: Ask[]; add?: (c: Check) => unknown }) {
  const checks = cut.checks || [], unseen = cut.unseen || []; if (!checks.length && !unseen.length) return null;
  return <div className="found"><h3>Worth a look</h3><ul>{checks.map((c, i) => <li key={i}><span>{c.says}</span>{c.ask && add ? asks.some(a => a.part === c.part && a.text === c.ask) ? <small>Added</small> : <button className="r-text" aria-label={"Fix it: " + c.says} onClick={() => void add(c)}>Fix it</button> : null}</li>)}
    {unseen.map((s, i) => <li key={"u" + i}><span>Not in your clips: {s}</span></li>)}</ul></div>;
}
const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
/** The sounds and effects the Director placed by itself. Closed until he wants it. He takes off what he doesn't like and the same cut is made again, free. */
function Added({ list, play, busy, redo }: { list: Placed[]; play: (t: number) => void; busy: boolean; redo?: (off: string[]) => void }) {
  const [off, setOff] = useState(() => list.filter(x => x.off).map(x => x.key)), was = list.filter(x => x.off).length, changed = off.length !== was || list.some(x => x.off !== off.includes(x.key));
  const n = (k: Placed["kind"]) => { const c = list.filter(x => x.kind === k && !x.off).length; return c ? `${c} ${k}${c > 1 ? "s" : ""}` : ""; };
  return <details className="reasons added"><summary>{was < list.length ? `${[n("effect"), n("sound")].filter(Boolean).join(" and ")} the Director added` : "The Director's effects and sounds are off"}</summary><ol>{list.map(x => <li key={x.key} data-off={off.includes(x.key) || undefined}><button onClick={() => play(x.at)}><b>{clock(x.at)}</b><span><small>{x.kind === "sound" ? "Sound" : "Effect"}</small>{x.name}{x.why ? <em>{x.why}</em> : null}</span></button>
    {redo ? <button className="r-text" aria-label={`${off.includes(x.key) ? "Put back" : "Take off"}: ${x.name} at ${clock(x.at)}`} onClick={() => setOff(l => l.includes(x.key) ? l.filter(k => k !== x.key) : [...l, x.key])}>{off.includes(x.key) ? "Put back" : "Take off"}</button> : null}</li>)}</ol>
    {redo && changed ? <div className="pay"><button className="gold big" disabled={busy} onClick={() => redo(off)}>{busy ? "Starting" : "Make it again"}</button><small className="cost">Free. Same cut, and nothing else changes.</small></div> : null}</details>;
}
/** Why each piece is there. Closed until he wants it; a tap jumps the video to that moment. */
function Reasons({ rows, mode, play }: { rows: NonNullable<Cut["rows"]>; mode: Mode; play: (t: number) => void }) {
  let t = 0; const at = rows.map(r => { const s = t; t += r.seconds; return s; });
  return <details className="reasons"><summary>Why it's cut this way</summary><ol>{rows.map((r, i) => r.why ? <li key={i}><button onClick={() => play(at[i])}><b>{clock(at[i])}</b><span>{mode.parts.find(p => p.id === r.part)?.name ? <small>{mode.parts.find(p => p.id === r.part)!.name}</small> : null}{r.why}</span></button></li> : null)}</ol></details>;
}

/** The last step for the modes the Director can't cut yet: a finished cut is opened from the device. */
function Watch({ lab, post, mode }: { lab: Lab; post: Post; mode: Mode }) {
  const [file, setFile] = useState<{ url: string; name: string } | null>(null), [unplayable, setUnplayable] = useState(false);
  useEffect(() => () => { if (file) URL.revokeObjectURL(file.url); }, [file]);
  return <div className="bench watching">
    <Stage className="r-cut">{file && !unplayable ? <video src={file.url} controls playsInline onError={() => setUnplayable(true)} /> : <div className="r-poster"><Still mode={mode.id} /></div>}</Stage>
    <section className="step"><h2>Watch the cut</h2>
      <p role="status">{unplayable ? "This browser can't play that video. Try an .mp4." : file ? file.name : `The Director can't cut in here yet for ${mode.name}. Open your own cut to watch it.`}</p>
      <label className="line-btn r-file">{file ? "Open another" : "Open a video"}<input type="file" accept="video/*" onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; if (f) { setUnplayable(false); setFile({ url: URL.createObjectURL(f), name: f.name }); } }} /></label>
      {post.stage === "posted" ? <Debrief lab={lab} post={post} w={workOf(post)} /> : <Changes lab={lab} post={post} mode={mode} />}<Approve lab={lab} post={post} />
      <More lab={lab} post={post} /></section></div>;
}
function More({ lab, post }: { lab: Lab; post: Post }) {
  const [sure, setSure] = useState(false);
  return <div className="r-more"><PostDate lab={lab} post={post} /><button className="r-text r-danger" onBlur={() => setSure(false)} onClick={() => sure ? void lab.remove(post) : setSure(true)}>{sure ? "Tap again to delete" : "Delete"}</button></div>;
}

/** Typing a date passes through half-typed ones, so it saves a moment after the last change, or on leaving. */
function PostDate({ lab, post }: { lab: Lab; post: Post }) {
  const [date, setDate] = useState(post.postDate), wait = useRef<ReturnType<typeof setTimeout>>(undefined), save = useRef<(() => void) | null>(null);
  useEffect(() => { if (!save.current) setDate(post.postDate); }, [post.postDate]);
  useEffect(() => () => { clearTimeout(wait.current); save.current?.(); }, []);
  function change(d: string) {
    setDate(d); clearTimeout(wait.current); save.current = null;
    if ((d && !isDay(d)) || d === post.postDate) return;
    save.current = () => { save.current = null; void lab.change(post.id, () => ({ postDate: d }), d ? "Date saved." : "Back with your ideas, no date.").then(ok => { if (!ok) setDate(post.postDate); }); };
    wait.current = setTimeout(() => save.current?.(), 700);
  }
  return <label className="date">Post date<input type="date" value={date} onChange={e => change(e.target.value)} onBlur={() => { clearTimeout(wait.current); save.current?.(); if (date && !isDay(date)) setDate(post.postDate); }} /></label>;
}
