import { useEffect, useRef, useState } from "react";
import { loadDoc } from "../lib/studioDocs";
import { day, isDay, long, monday, monthDays, near, plus, say } from "../room/dates";
import { modeOf, type ModeId } from "../room/modes";
import { addPost, comingUp, stageSays, waiting, type Post } from "../room/posts";
import { Icon, NAMELESS, NewIdea, Still } from "../room/parts";
import { banked, nextSeven, pillarOf, planWeek, wants } from "../room/pillars";
import { toFilm } from "../room/film";
import type { Lab } from "../room/Room";
import { bookedOn, postItem, type Booked } from "./items";

type View = "month" | "week" | "list";
const VIEWS: [View, string][] = [["month", "Month"], ["week", "Week"], ["list", "List"]];
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Every idea and post date in one place (Creator Vault, built to Peezy's Calendar picture). Tap a day to see it, give it an idea or start one.
 * What the team already scheduled shows beside it, read only. Nothing here ever posts. */
export function Calendar({ lab }: { lab: Lab }) {
  const [view, setView] = useState<View>(() => matchMedia("(min-width:1024px)").matches ? "month" : "week"), [sel, setSel] = useState(lab.today), [month, setMonth] = useState(() => { const d = day(lab.today); return { y: d.getFullYear(), m: d.getMonth() }; });
  const [adding, setAdding] = useState(false), [mode, setMode] = useState<ModeId>("cinematic"), [team, setTeam] = useState<Booked[] | "failed" | null>(null), panel = useRef<HTMLElement>(null), from = useRef(0);
  const reload = () => { setTeam(null); loadDoc("calendar", "current").then(d => setTeam(bookedOn(d?.upcoming)), () => setTeam("failed")); };
  useEffect(reload, []);
  const on = new Map<string, Post[]>(); for (const p of lab.posts) if (p.postDate) on.set(p.postDate, [...(on.get(p.postDate) || []), p]);
  const booked = (d: string) => Array.isArray(team) ? team.filter(x => x.day === d) : [];
  const first = new Date(month.y, month.m, 1), start = monday(sel), days = view === "month" ? monthDays(month.y, month.m) : Array.from({ length: 7 }, (_, i) => plus(start, i));
  const pick = (d: string) => { setSel(d); setAdding(false); const x = day(d); setMonth({ y: x.getFullYear(), m: x.getMonth() }); };
  /** Moving on keeps the day he is on in view, so the panel never talks about a day he can't see. */
  function turn(n: number) { if (view === "week") return pick(plus(sel, n * 7)); const d = new Date(month.y, month.m + n, 1); setMonth({ y: d.getFullYear(), m: d.getMonth() }); }
  const open = nextSeven(lab.posts, lab.pillars, lab.today).filter(d => !d.posts.length && !booked(d.day).length), gap = new Set(open.map(d => d.day));
  const dayName = (d: string) => `${long(d)}. ${[...(on.get(d) || []).map(p => `${p.title}, ${stageSays(p)}`), ...booked(d).map(x => `${x.title}, scheduled`)].join(". ") || (gap.has(d) ? "Open" : "Nothing planned")}`;
  const name = view === "week" ? `${say(days[0], { month: "short", day: "numeric" })} to ${say(days[6], { month: "short", day: "numeric" })}` : first.toLocaleDateString("en-US", { month: "long", ...(month.y !== day(lab.today).getFullYear() ? { year: "numeric" } : {}) });
  const step = view === "week" ? "week" : "month";
  return <div className={"vc vc-" + view}>
    <header className="vc-top"><h1>Calendar</h1>
      <div className="pair" role="group" aria-label="Show">{VIEWS.map(([v, label]) => <button key={v} aria-pressed={view === v} onClick={() => { setView(v); if (v === "month") pick(sel); }}>{label}</button>)}</div>
      <button className="gold vc-add" aria-expanded={adding} onClick={() => { if (sel < lab.today) pick(lab.today); setAdding(true); requestAnimationFrame(() => { panel.current?.scrollIntoView({ block: "nearest" }); panel.current?.querySelector("input")?.focus(); }); }}>+ Plan a video</button></header>
    {view === "list" ? <List lab={lab} /> : <section className="vc-board" aria-label={cap(step)} onTouchStart={e => { from.current = e.touches[0].clientX; }} onTouchEnd={e => { const x = e.changedTouches[0].clientX - from.current; if (Math.abs(x) > 60) turn(x < 0 ? 1 : -1); }}>
      <div className="monthbar"><button aria-label={cap(step) + " before"} onClick={() => turn(-1)}><Icon name="back" /></button><h2 aria-live="polite">{name}</h2><button aria-label={"Next " + step} onClick={() => turn(1)}><Icon name="next" /></button>
        {sel !== lab.today || (view === "month" && month.m !== day(lab.today).getMonth()) ? <button className="r-text" onClick={() => pick(lab.today)}>Today</button> : null}</div>
      <div className="vc-grid"><div className="days" aria-hidden="true">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(d => <span key={d}>{d}</span>)}</div>
        {days.map(d => { const l = on.get(d) || [], t = booked(d), one = l[0], n = l.length + t.length; return <button key={d} className={"cell" + (d === lab.today ? " r-today" : "") + (view === "month" && day(d).getMonth() !== month.m ? " other" : "") + (gap.has(d) ? " gap" : "")} aria-pressed={d === sel} aria-label={dayName(d)} aria-current={d === lab.today ? "date" : undefined} onClick={() => pick(d)}>
          <b>{day(d).getDate()}</b>
          {n ? <span className="vc-one">{one ? <><Still mode={one.mode} /><em className={"st is-" + one.stage}>{cap(stageSays(one))}</em></> : <em className="st is-team">Scheduled</em>}{n > 1 ? <small>+{n - 1}</small> : null}</span> : gap.has(d) ? <span className="vc-gap">Open</span> : null}</button>; })}</div>
      {open.length && planWeek(lab.posts, lab.pillars, lab.today).length ? <div className="vc-fill"><p>{open.length === 1 ? "1 open day" : `${open.length} open days`} in the next 7.</p><Fill lab={lab} /></div> : null}
    </section>}
    {view !== "list" || adding ? <aside ref={panel} className="vc-day" aria-labelledby="vc-day"><h2 id="vc-day">{sel === lab.today ? "Today" : say(sel, { weekday: "long" })}<small>{say(sel, { month: "long", day: "numeric" })}</small></h2>
      {adding ? <><NewIdea lab={lab} mode={mode} setMode={setMode} button="Save it" done={p => { setAdding(false); void lab.change(p.id, () => ({ postDate: sel }), `${p.title} posts ${near(sel, lab.today)}.`); }} /><button className="r-text" onClick={() => setAdding(false)}>Cancel</button></>
        : <Day lab={lab} d={sel} posts={on.get(sel) || []} team={booked(sel)} />}
      {team === "failed" ? <p className="vc-off" role="alert">The team's schedule didn't load. <button className="r-text" onClick={reload}>Try again</button></p> : null}</aside> : null}
  </div>;
}

