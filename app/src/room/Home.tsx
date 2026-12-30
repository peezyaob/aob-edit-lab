import { useState } from "react";
import wide from "./art/cinematic-wide.svg";
import seats from "./art/seats.svg";
import { near } from "./dates";
import { modeOf, type ModeId } from "./modes";
import { comingUp, nowShowing, stageSays, waiting, type Post } from "./posts";
import { ModeKeys, NewIdea, Stage, Still, STILL } from "./parts";
import type { Lab } from "./Room";

const SAYS: Record<Post["stage"], string> = { idea: "Still an idea", script: "Ready to film", filmed: "Filmed", cut: "Ready to watch", approved: "Ready to post", posted: "Posted" };

export function Home({ lab }: { lab: Lab }) {
  const [mode, setMode] = useState<ModeId | "">(""), show = nowShowing(lab.posts);
  const next = [...comingUp(lab.posts), ...waiting(lab.posts)].filter(p => p.id !== show?.id).slice(0, 3);
  return <>
    <Stage className="marquee">
      <img className="scene" src={!show || show.mode === "cinematic" ? wide : STILL[show.mode]} alt="" />
      <div className="billing">{show
        ? <><div><h1>{show.title}</h1><p>{show.stage === "approved" && stageSays(show) === "approved" && show.mode === "cinematic" ? "Get it ready to post" : SAYS[show.stage]}{show.postDate ? `, ${show.postDate < lab.today ? "was due" : "posts"} ${near(show.postDate, lab.today)}` : ""}</p></div>
          <a className="gold" href={"#edit/" + show.id}>{show.stage === "cut" ? "Watch it" : "Keep going"}</a></>
        : <div><h1>What are you making?</h1></div>}</div>
    </Stage>
    <div className="house">
      <section><h2>Start a video</h2><ModeKeys value={mode} pick={m => setMode(m === mode ? "" : m)} notes />
        {mode ? <NewIdea lab={lab} mode={mode} button="Start" done={p => { location.hash = "edit/" + p.id; }} /> : null}</section>
      {next.length ? <section><h2>Coming up</h2><ul className="reel">{next.map(p => <li key={p.id}><a href={"#edit/" + p.id}><span className="frame"><Still mode={p.mode} /></span>
        <span><b>{p.title}</b><small>{p.postDate ? `${p.postDate < lab.today ? "was due" : "posts"} ${near(p.postDate, lab.today)}` : stageSays(p)}</small></span></a></li>)}</ul></section> : null}
    </div>
    <img className="seats" src={seats} alt="" />
  </>;
}
