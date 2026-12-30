import { useState } from "react";
import { near } from "./dates";
import { modeOf, type ModeId } from "./modes";
import { comingUp, nowShowing, stageSays, waiting, type Post } from "./posts";
import { Icon, ModeKeys, NewIdea } from "./parts";
import type { Lab } from "./Room";

const TASK: Record<Post["stage"], string> = { idea: "Build the script", script: "Film the video", filmed: "Shape the edit", cut: "Review the cut", approved: "Prepare to post", posted: "Review the post" };
function status(p: Post) {
  if (p.stage === "approved" && stageSays(p) === "ready to post") return "Ready to post";
  return ({ idea: "Idea", script: "Script ready", filmed: "Filmed", cut: "Cut ready", approved: "Approved", posted: "Posted" })[p.stage];
}

function FilmCard({ post, active }: { post: Post; active: boolean }) {
  return <a className={`cv-film${active ? " cv-film-active" : ""}`} href={"#edit/" + post.id} aria-label={`Open ${post.title}, ${status(post)}`}>
    <div className="cv-glass">
      <div className={"cv-film-art cv-art-" + post.mode} aria-hidden="true">
        <div className="cv-silhouette" />
        <span className="cv-art-label">{modeOf(post.mode).name}</span>
      </div>
    </div>
    <div className="cv-film-info"><strong>{post.title}</strong><small>{status(post)}</small></div>
  </a>;
}

export function Home({ lab }: { lab: Lab }) {
  const [mode, setMode] = useState<ModeId | "">(""), [selected, setSelected] = useState<string | null>(null);
  const show = nowShowing(lab.posts);
  const projects = show ? [show, ...[...comingUp(lab.posts), ...waiting(lab.posts)].filter(p => p.id !== show.id)] : [];
  const current = Math.max(0, projects.findIndex(p => p.id === selected));
  const cards = projects.length > 3 ? Array.from({ length: 3 }, (_, i) => projects[(current + i - 1 + projects.length) % projects.length]) : projects;
  function move(offset: number) {
    if (projects.length) setSelected(projects[(current + offset + projects.length) % projects.length].id);
  }
  return <div className="cv-studio">
    <div className="cv-welcome">
      <div><h1>Good morning,<br className="cv-greeting-break" /> <span>where should we start?</span></h1></div>
      <a className="cv-director-link" href="#talk"><Icon name="talk" /> Director <Icon name="next" /></a>
    </div>

    <section className="cv-priority" aria-labelledby="cv-next">
      <div><p className="cv-eyebrow" id="cv-next">Next move</p>
        <h2>{show ? show.title : "Make your first video"}</h2>
        <p className="cv-priority-detail">{show ? `${status(show)}${show.postDate ? ` · ${show.postDate < lab.today ? "Was due" : "Posts"} ${near(show.postDate, lab.today)}` : ""}` : "Choose a format and start with your idea."}</p></div>
      {show ? <a className="gold cv-action" href={"#edit/" + show.id}>{show.stage === "cut" ? "Watch it" : "Keep going"} <Icon name="next" /></a>
        : <a className="gold cv-action" href="#cv-start" onClick={e => { e.preventDefault(); document.getElementById("cv-start")?.scrollIntoView({ block: "start" }); document.querySelector<HTMLButtonElement>("#cv-start .modes button")?.focus({ preventScroll: true }); }}>Start a video <Icon name="next" /></a>}
    </section>

    <section className="cv-projects" aria-labelledby="cv-projects-title">
      <div className="cv-section-heading"><h2 id="cv-projects-title">Your current videos</h2>
        {projects.length > 1 ? <div className="cv-controls" role="group" aria-label="Browse videos">
          <button type="button" onClick={() => move(-1)} aria-label="Previous video"><Icon name="back" /></button>
          <button type="button" onClick={() => move(1)} aria-label="Next video"><Icon name="next" /></button>
        </div> : null}
      </div>
      {projects.length ? <div className="cv-gallery" aria-label="Current videos" data-count={cards.length}>
        {cards.map(p => <FilmCard key={p.id} post={p} active={p.id === projects[current]?.id} />)}
      </div> : <div className="cv-gallery cv-empty-gallery">
        <div className="cv-empty-frame" aria-hidden="true"><Icon name="edit" /></div><p>Your film shelf is empty.</p>
      </div>}
      <p className="cv-gallery-label">{projects.length ? "Project cards · artwork, not video previews" : "New projects will appear here."}</p>
    </section>

    <div className="cv-workspace">
      <section className="cv-panel cv-creation" id="cv-start">
        <div className="cv-section-heading"><h2>Start a video</h2></div>
        <p className="cv-subtitle">What's going on? Tell me the idea.</p>
        <ModeKeys value={mode} pick={m => setMode(m === mode ? "" : m)} />
        {mode ? <NewIdea lab={lab} mode={mode} button="Start" done={p => { location.hash = "edit/" + p.id; }} /> : null}
        <a className="cv-text-link" href="#talk">Talk it through with your Director <Icon name="next" /></a>
      </section>
      <section className="cv-panel cv-tasks" aria-labelledby="cv-tasks-title">
        <h2 id="cv-tasks-title">Today's three</h2>
        {projects.length ? <ul>{projects.slice(0, 3).map(p => <li key={p.id}><a href={"#edit/" + p.id}>
          <span className="cv-task-dot" aria-hidden="true"/><span><strong>{TASK[p.stage]}</strong><small>{p.title}</small></span><Icon name="next" />
        </a></li>)}</ul> : <p className="cv-subtitle">No tasks yet. Start an idea to build your list.</p>}
      </section>
      <section className="cv-panel cv-growth" aria-labelledby="cv-growth-title">
        <h2 id="cv-growth-title">Road to 20K</h2>
        <p className="cv-eyebrow">Follower goal</p>
        <div className="cv-goal-line" aria-hidden="true" />
        <p className="cv-subtitle">Follower progress isn't available in this Lab yet.</p>
      </section>
    </div>
  </div>;
}
