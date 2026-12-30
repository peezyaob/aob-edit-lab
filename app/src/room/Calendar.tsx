import { useState } from "react";
import { day, long, monday, monthDays, near, plus, say } from "./dates";
import { MODES, modeOf, type ModeId } from "./modes";
import { addPost, comingUp, stageSays, waiting, type Post } from "./posts";
import { Icon, NAMELESS, NewIdea } from "./parts";
import { banked, nextSeven, pillarOf, planWeek, wants } from "./pillars";
import { toFilm } from "./film";
import type { Lab } from "./Room";

/** Every idea and post date in one place. Tap an idea, then the day it should post. */
export function Calendar({ lab }: { lab: Lab }) {
  const [month, setMonth] = useState(() => { const d = day(lab.today); return { y: d.getFullYear(), m: d.getMonth() }; }), [week, setWeek] = useState(() => monday(lab.today));
  const [picked, setPicked] = useState(""), [mode, setMode] = useState<ModeId>("yap"), [busy, setBusy] = useState(false);
  const ideas = waiting(lab.posts), idea = ideas.find(p => p.id === picked), soon = comingUp(lab.posts).filter(p => !lab.pillars.length || p.postDate <= lab.today || p.postDate > plus(lab.today, 7));
  const on = new Map<string, Post[]>(); for (const p of lab.posts) if (p.postDate) on.set(p.postDate, [...(on.get(p.postDate) || []), p]);
  const turn = (n: number) => { const d = new Date(month.y, month.m + n, 1); setMonth({ y: d.getFullYear(), m: d.getMonth() }); };
  async function place(d: string) {
    if (!idea) return lab.tell(ideas.length ? "Tap an idea first, then the day." : "Save an idea first, then give it a day.");
    if (busy) return; setBusy(true);
    if (await lab.change(idea.id, () => ({ postDate: d }), `${idea.title} posts ${long(d)}.`)) setPicked("");
    setBusy(false);
  }
  /** What an idea is about, or that nobody has said. */
  const about = (p: Post) => !lab.pillars.length || !wants(p.mode) ? "" : `, ${pillarOf(lab.pillars, p)?.title || "no pillar yet"}`;
  const first = new Date(month.y, month.m, 1), two = Array.from({ length: 14 }, (_, i) => plus(week, i));
  const help = idea ? `Now tap the day for ${idea.title}.` : ideas.length ? "Tap an idea, then the day it should post." : "Save an idea, then give it a day.";
  const dayName = (d: string) => `${long(d)}. ${on.get(d)?.map(p => p.title).join(", ") || "Nothing planned"}. ${idea ? "Put it here" : ""}`.trim();
  return <div className={"cal" + (idea ? " placing" : "")}>
    <section className="month" aria-labelledby="month-name">
      <div className="monthbar"><h1 id="month-name">{first.toLocaleDateString("en-US", { month: "long", ...(month.y !== day(lab.today).getFullYear() ? { year: "numeric" } : {}) })}</h1>
        <div className="r-steps"><button aria-label="Month before" onClick={() => turn(-1)}><Icon name="back" /></button><button aria-label="Next month" onClick={() => turn(1)}><Icon name="next" /></button></div>
        <ul className="key">{MODES.map(m => <li key={m.id}><i className={m.id} />{m.name}</li>)}</ul></div>
      <div className="r-grid"><div className="days" aria-hidden="true">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(d => <span key={d}>{d}</span>)}</div>
        {monthDays(month.y, month.m).map(d => <div key={d} className={"cell" + (d === lab.today ? " r-today" : "") + (day(d).getMonth() !== month.m ? " other" : "")}>
          <button className="pick" aria-label={dayName(d)} onClick={() => void place(d)}>{day(d).getDate() === 1 || d === monthDays(month.y, month.m)[0] ? say(d, { month: "short", day: "numeric" }) : day(d).getDate()}</button>
          {(on.get(d) || []).map(p => <a key={p.id} className={"r-post " + p.mode} href={"#edit/" + p.id}><b>{p.title}</b><small>{stageSays(p)}</small></a>)}</div>)}</div>
    </section>
    <section className="fortnight" aria-labelledby="two-name">
      <div className="monthbar"><h1 id="two-name">{week === monday(lab.today) ? "Next two weeks" : `${say(week, { month: "short", day: "numeric" })} to ${say(two[13], { month: "short", day: "numeric" })}`}</h1>
        <div className="r-steps"><button aria-label="Two weeks before" onClick={() => setWeek(plus(week, -14))}><Icon name="back" /></button><button aria-label="Two weeks after" onClick={() => setWeek(plus(week, 14))}><Icon name="next" /></button></div></div>
      <p>{help}</p>
      <div className="strip">{two.map(d => <button key={d} aria-label={dayName(d)} className={(on.get(d)?.[0]?.mode || "") + (d === lab.today ? " r-today" : "")} onClick={() => void place(d)}><span>{say(d, { weekday: "short" })}</span><b>{day(d).getDate()}</b></button>)}</div>
    </section>
    {lab.pillars.length ? <Week lab={lab} /> : null}
    {lab.pillars.length && !soon.length ? null : <section className="soon"><h2>{lab.pillars.length ? "Today and later" : "Posting soon"}</h2>{soon.length ? <ul>{soon.map(p => <li key={p.id}><a href={"#edit/" + p.id}><span className="when">{near(p.postDate, lab.today)}</span><span><b>{p.title}</b><small>{modeOf(p.mode).name}, {stageSays(p)}{p.postDate < lab.today ? ", day has passed" : ""}</small></span></a></li>)}</ul> : <p>Nothing has a date yet.</p>}</section>}
    <aside aria-labelledby="ideas-name"><h2 id="ideas-name">Ideas</h2><p className="help">{help}</p>
      <NewIdea lab={lab} mode={mode} setMode={setMode} />
      <ul className="ideas">{ideas.map(p => <li key={p.id}><button aria-pressed={p.id === picked} onClick={() => setPicked(p.id === picked ? "" : p.id)}><b>{p.title}</b><small>{modeOf(p.mode).name}, {stageSays(p)}{about(p)}</small></button><a href={"#edit/" + p.id} aria-label={"Open " + p.title}>Open</a></li>)}</ul></aside>
  </div>;
}

