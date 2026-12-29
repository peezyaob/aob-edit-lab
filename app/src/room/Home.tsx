import { useState } from "react";
import wide from "./art/cinematic-wide.svg";
import seats from "./art/seats.svg";
import { near } from "./dates";
import { clock, modeOf, type ModeId } from "./modes";
import { comingUp, nowShowing, STAGE_SAYS, waiting, type Post } from "./posts";
import { ModeKeys, NewIdea, Stage, Still, STILL } from "./parts";
import type { Lab } from "./Room";

const SAYS: Record<Post["stage"], string> = { idea: "It's still an idea. Give it a script and a date.", script: "The script is ready. Film it next.", filmed: "It's filmed. The cut comes next.",
  cut: "Your full cut is ready.", approved: "Approved and ready to post.", posted: "Posted." };

export function Home({ lab }: { lab: Lab }) {
  const [mode, setMode] = useState<ModeId | "">(""), show = nowShowing(lab.posts);
  const next = [...comingUp(lab.posts), ...waiting(lab.posts)].filter(p => p.id !== show?.id).slice(0, 4);
  return <>
    <Stage className="marquee">
      <img className="scene" src={!show || show.mode === "cinematic" ? wide : STILL[show.mode]} alt="" />
      <div className="billing">{show
        ? <><div><h1>{show.title}</h1><p>{SAYS[show.stage]} {modeOf(show.mode).name}{show.postDate ? `, ${show.postDate < lab.today ? "was due" : "posts"} ${near(show.postDate, lab.today)}` : `, about ${clock(modeOf(show.mode).length)}`}.</p></div>
          <a className="gold" href={"#edit/" + show.id}>{show.stage === "cut" ? "Review it" : "Open it"}</a></>
        : <div><h1>What are you making first?</h1><p>Pick a mode below and name your video.</p></div>}</div>
    </Stage>
    <div className="house">
      <section><h2>Start a video</h2><ModeKeys value={mode} pick={m => setMode(m === mode ? "" : m)} notes />
        {mode ? <NewIdea lab={lab} mode={mode} button="Start" done={p => { location.hash = "edit/" + p.id; }} /> : null}</section>
      {next.length ? <section><h2>Coming up</h2><ul className="reel">{next.map(p => <li key={p.id}><a href={"#edit/" + p.id}><span className="frame"><Still mode={p.mode} /></span>
        <span><b>{p.title}</b><small>{modeOf(p.mode).name}, {p.postDate ? `${p.postDate < lab.today ? "was due" : "posts"} ${near(p.postDate, lab.today)}` : "no date yet"}, {STAGE_SAYS[p.stage]}</small></span></a></li>)}</ul></section> : null}
    </div>
    <img className="seats" src={seats} alt="" />
  </>;
}