/** One day: what is on it and the next step for each, or what could go there. */
function Day({ lab, d, posts, team }: { lab: Lab; d: string; posts: Post[]; team: Booked[] }) {
  const [busy, setBusy] = useState(false), [all, setAll] = useState(false), ideas = waiting(lab.posts), forDay = nextSeven(lab.posts, lab.pillars, plus(d, -1))[0].pillars, past = d < lab.today;
  const mine = [...ideas].sort((a, b) => Number(forDay.some(x => x.id === b.pillar)) - Number(forDay.some(x => x.id === a.pillar)));
  async function place(p: Post) { if (busy) return; setBusy(true); await lab.change(p.id, () => ({ postDate: d }), `${p.title} posts ${near(d, lab.today)}.`); setBusy(false); }
  async function start() {
    if (busy) return; setBusy(true);
    try { const p = await addPost(NAMELESS, "cinematic", "", forDay[0]?.id || "", d); lab.add(p); location.hash = "edit/" + p.id; } catch { lab.tell("That didn't save. Try again."); }
    setBusy(false);
  }
  const about = (p: Post) => !lab.pillars.length || !wants(p.mode) ? "" : `, ${pillarOf(lab.pillars, p)?.title || "no pillar yet"}`;
  return <>{posts.length || team.length ? <ul className="vc-list">{posts.map(p => { const i = postItem(p, lab.today); return <li key={p.id}><a href={"#edit/" + p.id}><Still mode={p.mode} /><span><b>{p.title}</b><em className={"st is-" + p.stage}>{cap(stageSays(p))}</em></span><span className="vc-go">{i?.go || "Open"}<Icon name="next" /></span></a>
      {p.stage !== "posted" ? <Move lab={lab} post={p} /> : null}</li>; })}
      {team.map((x, i) => <li key={i} className="vc-team"><span><b>{x.title}</b><em className="st is-team">Scheduled by the team</em></span></li>)}</ul>
    : <p>{past ? "Nothing went out this day." : forDay.length ? `This day is for ${forDay.map(x => x.title).join(" or ")}.` : "Nothing planned yet."}</p>}
    {past ? null : <>{!posts.length && !team.length ? <button className="gold" disabled={busy} onClick={() => void start()}>Start a video for this day</button> : null}
      {mine.length ? <div className="vc-ideas"><h3>Or use an idea you have</h3><ul className="ideas">{(all ? mine : mine.slice(0, 3)).map(p => <li key={p.id}><button disabled={busy} aria-label={`Put ${p.title} on ${long(d)}`} onClick={() => void place(p)}><b>{p.title}</b><small>{modeOf(p.mode).name}, {stageSays(p)}{about(p)}</small></button><a href={"#edit/" + p.id} aria-label={"Open " + p.title}>Open</a></li>)}</ul>
        {mine.length > 3 && !all ? <button className="r-text" onClick={() => setAll(true)}>All {mine.length} ideas</button> : null}</div> : null}</>}</>;
}