/** The next seven days, one video a day by his week. One tap gives waiting videos the open days, and an empty day starts a new idea. */
function Week({ lab }: { lab: Lab }) {
  const [busy, setBusy] = useState(false), days = nextSeven(lab.posts, lab.pillars, lab.today), plan = planWeek(lab.posts, lab.pillars, lab.today), done = banked(lab.posts), film = toFilm(lab.posts).length;
  async function fill() {
    if (busy) return; setBusy(true); const put: typeof plan = [];
    for (const x of plan) { let did = false; const ok = await lab.change(x.id, now => { did = !now.postDate; return did ? { postDate: x.day } : {}; }); if (!ok) break; if (did) put.push(x); }
    const back = async () => { for (const x of put) if (!await lab.change(x.id, now => now.postDate === x.day ? { postDate: "" } : {})) return; lab.tell("Back with your ideas."); };
    if (put.length === plan.length) lab.tell(`${put.length === 1 ? "1 video has a day" : `${put.length} videos have days`} now.`, () => void back());
    else lab.tell(`${put.length} of ${plan.length} got a day. Try again for the rest.`, put.length ? () => void back() : undefined);
    setBusy(false);
  }
  async function start(pillar: string, day: string) {
    if (busy) return; setBusy(true);
    try { const p = await addPost(NAMELESS, "cinematic", "", pillar, day); lab.add(p); location.hash = "edit/" + p.id; } catch { lab.tell("That didn't save. Try again."); }
    setBusy(false);
  }
  return <section className="r-mix" aria-labelledby="mix-name"><div className="r-row"><h2 id="mix-name">Next 7 days</h2><span className="banked"><b>{done}</b> finished and waiting</span></div>
    <ul>{days.map(d => <li key={d.day}><span className="when">{d.day === plus(lab.today, 1) ? "Tomorrow" : say(d.day, { weekday: "long" })}</span>{d.posts.length ? <a href={"#edit/" + d.posts[0].id}><b>{d.posts.map(p => p.title).join(", ")}</b><small>{[pillarOf(lab.pillars, d.posts[0])?.title, stageSays(d.posts[0])].filter(Boolean).join(", ")}</small></a>
      : <><span><b>{d.pillars.map(x => x.title).join(" or ") || "Open"}</b><small>{plan.some(x => x.day === d.day) ? "an idea is waiting" : "nothing yet"}</small></span>{d.pillars.length && !plan.some(x => x.day === d.day) ? <button className="r-text" disabled={busy} aria-label={`New idea for ${near(d.day, lab.today)}`} onClick={() => void start(d.pillars[0].id, d.day)}>New idea</button> : null}</>}</li>)}</ul>
    <div className="r-row">{plan.length ? <button className="gold" disabled={busy} onClick={() => void fill()}>{busy ? "Planning" : "Plan the week"}</button> : null}{film ? <a className="line-btn" href="#calendar/film">Film day, {film === 1 ? "1 video" : film + " videos"}</a> : null}</div></section>;
}
