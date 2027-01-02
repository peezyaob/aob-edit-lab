import { useEffect, useMemo, useState } from "react";
import { loadCollection } from "../lib/studioDocs";
import { fileName, handOver } from "../room/draw";
import { CARDS, type Card, type Shot, type Work } from "../room/modes";
import { Icon as Glyph, Words } from "../room/parts";
import type { Post } from "../room/posts";
import type { Lab } from "../room/Room";
import { Icon } from "../screens/icons";
import { about, CARD_NAMES, find, left, MARKS, mark, matches, moved, picturePrompt, respoken, seconds, whole, type Clip } from "./beats";
import { allowed, cleanRoll, type Roll } from "../../../supabase/functions/_shared/broll";
import { asClip, fitsNow, putIn } from "./broll";
import { drawCard } from "./cards";
import { Shoot } from "./Shoot";

type Props = { lab: Lab; post: Post; w: Work; busy: boolean; set: (how: (w: Work) => Partial<Work>, done?: string) => Promise<boolean>; swap: (i: number) => void };
const tag = (s: Shot) => s.on === "camera" ? "You talking" : "B-roll";
const state = (s: Shot) => s.done ? "Filmed" : s.state === "again" ? "Film again" : s.state === "skip" ? "Skipped" : s.clip ? "You have a clip" : "";

/** The plan, beat by beat: what he says kept apart from how to film it, the same beats as pictures, and the way into shoot mode. */
export function Beats({ lab, post, w, busy, set, swap }: Props) {
  const [view, setView] = useState<"beats" | "board">("beats"), [open, setOpen] = useState(-1), [film, setFilm] = useState(false), [rolls, setRolls] = useState<Roll[]>([]), clips = useMemo(() => rolls.filter(allowed).map(asClip), [rolls]), fits = fitsNow(w.shots, rolls, w.roll?.off), music = post.mode === "music", todo = left(w.shots), long = music ? null : whole(w.lines);
  useEffect(() => { loadCollection("broll").then(l => setRolls(l.map(cleanRoll)), () => undefined); }, []);
  /** Changes one beat on the newest saved list, found by its own words. */
  const change = (i: number, was: Shot, how: (s: Shot) => Shot, done?: string) => set(now => { const at = find(now.shots, i, was); return at < 0 ? {} : { shots: now.shots.map((s, j) => j === at ? how(s) : s) }; }, done);
  const speak = (i: number, was: Shot, line: string) => set(now => { const at = find(now.shots, i, was); return at < 0 ? {} : { shots: now.shots.map((s, j) => j === at ? { ...s, line } : s), lines: music ? now.lines : respoken(now.lines, was.line, line) }; });
  function drop(i: number, was: Shot) { void set(now => { const at = find(now.shots, i, was); return at < 0 ? {} : { shots: now.shots.filter((_, j) => j !== at) }; }).then(ok => { if (ok) { setOpen(-1); lab.tell("Beat deleted.", () => void set(now => ({ shots: [...now.shots.slice(0, i), was, ...now.shots.slice(i)] }))); } }); }
  const move = (i: number, was: Shot, by: -1 | 1) => void set(now => ({ shots: moved(now.shots, find(now.shots, i, was), by) })).then(ok => { if (ok) setOpen(o => o === i ? i + by : o); });
  return <div className="bt">
    <div className="bt-top"><div className="pair" role="group" aria-label="Show">{([["beats", "Beats"], ["board", "Storyboard"]] as const).map(([id, name]) => <button key={id} aria-pressed={view === id} onClick={() => setView(id)}>{name}</button>)}</div>
      <button className="gold" onClick={() => setFilm(true)}>{todo.length < w.shots.length && todo.length ? "Keep filming" : "Shoot mode"}</button></div>
    <p className="bt-sum">{w.shots.length} beats{long ? `, ${about(long)} of talking` : ""}, {todo.length ? `${todo.length} to film` : "all filmed"}</p>
    {fits.length ? <p className="bt-clip"><span><b>{fits.length === 1 ? "You already have a clip for one of these shots." : `You already have clips for ${fits.length} of these shots.`}</b> {fits.map(f => f.roll.desc).join(". ")}.</span><button className="line-btn" onClick={() => { const was = w.shots; void set(now => ({ shots: putIn(now.shots, fits) })).then(ok => { if (ok) lab.tell(fits.length === 1 ? "Added to your shot list." : `${fits.length} clips added to your shot list.`, () => void set(() => ({ shots: was }))); }); }}>{fits.length === 1 ? "Use it" : "Use them"}</button></p> : null}
    {view === "beats" ? <ol className="bt-list">{w.shots.map((s, i) => { const time = music ? null : seconds(s.line); return <li key={i + s.text} data-on={s.on} data-locked={s.locked || undefined}>
      {s.spot && s.spot !== w.shots[i - 1]?.spot ? <h3>{s.spot}</h3> : null}
      <div className="bt-row"><label className="bt-tick"><input type="checkbox" checked={!!s.done} aria-label={"Filmed: " + s.text} onChange={e => { const on = e.target.checked; void change(i, s, x => mark(x, on ? "done" : "open")); }} /></label>
        <button className="bt-open" aria-expanded={open === i} onClick={() => setOpen(open === i ? -1 : i)}><span className="bt-tags"><em>{tag(s)}</em>{time ? <small>{about(time)}</small> : null}{s.locked ? <small><Glyph name="lock" />Locked</small> : null}{state(s) && !s.done ? <small>{state(s)}</small> : null}</span>
          {s.line ? <b className="bt-say">{s.line}</b> : null}<span className="bt-what">{s.text}</span>{s.screen ? <span className="bt-screen">{s.screen}</span> : null}</button></div>
      {open === i ? <Beat lab={lab} post={post} s={s} i={i} last={w.shots.length - 1} busy={busy} clips={clips} change={(how, done) => change(i, s, how, done)} speak={l => speak(i, s, l)} swap={() => swap(i)} drop={() => drop(i, s)} move={by => move(i, s, by)} /> : null}</li>; })}</ol>
      : <Board lab={lab} post={post} w={w} change={change} />}
    {film ? <Shoot lab={lab} title={post.title} todos={w.shots.map((shot, i) => ({ post, i, shot }))} script={w.lines.map(l => w.form === "points" && l.point ? l.point : l.text)} onClose={() => setFilm(false)} /> : null}
  </div>;
}