/** Another day for a video. The day picker works by touch, mouse and keyboard, so nothing depends on dragging. */
function Move({ lab, post }: { lab: Lab; post: Post }) {
  const [on, setOn] = useState(false), [to, setTo] = useState(post.postDate);
  const save = async (postDate: string) => { if (await lab.change(post.id, () => ({ postDate }), postDate ? `${post.title} moved to ${near(postDate, lab.today)}.` : "Back with your ideas, no date.")) setOn(false); };
  return on ? <div className="vc-move"><input type="date" aria-label={"New day for " + post.title} value={to} onChange={e => setTo(e.target.value)} /><button className="line-btn" disabled={!isDay(to) || to === post.postDate} onClick={() => void save(to)}>Move</button><button className="r-text" onClick={() => void save("")}>No day</button><button className="r-text" onClick={() => setOn(false)}>Cancel</button></div>
    : <button className="r-text" aria-label={`Move ${post.title} to another day`} onClick={() => { setTo(post.postDate); setOn(true); }}>Move</button>;
}

/** One tap gives waiting videos the open days of their own pillar. Undo takes the days back. */
function Fill({ lab }: { lab: Lab }) {
  const [busy, setBusy] = useState(false), plan = planWeek(lab.posts, lab.pillars, lab.today);
  async function fill() {
    if (busy) return; setBusy(true); const put: typeof plan = [];
    for (const x of plan) { let did = false; const ok = await lab.change(x.id, now => { did = !now.postDate; return did ? { postDate: x.day } : {}; }); if (!ok) break; if (did) put.push(x); }
    const back = async () => { for (const x of put) if (!await lab.change(x.id, now => now.postDate === x.day ? { postDate: "" } : {})) return; lab.tell("Back with your ideas."); };
    if (put.length === plan.length) lab.tell(`${put.length === 1 ? "1 video has a day" : `${put.length} videos have days`} now.`, () => void back());
    else lab.tell(`${put.length} of ${plan.length} got a day. Try again for the rest.`, put.length ? () => void back() : undefined);
    setBusy(false);
  }
  return plan.length ? <button className="line-btn" disabled={busy} onClick={() => void fill()}>{busy ? "Planning" : "Plan the week"}</button> : null;
}

/** The next seven days, one video a day by his week, then everything after them. */
function List({ lab }: { lab: Lab }) {
  const [busy, setBusy] = useState(false), days = nextSeven(lab.posts, lab.pillars, lab.today), plan = planWeek(lab.posts, lab.pillars, lab.today), done = banked(lab.posts), film = toFilm(lab.posts).length, soon = comingUp(lab.posts).filter(p => p.postDate <= lab.today || p.postDate > plus(lab.today, 7));
  async function start(pillar: string, day: string) {
    if (busy) return; setBusy(true);
    try { const p = await addPost(NAMELESS, "cinematic", "", pillar, day); lab.add(p); location.hash = "edit/" + p.id; } catch { lab.tell("That didn't save. Try again."); }
    setBusy(false);
  }
  return <div className="vc-lists"><section className="r-mix" aria-labelledby="mix-name"><div className="r-row"><h2 id="mix-name">Next 7 days</h2><span className="banked"><b>{done}</b> finished and waiting</span></div>
    <ul>{days.map(d => <li key={d.day}><span className="when">{d.day === plus(lab.today, 1) ? "Tomorrow" : say(d.day, { weekday: "long" })}</span>{d.posts.length ? <a href={"#edit/" + d.posts[0].id}><b>{d.posts.map(p => p.title).join(", ")}</b><small>{[pillarOf(lab.pillars, d.posts[0])?.title, stageSays(d.posts[0])].filter(Boolean).join(", ")}</small></a>
      : <><span><b>{d.pillars.map(x => x.title).join(" or ") || "Open"}</b><small>{plan.some(x => x.day === d.day) ? "an idea is waiting" : "nothing yet"}</small></span>{!plan.some(x => x.day === d.day) ? <button className="r-text" disabled={busy} aria-label={`New idea for ${near(d.day, lab.today)}`} onClick={() => void start(d.pillars[0]?.id || "", d.day)}>New idea</button> : null}</>}</li>)}</ul>
    <div className="r-row"><Fill lab={lab} />{film ? <a className="line-btn" href="#calendar/film">Film day, {film === 1 ? "1 video" : film + " videos"}</a> : null}</div></section>
    {soon.length ? <section className="soon"><h2>Today and later</h2><ul>{soon.map(p => <li key={p.id}><a href={"#edit/" + p.id}><span className="when">{near(p.postDate, lab.today)}</span><span><b>{p.title}</b><small>{modeOf(p.mode).name}, {stageSays(p)}{p.postDate < lab.today ? ", day has passed" : ""}</small></span></a></li>)}</ul></section> : null}</div>;
}
