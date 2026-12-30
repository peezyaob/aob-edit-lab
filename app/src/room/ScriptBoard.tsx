import type { Mode, Shot, Work } from "./modes";
import type { Post } from "./posts";
import type { Lab } from "./Room";
import { Words } from "./parts";
import { scriptDirection } from "./scriptDirection";

/** Show the saved notes, not invented direction. Empty fields remain visibly unspecified. */
function ShotNotes({ shot }: { shot: Shot }) {
  return <div className="sd-shot">
    <div className="sd-shot-kind">{shot.on === "camera" ? "To camera" : "B-roll"}{shot.spot ? ` · ${shot.spot}` : ""}</div>
    <dl className="sd-notes">
      <div><dt>Delivery</dt><dd>{shot.how || "Not specified"}</dd></div>
      <div><dt>Camera</dt><dd>{shot.text}{shot.shoot ? <small>{shot.shoot}</small> : null}</dd></div>
      <div><dt>On screen</dt><dd>{shot.screen || "Not specified"}</dd></div>
    </dl>
  </div>;
}

/** Existing script edits and mode switches keep their original save paths. Director notes are read-only. */
export function Script({ lab, post, mode, w, set, skip }: { lab: Lab; post: Post; mode: Mode; w: Work; set: (how: (w: Work) => Partial<Work>) => Promise<boolean>; skip: boolean }) {
  const field = w.form === "points" ? "point" as const : "text" as const;
  const { byPart, unlinked } = scriptDirection(w.lines, w.shots);
  const wordsLabel = field === "points" ? "Talking points" : "Spoken words";
  return <div className="sd-board">
    {mode.id === "yap" ? <div className="pair" role="group" aria-label="How to read it">{(["script", "points"] as const).map(f => <button key={f} aria-pressed={w.form === f} onClick={() => void set(() => ({ form: f }))}>{f === "script" ? "Full script" : "Talking points"}</button>)}</div> : null}
    <div className="sd-header"><h3>{wordsLabel}</h3><h3>Director view</h3></div>
    {!w.shots.length ? <p className="sd-pending">Direction is added at the filming-plan step. For now, the beat guide shows the format's intent.</p> : null}
    <div className="lines sd-beats">{w.lines.map(l => {
      const part = mode.parts.find(p => p.id === l.part)!;
      const shots = byPart.get(l.part) || [], chosenOpening = skip && l.part === mode.parts[0].id;
      return <div className="sd-beat" data-part={l.part} key={l.part + field}>
        <div className="sd-words">
          <div className="sd-beat-title"><h3>{part.name}</h3>{chosenOpening ? <span>Chosen opening</span> : null}</div>
          {chosenOpening ? <p className="sd-opening">{l.text}</p> : <Words id={`${post.id}.${mode.id}.${l.part}.${field}`} saved={l[field]} name={part.name} rows={Math.min(9, Math.ceil(l[field].length / 42) || 1)} lab={lab} mic={false}
            save={s => set(w => ({ lines: w.lines.map(x => x.part === l.part ? { ...x, [field]: s || x[field] } : x) }))} />}
          {field === "text" && l.added?.length ? <small className="r-new"><b>New, not your words:</b> {l.added.join(" ")}</small> : null}
        </div>
        <div className="sd-director">
          <h4 className="sd-mobile-director">Director view</h4>
          {shots.length ? <><ShotNotes shot={shots[0]} />{shots.length > 1 ? <details className="sd-more-shots"><summary>{shots.length - 1} more {shots.length === 2 ? "shot" : "shots"}</summary>{shots.slice(1).map((s, i) => <ShotNotes key={i} shot={s} />)}</details> : null}</>
            : <div className="sd-unplanned"><b>Beat guide</b><p>{part.what}</p><small>{w.shots.length ? "No saved shot is linked to these words." : "Delivery, camera and on-screen notes not planned yet."}</small></div>}
        </div>
      </div>;
    })}</div>
    {unlinked.length ? <details className="sd-unlinked"><summary>Other saved shots · not linked to a script beat</summary><p className="sd-pending">These shots have no unique match to the current spoken words. They remain in your filming plan.</p>{unlinked.map((s, i) => <ShotNotes key={i} shot={s} />)}</details> : null}
  </div>;
}
