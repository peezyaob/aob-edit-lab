import { useState } from "react";
import { day, long, monday, monthDays, near, plus, say } from "./dates";
import { MODES, modeOf, type ModeId } from "./modes";
import { comingUp, STAGE_SAYS, waiting, type Post } from "./posts";
import { Icon, NewIdea } from "./parts";
import type { Lab } from "./Room";

/** Every idea and post date in one place. Tap an idea, then the day it should post. */
export function Calendar({ lab }: { lab: Lab }) {
  const [month, setMonth] = useState(() => { const d = day(lab.today); return { y: d.getFullYear(), m: d.getMonth() }; }), [week, setWeek] = useState(() => monday(lab.today));
  const [picked, setPicked] = useState(""), [mode, setMode] = useState<ModeId>("yap"), [busy, setBusy] = useState(false);
  const ideas = waiting(lab.posts), idea = ideas.find(p => p.id === picked), soon = comingUp(lab.posts);
  const on = new Map<string, Post[]>(); for (const p of lab.posts) if (p.postDate) on.set(p.postDate, [...(on.get(p.postDate) || []), p]);
  const turn = (n: number) => { const d = new Date(month.y, month.m + n, 1); setMonth({ y: d.getFullYear(), m: d.getMonth() }); };
  async function place(d: string) {
    if (!idea) return lab.tell(ideas.length ? "Tap an idea first, then the day." : "Save an idea first, then give it a day.");
    if (busy) return; setBusy(true);
    if (await lab.change(idea.id, () => ({ postDate: d }), `${idea.title} posts ${long(d)}.`)) setPicked("");
    setBusy(false);
  }
  const first = new Date(month.y, month.m, 1), two = Array.from({ length: 14 }, (_, i) => plus(week, i));
  const help = idea ? `Now tap the day for ${idea.title}.` : ideas.length ? "Tap an idea, then the day it should post." : "Save an idea, then give it a day.";
  const dayName = (d: string) => `${long(d)}. ${on.get(d)?.map(p => p.title).join(", ") || "Nothing planned"}. ${idea ? "Put it here" : ""}`.trim();
  return <div className={"cal" + (idea ? " placing" : "")}>
    <section className="month" aria-labelledby="month-name">
      <div className="monthbar"><h1 id="month-name">{first.toLocaleDateString("en-US", { month: "long", ...(month.y !== day(lab.today).getFullYear() ? { year: "numeric" } : {}) })}</h1>
        <div className="steps"><button aria-label="Month before" onClick={() => turn(-1)}><Icon name="back" /></button><button aria-label="Next month" onClick={() => turn(1)}><Icon name="next" /></button></div>
        <ul className="key">{MODES.map(m => <li key={m.id}><i className={m.id} />{m.name}</li>)}</ul></div>
      <div className="grid"><div className="days" aria-hidden="true">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(d => <span key={d}>{d}</span>)}</div>
        {monthDays(month.y, month.m).map(d => <div key={d} className={"cell" + (d === lab.today ? " today" : "") + (day(d).getMonth() !== month.m ? " other" : "")}>
          <button className="pick" aria-label={dayName(d)} onClick={() => void place(d)}>{day(d).getDate() === 1 || d === monthDays(month.y, month.m)[0] ? say(d, { month: "short", day: "numeric" }) : day(d).getDate()}</button>
          {(on.get(d) || []).map(p => <a key={p.id} className={"post " + p.mode} href={"#edit/" + p.id}><b>{p.title}</b><small>{STAGE_SAYS[p.stage]}</small></a>)}</div>)}</div>
    </section>
    <section className="fortnight" aria-labelledby="two-name">
      <div className="monthbar"><h1 id="two-name">{week === monday(lab.today) ? "Next two weeks" : `${say(week, { month: "short", day: "numeric" })} to ${say(two[13], { month: "short", day: "numeric" })}`}</h1>
        <div className="steps"><button aria-label="Two weeks before" onClick={() => setWeek(plus(week, -14))}><Icon name="back" /></button><button aria-label="Two weeks after" onClick={() => setWeek(plus(week, 14))}><Icon name="next" /></button></div></div>
      <p>{help}</p>
      <div className="strip">{two.map(d => <button key={d} aria-label={dayName(d)} className={(on.get(d)?.[0]?.mode || "") + (d === lab.today ? " today" : "")} onClick={() => void place(d)}><span>{say(d, { weekday: "short" })}</span><b>{day(d).getDate()}</b></button>)}</div>
    </section>
    <section className="soon"><h2>Posting soon</h2>{soon.length ? <ul>{soon.map(p => <li key={p.id}><a href={"#edit/" + p.id}><span className="when">{near(p.postDate, lab.today)}</span><span><b>{p.title}</b><small>{modeOf(p.mode).name}, {STAGE_SAYS[p.stage]}{p.postDate < lab.today ? ", day has passed" : ""}</small></span></a></li>)}</ul> : <p>Nothing has a date yet.</p>}</section>
    <aside aria-labelledby="ideas-name"><h2 id="ideas-name">Ideas</h2><p className="help">{help}</p>
      <NewIdea lab={lab} mode={mode} setMode={setMode} />
      <ul className="ideas">{ideas.map(p => <li key={p.id}><button aria-pressed={p.id === picked} onClick={() => setPicked(p.id === picked ? "" : p.id)}><b>{p.title}</b><small>{modeOf(p.mode).name}, {STAGE_SAYS[p.stage]}</small></button><a href={"#edit/" + p.id} aria-label={"Open " + p.title}>Open</a></li>)}</ul></aside>
  </div>;
}
