import { useEffect, useState } from "react";
import type { Video } from "../lib/labDocs";
import { loadScripts, type Script } from "../lib/scripts";
import { PHASES, phaseMarks, phaseOf, type Phase } from "../lib/phases";
import { Icon } from "./icons";

export type PhaseAct = { label: string; go: () => void };
/** The project's six phases. It opens on the current one; tap another to see what's there. */
export function PhaseTrack({ video, acts, onScript }: { video: Video; acts: Record<Exclude<Phase, "plan">, { note: string; acts: PhaseAct[] }>; onScript?: (id: string, filmed: boolean) => void }) {
  const now = phaseOf(video), marks = phaseMarks(video), [on, setOn] = useState<Phase>(now), [script, setScript] = useState<Script | null>(null);
  useEffect(() => setOn(now), [now]);
  const sid = String((video as Video & { scriptId?: unknown }).scriptId || "");
  useEffect(() => { if (on !== "plan" || !sid) return; let live = true; loadScripts().then(l => { if (live) setScript(l.find(x => x.id === sid) || null); }, () => {}); return () => { live = false; }; }, [on, sid]);
  const p = on === "plan" ? { note: !sid ? "This one has no script." : script ? String(script.hook || script.title || "") : "Made from a script.",
    acts: sid && onScript ? [{ label: "Open the script", go: () => onScript(sid, script?.status === "filmed") }] : [] } : acts[on];
  const word = { done: "done", now: "current", next: "not started", skipped: "skipped" };
  return <div className="phases">
    <div className="ph-row" role="group" aria-label="Project phases">{PHASES.map(x => <button key={x.id} className={"ph " + marks[x.id]} aria-pressed={on === x.id} onClick={() => setOn(x.id)}>
      <i aria-hidden="true">{marks[x.id] === "done" ? <Icon n="check" size={13} /> : null}</i><span>{x.title}</span><span className="sr-only">, {word[marks[x.id]]}</span></button>)}</div>
    <div className="ph-panel"><p>{p.note}</p>{p.acts.length ? <div className="chips">{p.acts.map(a => <button key={a.label} className="chip" onClick={a.go}>{a.label}</button>)}</div> : null}</div>
  </div>;
}
