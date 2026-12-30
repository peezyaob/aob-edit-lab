import { places, toFilm, type Todo } from "./film";
import { rework, stageSays } from "./posts";
import type { Lab } from "./Room";
import { useState } from "react";
import { left } from "../vault/beats";
import { Shoot } from "../vault/Shoot";

/** Several videos filmed in one go: the shots by place, with the words to say. A tick shows on the video too. */
export function Film({ lab }: { lab: Lab }) {
  const videos = toFilm(lab.posts), all = places(lab.posts), todos = all.flatMap(p => p.shots), [on, setOn] = useState(false);
  // The list may have changed on another device, so the shot is found by its own words.
  const tick = ({ post, i, shot }: Todo, done: boolean) => void lab.change(post.id, now => now.mode !== post.mode ? {} : rework(now, w => { const at = w.shots[i]?.text === shot.text ? i : w.shots.findIndex(s => s.text === shot.text); return { shots: w.shots.map((s, j) => { if (j !== at) return s; const { done: _, ...rest } = s; return done ? { ...rest, done } : rest; }) }; }));
  return <div className="house r-film">
    {on ? <Shoot lab={lab} title="Film day" todos={todos} onClose={() => setOn(false)} /> : null}
    {all.length ? <><button className="gold big" onClick={() => setOn(true)}>Shoot mode, {left(todos.map(t => t.shot)).length} to film</button>{all.map(p => <section key={p.name}><h2>{p.name}</h2><ul className="shots">{p.shots.map(t => <li key={t.post.id + t.i}><div><label><input type="checkbox" checked={!!t.shot.done} onChange={e => tick(t, e.target.checked)} /><span><b>{t.shot.text}</b>
      {t.shot.line ? <small>{t.shot.on === "camera" ? "You: " : "Over: "}{t.shot.line}</small> : null}{t.shot.how ? <small className="how">{t.shot.how}</small> : null}<small className="for">{t.post.title}</small></span></label></div></li>)}</ul></section>)}
      <section><h2>Then add the clips</h2><ul className="reel">{videos.map(p => <li key={p.id}><a href={"#edit/" + p.id}><span><b>{p.title}</b><small>{stageSays(p)}</small></span></a></li>)}</ul></section></>
      : <p>Nothing to film yet. A video shows up here once it has its shots.</p>}</div>;
}