function Beat({ lab, post, s, i, last, busy, clips, change, speak, swap, drop, move }: { lab: Lab; post: Post; s: Shot; i: number; last: number; busy: boolean; clips: Clip[]; change: (how: (s: Shot) => Shot, done?: string) => Promise<boolean>; speak: (line: string) => Promise<boolean>; swap: () => void; drop: () => void; move: (by: -1 | 1) => void }) {
  const [no, setNo] = useState<string[]>([]), id = `${post.id}.beat.${i}`, fit = s.on === "broll" && !s.clip ? matches(s, clips).filter(m => !no.includes(m.clip.id)) : [];
  // Only what the plan has filled in shows. Decided once, so a box never jumps while he types in it.
  const [shown] = useState(() => MARKS.map(m => m[0]).filter(k => k === "text" || !!s[k]));
  const field = ([key, name, hint]: typeof MARKS[number]) => <div key={key} className={"bt-f is-" + key}><b>{name}</b><Words id={`${id}.${key}`} saved={s[key] || ""} name={name} hint={hint} rows={1} save={t => key === "text" && !t ? Promise.resolve(false) : change(x => ({ ...x, [key]: t }))} lab={lab} mic={false} /></div>;
  return <div className="bt-edit">{s.locked ? <p>Locked. A new list leaves it alone.</p> : <>
      {post.mode === "music" ? null : <div className="bt-f is-say"><b>You say</b><Words id={id + ".line"} saved={s.line} name="You say" hint="Nothing, only a picture" rows={2} save={speak} lab={lab} mic={false} /></div>}
      {MARKS.filter(m => shown.includes(m[0])).map(field)}{MARKS.length > shown.length ? <details><summary>Add more</summary>{MARKS.filter(m => !shown.includes(m[0])).map(field)}</details> : null}
      <div className="pair" role="group" aria-label="Who is on screen">{(["camera", "broll"] as const).map(on => <button key={on} aria-pressed={s.on === on} onClick={() => void change(x => ({ ...x, on }))}>{on === "camera" ? "You talking" : "B-roll"}</button>)}</div></>}
    {s.why ? <p className="r-why"><b>Why:</b> {s.why}</p> : null}
    {s.clip ? <p className="bt-clip"><span><b>From your library:</b> {s.clip.name}. {clips.some(c => c.id === s.clip!.id && c.ready) ? "It goes in by itself when your clips are in." : "Send it with your clips."}</span><button className="r-text" onClick={() => void change(({ clip: _, ...x }) => x)}>Remove</button></p>
      : fit.length ? <ul className="bt-fit" aria-label="Clips you have that may fit">{fit.map(m => <li key={m.clip.id}><span><b>{m.clip.name}</b><small>{m.sure}: {m.on.join(", ")}{m.clip.seconds ? `. ${about(Math.round(m.clip.seconds))}, whole clip` : ""}</small></span><button className="line-btn" onClick={() => void change(x => ({ ...x, clip: { id: m.clip.id, name: m.clip.name } }))}>Use</button><button className="r-text" onClick={() => setNo(l => [...l, m.clip.id])}>Skip</button></li>)}</ul> : null}
    <div className="r-row"><button className="line-btn" aria-pressed={!!s.locked} onClick={() => void change(({ locked, ...x }) => locked ? x : { ...x, locked: true })}><Icon n={s.locked ? "unlock" : "lock"} size={18} />{s.locked ? "Unlock" : "Lock it"}</button>
      <button className="line-btn" disabled={!i} aria-label="Move up" onClick={() => move(-1)}>Up</button><button className="line-btn" disabled={i === last} aria-label="Move down" onClick={() => move(1)}>Down</button>
      {s.locked ? null : <><button className="line-btn" disabled={busy} aria-label={"Swap: " + s.text} onClick={swap}>{busy ? "Thinking" : "Easier one"}</button><button className="r-text r-danger" onClick={drop}>Delete</button></>}</div></div>;
}

