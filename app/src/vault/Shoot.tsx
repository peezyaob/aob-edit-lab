import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { keepAwake } from "../lib/awake";
import { rework, type Post } from "../room/posts";
import type { Shot } from "../room/modes";
import type { Lab } from "../room/Room";
import { about, find, left, mark, seconds } from "./beats";

type Todo = { post: Post; i: number; shot: Shot };
type Look = { speed: number; size: number; mirror: boolean };
const KEEP = "vault.prompter", START: Look = { speed: 40, size: 34, mirror: false };
const kept = (): Look => { try { return { ...START, ...JSON.parse(localStorage.getItem(KEEP) || "{}") }; } catch { return START; } };
const place = (s: Shot) => s.spot.trim().toLowerCase();

/** Filming, one shot at a time, a place at a time. Every tap is saved, so closing it loses nothing. It never uses the camera. */
export function Shoot({ lab, title, todos, script, onClose }: { lab: Lab; title: string; todos: Todo[]; script?: string[]; onClose: () => void }) {
  // Grouped by place in the order the places first come up, worked out once so a tap never moves the list under his thumb.
  const order = useMemo(() => { const first = new Map<string, number>(); todos.forEach((t, i) => { if (!first.has(place(t.shot))) first.set(place(t.shot), i); }); return todos.map((t, n) => ({ ...t, n })).sort((a, b) => first.get(place(a.shot))! - first.get(place(b.shot))! || a.n - b.n); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const now = (t: Todo): Shot => { const l = lab.posts.find(p => p.id === t.post.id); if (!l) return t.shot; const s = (l.work[l.mode] as { shots?: Shot[] } | undefined)?.shots || [], k = find(s, t.i, t.shot); return k < 0 ? t.shot : s[k]; };
  const open = order.findIndex(t => left([now(t)]).length), [at, setAt] = useState(open < 0 ? 0 : open), [end, setEnd] = useState(open < 0), [read, setRead] = useState(false), box = useRef<HTMLDivElement>(null), head = useRef<HTMLHeadingElement>(null);
  const t = order[at], s = t && now(t), rest = order.filter(x => left([now(x)]).length), many = new Set(order.map(x => x.post.id)).size > 1;
  useEffect(() => { const from = document.activeElement as HTMLElement | null, off = keepAwake(), was = document.body.style.overflow; document.body.style.overflow = "hidden"; return () => { off(); document.body.style.overflow = was; from?.focus?.(); }; }, []);
  useEffect(() => { head.current?.focus({ preventScroll: true }); box.current?.querySelector(".sm-in")?.scrollTo(0, 0); }, [at, end]);
  const save = (x: Todo, how: (s: Shot) => Shot) => lab.change(x.post.id, p => p.mode !== x.post.mode ? {} : rework(p, w => { const k = find(w.shots, x.i, x.shot); return { shots: w.shots.map((y, j) => j === k ? how(y) : y) }; }));
  const go = (to: number) => { if (to < 0) return; if (to >= order.length) setEnd(true); else { setEnd(false); setAt(to); } };
  const tap = async (to: "done" | "again" | "skip") => { if (await save(t, x => mark(x, to)) && to !== "again") go(at + 1); };
  function keys(e: React.KeyboardEvent) {
    if (e.key === "Escape") { e.stopPropagation(); if (read) setRead(false); else onClose(); }
    if (e.key !== "Tab") return; const l = [...box.current!.querySelectorAll<HTMLElement>("button:not(:disabled),input,[tabindex='0']")], stop = e.shiftKey ? l[0] : l[l.length - 1];
    if (document.activeElement === stop) { e.preventDefault(); (e.shiftKey ? l[l.length - 1] : l[0])?.focus(); }
  }
  const words = script?.length ? script : order.filter(x => x.shot.line).map(x => now(x).line);
  return createPortal(<div className="room sm" role="dialog" aria-modal="true" aria-label="Shoot mode" ref={box} onKeyDown={keys}>
    <header><button className="r-text" onClick={onClose}>Close</button><p aria-live="polite">{end || !s ? "Wrap up" : `Shot ${at + 1} of ${order.length}`}</p>{words.length ? <button className="r-text" onClick={() => setRead(true)}>Prompter</button> : <span />}</header>
    <progress max={order.length || 1} value={order.length - rest.length} aria-label={`${order.length - rest.length} of ${order.length} shots settled`} />
    {end || !s ? <div className="sm-in"><h2 ref={head} tabIndex={-1}>{rest.length ? "Still missing" : "That's everything"}</h2>
      {rest.length ? <><ul className="sm-left">{rest.map(x => <li key={x.post.id + x.i}><span><b>{x.shot.text}</b><small>{[x.shot.spot, now(x).state === "again" ? "film again" : ""].filter(Boolean).join(", ")}</small></span><button className="line-btn" onClick={() => go(order.indexOf(x))}>Film it</button></li>)}</ul><p>The cut works without them, but it gets better with them.</p></> : <p>Every shot is filmed or skipped. Add your clips next.</p>}</div>
    : <div className="sm-in"><p className="sm-place">{s.spot || "Anywhere"}{many ? `, for ${t.post.title}` : ""}</p><h2 ref={head} tabIndex={-1}>{s.text}</h2>
      {s.line ? <blockquote><small>{s.on === "camera" ? "You say" : "Your voice over it"}</small>{s.line}</blockquote> : null}
      <dl>{([["Angle", s.shoot], ["Say it like", s.how], ["Move", s.move], ["Bring", s.props], ["Hold it", t.post.mode === "music" ? "" : `${about((seconds(s.line) || 3) + 2)}, with a breath at each end`], ["Leave room for", s.screen && `“${s.screen}” on screen`], ["You already have", s.clip?.name]] as const).map(([k, v]) => v ? <div key={k}><dt>{k}</dt><dd>{v}</dd></div> : null)}</dl>
      <label className="sm-take">Best take or clip name<Take key={at} saved={s.take || ""} save={take => void save(t, x => ({ ...x, take }))} /></label></div>}
    <footer>{end || !s ? <><button className="line-btn" disabled={!order.length} onClick={() => go(order.length - 1)}>Back</button><button className="gold" onClick={onClose}>Done</button></>
      : <><button className="gold big" onClick={() => void tap("done")}>{s.done ? "Got it, next" : "Got it"}</button><div><button className="line-btn" disabled={!at} onClick={() => go(at - 1)}>Back</button><button className="line-btn" aria-pressed={s.state === "again"} onClick={() => void tap("again")}>{s.state === "again" ? "Marked" : "Film again"}</button><button className="line-btn" onClick={() => void tap("skip")}>Skip</button><button className="line-btn" onClick={() => go(at + 1)}>Next</button></div></>}</footer>
    {read ? <Prompter id={title} words={words} start={s?.line || ""} onClose={() => setRead(false)} /> : null}</div>, document.querySelector("main.shell") || document.body);
}
function Take({ saved, save }: { saved: string; save: (s: string) => void }) { const [v, set] = useState(saved); return <input aria-label="Best take or clip name" value={v} maxLength={60} placeholder="Take 3" onChange={e => set(e.target.value)} onBlur={() => { if (v.trim() !== saved) save(v.trim()); }} />; }

/** The words rolling past a reading line. It remembers the speed, the size and where he stopped, on this device. */
function Prompter({ id, words, start, onClose }: { id: string; words: string[]; start: string; onClose: () => void }) {
  const [look, setLook] = useState(kept), [on, setOn] = useState(false), [count, setCount] = useState(0), [more, setMore] = useState(false), box = useRef<HTMLDivElement>(null), raf = useRef(0), wait = useRef<ReturnType<typeof setInterval>>(undefined), speed = useRef(look.speed), spot = "vault.prompter.at." + id; speed.current = look.speed;
  const lines = () => [...box.current!.querySelectorAll<HTMLElement>("p")], top = () => box.current!.clientHeight * .3;
  const here = () => { const l = lines(), y = box.current!.scrollTop + top() + 4; let n = 0; l.forEach((p, i) => { if (p.offsetTop <= y) n = i; }); return n; };
  const seek = (n: number) => { const p = lines()[Math.max(0, Math.min(words.length - 1, n))]; if (p) box.current!.scrollTop = p.offsetTop - top(); };
  const keep = () => { try { if (box.current) localStorage.setItem(spot, String(here())); } catch { /* private mode */ } };
  const stop = () => { cancelAnimationFrame(raf.current); clearInterval(wait.current); setOn(false); setCount(0); keep(); };
  function roll() { setOn(true); let last = performance.now(), y = box.current!.scrollTop; const tick = (t: number) => { const el = box.current; if (!el) return; y += Math.min(.1, (t - last) / 1000) * speed.current; last = t; el.scrollTop = y; if (el.scrollTop + el.clientHeight >= el.scrollHeight - 1) return stop(); raf.current = requestAnimationFrame(tick); }; raf.current = requestAnimationFrame(tick); }
  const toggle = () => { if (on || count) return stop(); let n = 3; setCount(n); wait.current = setInterval(() => { if (--n) return setCount(n); clearInterval(wait.current); setCount(0); roll(); }, 1000); };
  useEffect(() => { let n = start ? words.findIndex(w => w.includes(start)) : -1; if (n < 0) { try { n = Number(localStorage.getItem(spot)) || 0; } catch { n = 0; } } seek(n); return () => { cancelAnimationFrame(raf.current); clearInterval(wait.current); keep(); }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { try { localStorage.setItem(KEEP, JSON.stringify(look)); } catch { /* private mode */ } }, [look]);
  const step = (key: "speed" | "size", by: number, min: number, max: number) => setLook(l => ({ ...l, [key]: Math.max(min, Math.min(max, l[key] + by)) })), jump = (by: number) => { const n = here(); stop(); seek(n + by); };
  return <div className="pr" role="group" aria-label="Prompter"><i className="pr-line" aria-hidden="true" />{count ? <strong className="pr-count" aria-live="assertive">{count}</strong> : null}
    <div className="pr-text" ref={box} tabIndex={0} aria-label="Script" style={{ fontSize: look.size, transform: look.mirror ? "scaleX(-1)" : undefined }}>{words.map((w, i) => <p key={i}>{w}</p>)}</div>
    {more ? <div className="pr-set">{([["speed", "Speed", 10, 10, 160], ["size", "Text", 4, 22, 70]] as const).map(([k, name, by, min, max]) => <div key={k}><b>{name} {look[k]}</b><button className="line-btn" aria-label={k === "speed" ? "Slower" : "Smaller text"} onClick={() => step(k, -by, min, max)}>−</button><button className="line-btn" aria-label={k === "speed" ? "Faster" : "Bigger text"} onClick={() => step(k, by, min, max)}>+</button></div>)}<label className="tick"><input type="checkbox" checked={look.mirror} onChange={e => { const mirror = e.target.checked; setLook(l => ({ ...l, mirror })); }} />Mirror it, for a glass prompter</label></div> : null}
    <footer><button className="gold big" onClick={toggle}>{count ? "Cancel" : on ? "Pause" : "Start"}</button><div><button className="line-btn" onClick={() => jump(-1)}>Back</button><button className="line-btn" onClick={() => jump(1)}>Next</button><button className="line-btn" aria-expanded={more} onClick={() => setMore(!more)}>Settings</button><button className="line-btn" onClick={onClose}>Close</button></div></footer></div>;
}
