import { useEffect, useState } from "react";
import { SaveVideo } from "../screens/SaveVideo";
import { cutStatus, type Cut } from "../room/clips";
import { drawSlide } from "./cards";
import { fileName, handOver } from "../room/draw";
import { keep } from "../room/brain";
import type { Result, Slide, Work } from "../room/modes";
import { useKept, Words } from "../room/parts";
import { rework, workOf, type Post } from "../room/posts";
import { askLine } from "../room/ready";
import type { Lab } from "../room/Room";
import { moved, reading, slidesFrom } from "./beats";
import { whole } from "./hookKinds";

type Props = { lab: Lab; post: Post; w: Work };
const CUT_NAMES = ["Your script", "Hook first", "Slow burn"];
const setWork = (lab: Lab, post: Post) => (how: (w: Work) => Partial<Work>, done?: string) => lab.change(post.id, now => now.mode !== post.mode ? {} : rework(now, how), done);

/** 4 to 10 slides from the same script, drawn here and saved as pictures. No AI and no cost. */
export function Slides({ lab, post, w }: Props) {
  const set = setWork(lab, post), l = w.slides || [], [at, setAt] = useState(0), i = Math.min(at, l.length - 1), s = l[i], [pic, setPic] = useState(""), [busy, setBusy] = useState(false), key = JSON.stringify([s, i, l.length]);
  useEffect(() => { if (!s) return; let on = true, u = ""; drawSlide(s, i + 1, l.length).then(b => { if (on) setPic(u = URL.createObjectURL(b)); }, () => { if (on) setPic(""); }); return () => { on = false; if (u) setTimeout(() => URL.revokeObjectURL(u), 1000); }; }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const first = () => slidesFrom(w.kit?.cover || post.title, post.mode === "yap" && w.said ? [{ part: "point", text: w.said, point: "" }] : w.lines, w.kit?.keyword ? askLine(w.kit) : "");
  if (!s) return <><p>Turn this video into a carousel, using its own words.</p><button className="gold left" onClick={() => void set(() => ({ slides: first() }))}>Make the slides</button></>;
  const change = (p: Partial<Slide>) => set(w => ({ slides: (w.slides || []).map((x, j) => j === i ? { ...x, ...p } : x) })), blank = l.filter(x => !x.title && !x.text).length;
  async function save(all: boolean) { if (busy) return; setBusy(true); try { for (let k = all ? 0 : i; k < (all ? l.length : i + 1); k++) await handOver(await drawSlide(l[k], k + 1, l.length), fileName(post.title, `slide-${k + 1}.png`)); } catch { lab.tell("That slide didn't save. Try again."); } setBusy(false); }
  return <div className="sl"><div className="sl-tabs" role="group" aria-label="Slides">{l.map((_, k) => <button key={k} aria-pressed={k === i} aria-label={`Slide ${k + 1}`} onClick={() => setAt(k)}>{k + 1}</button>)}{l.length < 10 ? <button aria-label="Add a slide" onClick={() => void set(w => ({ slides: [...(w.slides || []).slice(0, i + 1), { title: "", text: "" }, ...(w.slides || []).slice(i + 1)] })).then(ok => { if (ok) setAt(i + 1); })}>+</button> : null}</div>
    {pic ? <img src={pic} alt={`Slide ${i + 1}: ${[s.title, s.text].filter(Boolean).join(". ") || "empty"}`} /> : <span className="sl-wait" />}
    <Words key={"t" + i + l.length} id={`${post.id}.slide.${i}.t`} saved={s.title} name="Slide title" hint="Title" rows={1} mic={false} save={title => change({ title: title.slice(0, 120) })} lab={lab} />
    <Words key={"x" + i + l.length} id={`${post.id}.slide.${i}.x`} saved={s.text} name="Slide words" hint="Words" rows={3} mic={false} save={text => change({ text: text.slice(0, 400) })} lab={lab} />
    <div className="r-row"><button className="line-btn" disabled={!i} onClick={() => void set(w => ({ slides: moved(w.slides || [], i, -1) })).then(ok => { if (ok) setAt(i - 1); })}>Earlier</button><button className="line-btn" disabled={i === l.length - 1} onClick={() => void set(w => ({ slides: moved(w.slides || [], i, 1) })).then(ok => { if (ok) setAt(i + 1); })}>Later</button>
      {l.length > 4 ? <button className="r-text" onClick={() => void set(w => ({ slides: (w.slides || []).filter((_, j) => j !== i) })).then(ok => { if (ok) lab.tell("Slide deleted.", () => void set(w => ({ slides: [...(w.slides || []).slice(0, i), s, ...(w.slides || []).slice(i)].slice(0, 10) }))); })}>Delete slide</button> : null}
      <button className="r-text" onClick={() => { const was = l; void set(() => ({ slides: first() })).then(ok => { if (ok) lab.tell("Slides started over.", () => void set(() => ({ slides: was }))); }); }}>Start over</button></div>
    {blank ? <p>{blank === 1 ? "1 slide is" : `${blank} slides are`} still empty.</p> : null}
    <div className="r-row"><button className="line-btn" onClick={() => void save(false)}>Save this slide</button><button className="line-btn" disabled={busy || !!blank} onClick={() => void save(true)}>{busy ? "Saving" : "Save all"}</button></div></div>;
}

/** Other cuts he asked for open a different way, so the ones he didn't pick can be tried on people who don't follow him. By hand: the Lab doesn't post. */
export function Trial({ lab, post, w }: Props) {
  const [cuts, setCuts] = useState<Cut[] | null>(null), [bad, setBad] = useState(false), id = w.clips?.id || "", load = () => { setBad(false); cutStatus(post.id, id).then(setCuts, () => setBad(true)); };
  useEffect(() => { if (id) load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const picked = w.cut ?? 0, others = (cuts || []).map((c, i) => ({ c, i })).filter(x => x.i !== picked), ready = others.filter(x => x.c.state === "done" && x.c.url);
  return <><p>Try your other openings on people who don't follow you yet.</p>
    {bad ? <div className="paper" role="alert"><p>Your cuts didn't load.</p><button className="line-btn" onClick={load}>Try again</button></div> : !cuts ? <p role="status">Loading</p> : ready.length ? <ul className="tr">{ready.map(({ c, i }) => <li key={i}><span><b>{c.name}</b><small>{c.about}</small></span><SaveVideo url={c.url} title={post.title} version={c.name} className="line-btn save" label="Save it" fresh={async () => (await cutStatus(post.id, id))[i].url} /></li>)}</ul>
      : <p>You only have one cut. To make another, undo the approval and tap Try another style.</p>}
    {ready.length ? <ol className="tr-how"><li>In Instagram, make a new Reel with the saved video.</li><li>Before you share it, turn on Trial. Don't see it? Your account doesn't have it yet.</li><li>Look at the numbers after a day, then share the one that won with everyone.</li></ol> : null}
    <Numbers lab={lab} post={post} w={w} trial /></>;
}

const ASKS = [["views", "Views"], ["saves", "Saves"], ["shares", "Shares"], ["follows", "Follows"]] as const;
/** Numbers he reads in Instagram and types in. An empty box stays "not recorded", never zero. */
export function Numbers({ lab, post, w, trial = false }: Props & { trial?: boolean }) {
  const mine = (w.results || []).filter(r => r.trial === trial), [cut, setCut] = useState(trial ? [0, 1, 2].find(i => i !== (w.cut ?? 0))! : w.cut ?? 0), was = mine.find(r => r.cut === cut), text = (r?: Result) => Object.fromEntries(ASKS.map(([k]) => [k, r?.[k] == null ? "" : String(r[k])])) as Record<typeof ASKS[number][0], string>;
  const [v, setV] = useState(text(was)), [wrong, setWrong] = useState(""); useEffect(() => { setV(text(was)); setWrong(""); }, [cut, JSON.stringify(was)]); // eslint-disable-line react-hooks/exhaustive-deps
  async function save(e: React.FormEvent) {
    e.preventDefault(); const odd = ASKS.find(([k]) => v[k].trim() && whole(v[k]) === null); if (odd) return setWrong(`“${v[odd[0]]}” isn't a number the Lab can read. Try 12,500 or 12.5k.`);
    if (whole(v.views) === null) return setWrong("Type the views at least."); setWrong("");
    const r: Result = { cut, trial, views: whole(v.views), saves: whole(v.saves), shares: whole(v.shares), follows: whole(v.follows), at: new Date().toISOString() };
    await setWork(lab, post)(w => ({ results: [...(w.results || []).filter(x => !(x.cut === cut && x.trial === trial)), r] }), "Numbers saved.");
  }
  const says = trial ? reading(mine, CUT_NAMES) : "";
  return <form className="nm" onSubmit={e => void save(e)}><h3>{trial ? "How did they do?" : "48 hours later"}</h3>
    {trial ? <div className="pair" role="group" aria-label="Which cut">{CUT_NAMES.map((n, i) => i === (w.cut ?? 0) ? null : <button type="button" key={i} aria-pressed={i === cut} onClick={() => setCut(i)}>{n}</button>)}</div> : null}
    <div className="nm-row">{ASKS.map(([k, name]) => <label key={k}>{name}<input inputMode="decimal" autoComplete="off" value={v[k]} onChange={e => setV({ ...v, [k]: e.target.value })} /></label>)}</div>
    {wrong ? <p role="alert">{wrong}</p> : null}<button className="line-btn left">{was ? "Update" : "Save the numbers"}</button>{was ? <small>Read {new Date(was.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</small> : null}{says ? <p className="nm-says">{says}</p> : null}</form>;
}

/** After it posted: the numbers, then one thing learned. Nothing reaches the brain until he keeps it. */
export function Debrief({ lab, post, w }: Props) {
  const r = (w.results || []).find(x => !x.trial), [say, setSay] = useKept("vault.learned." + post.id), [busy, setBusy] = useState(false);
  async function learn() {
    const text = say.trim(); if (busy || !text) return; setBusy(true);
    try { const undo = await keep([{ kind: "rule", mode: post.mode, title: ("From " + post.title).slice(0, 80), text: text.slice(0, 1500), use: "yes" }]); setSay(""); lab.tell("The Director uses it from now on.", () => void undo().then(() => lab.tell("Taken back out."), () => lab.tell("That didn't undo. Try again."))); } catch { lab.tell("That didn't save. Try again."); }
    setBusy(false);
  }
  return <section className="db"><Numbers lab={lab} post={post} w={w} />
    {r ? <><h3>What did it teach you?</h3><div className="r-line"><input aria-label="What it taught you" placeholder="One thing to do again, or stop" maxLength={400} value={say} onChange={e => setSay(e.target.value)} /><button className="gold" disabled={busy || !say.trim()} onClick={() => void learn()}>Keep it</button></div></> : <p>Read them in Instagram two days after it posts.</p>}</section>;
}
export const debriefOf = (post: Post) => (workOf(post).results || []).find(r => !r.trial);