/** Each beat as an upright frame with the parts Instagram covers marked. Drawn from the plan: no picture is made or bought. */
function Board({ lab, post, w, change }: { lab: Lab; post: Post; w: Work; change: (i: number, was: Shot, how: (s: Shot) => Shot, done?: string) => Promise<boolean> }) {
  const [at, setAt] = useState(-1), s = w.shots[at], look = w.made.look?.[w.picks.look ?? 0], card = s?.card, kind = card?.kind || "title";
  const copy = (t: string) => void navigator.clipboard.writeText(t).then(() => lab.tell("Copied. Paste it into Higgsfield. Nothing was made or charged."), () => lab.tell("This browser wouldn't copy it."));
  const put = (c: Card | undefined) => change(at, s, ({ card: _, ...x }) => c ? { ...x, card: c, screen: x.screen || c.text.split("\n")[0].slice(0, 120) } : x);
  return <><ol className="bd">{w.shots.map((x, i) => <li key={i + x.text}><button aria-pressed={at === i} aria-label={`Beat ${i + 1}: ${x.text}`} onClick={() => setAt(at === i ? -1 : i)}><Frame s={x} n={i + 1} /></button></li>)}</ol>
    {s ? <section className="bd-edit" aria-label={`Beat ${at + 1}`}><h3>{at + 1}. {s.text}</h3>
      <div className="pair" role="group" aria-label="Card">{CARDS.map(k => <button key={k} aria-pressed={!!card && kind === k} onClick={() => void put({ kind: k, text: card?.text || s.screen || s.line || s.text })}>{CARD_NAMES[k][0]}</button>)}{card ? <button onClick={() => void put(undefined)}>No card</button> : null}</div>
      {card ? <><Words key={at + kind} id={`${post.id}.card.${at}`} saved={card.text} name="Words on the card" hint={CARD_NAMES[kind][1]} rows={3} save={t => t ? put({ kind, text: t.slice(0, 600) }) : Promise.resolve(false)} lab={lab} mic={false} />
        <div className="r-row"><button className="line-btn" onClick={() => void drawCard(card).then(b => handOver(b, fileName(post.title, `card-${at + 1}.png`)), () => lab.tell("That card didn't draw. Try again."))}>Save as a picture</button></div></> : null}
      <button className="r-text" onClick={() => copy(picturePrompt(s, look?.name))}>Copy words for Higgsfield</button><p>The Director puts the words on screen. The card itself is a picture you save.</p></section> : null}</>;
}
export function Frame({ s, n }: { s: Shot; n: number }) {
  const rows = s.card?.text.split("\n").map(x => x.trim()).filter(Boolean) || [];
  return <span className="fr" data-on={s.on} data-done={s.done || undefined}><i className="fr-safe" aria-hidden="true" /><em>{n}</em>
    {s.card ? <span className={"fr-card is-" + s.card.kind}>{rows.slice(0, 5).map((r, i) => <b key={i}>{r}</b>)}</span> : <><Icon n={s.on === "camera" ? "mic" : "film"} size={26} /><span className="fr-what">{s.text}</span>{s.screen ? <b className="fr-words">{s.screen}</b> : null}</>}</span>;
}
