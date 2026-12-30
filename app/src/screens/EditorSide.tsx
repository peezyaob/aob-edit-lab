import { useEffect, useRef, useState } from "react";
import { clipLen, clipStart, sec, type EditDoc, type Ticks } from "../lib/editModel";
import { tileFor, type Film } from "./Timeline";
import { Seg } from "./Controls";
import { Icon } from "./icons";

const WIDE = "(min-width:1200px) and (min-height:501px)";
/** True when there is room for the panels beside the picture. */
export function useWide() {
  const [wide, setWide] = useState(() => matchMedia(WIDE).matches);
  useEffect(() => { const m = matchMedia(WIDE), on = () => setWide(m.matches); m.addEventListener("change", on); return () => m.removeEventListener("change", on); }, []);
  return wide;
}
const short = (t: Ticks) => { const s = Math.max(0, Math.floor(sec(t))); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

function Still({ film, at }: { film: Film | null; at: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = ref.current, i = film ? tileFor(film, at) : -1; if (!el || !film || i < 0) return;
    el.width = film.w; el.height = film.h;
    el.getContext("2d")!.drawImage(film.sheet, (i % film.cols) * film.w, Math.floor(i / film.cols) * film.h, film.w, film.h, 0, 0, film.w, film.h);
  }, [film, film?.version, at]);
  return <canvas ref={ref} width={54} height={96} aria-hidden="true" />;
}

/** The words and the clips of this edit, beside the picture on a computer. Everything here only moves the playhead or picks something. */
export function EditorSide({ doc, cues, head, sel, film, locked, onCue, onClip, onAdd }: {
  doc: EditDoc; cues: { id: string; start: Ticks; end: Ticks; text: string }[]; head: Ticks; sel: string; film: Film | null; locked: boolean;
  onCue: (id: string, at: Ticks) => void; onClip: (id: string, at: Ticks) => void; onAdd: () => void;
}) {
  const [tab, setTab] = useState<"Script" | "Clips">(cues.length ? "Script" : "Clips");
  return <aside className="ws-side" aria-label="Script and clips">
    <Seg value={tab} options={[{ v: "Script", label: "Script" }, { v: "Clips", label: "Clips" }]} onPick={setTab} label="Script or clips" />
    {tab === "Script" ? cues.length ? <div className="side-list">{cues.map((q, i) => <button key={q.id + i} className="side-line" disabled={locked} aria-current={head >= q.start && head < q.end || undefined} onClick={() => onCue(q.id, q.start)}><span>{short(q.start)}</span><b>{q.text}</b></button>)}</div>
      : <p className="meta">The words show here once this video has captions.</p>
      : <><div className="side-list">{doc.clips.map((c, i) => <button key={c.id} className="side-clip" disabled={locked} aria-current={sel === c.id || undefined} onClick={() => onClip(c.id, clipStart(doc, c.id)!)}>
        {c.media ? <i><Icon n="video" /></i> : <Still film={film} at={sec(c.in)} />}<span><b>Clip {i + 1}</b><small>{sec(clipLen(c)).toFixed(1)} s</small></span></button>)}</div>
        <button className="btn ghost wide" disabled={locked} onClick={onAdd}><Icon n="plus" />Add a clip</button></>}
  </aside>;
}
