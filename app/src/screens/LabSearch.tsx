import { useEffect, useRef, useState } from "react";
import { loadVideos, type Video } from "../lib/labDocs";
import { loadCollection, type Doc } from "../lib/studioDocs";

// The classic "Search clips, scripts and notes" (index.html renderGlobalSearch / searchText). Reads only.
// Same matching: videos by title, topic, stage, source, kind, their script's title and note text;
// each matching note; scripts (not skipped) by title, topic, hook, body and questions; carousels by title, topic, from.
// First 14 matches.
type AnyDoc = Record<string, any> & { id: string };
export type Hit = { kind: string; title: string; detail: string; go: { video?: string; script?: string; filmed?: boolean; carousels?: boolean } };
const mmss = (t: unknown) => { const n = Math.max(0, Math.round(Number(t) || 0)); return Math.floor(n / 60) + ":" + ("0" + n % 60).slice(-2); };

export function searchLab(qIn: string, videos: AnyDoc[], scripts: AnyDoc[], cars: AnyDoc[]): Hit[] {
  const q = qIn.trim().toLowerCase(); if (!q) return [];
  const hits: Hit[] = [];
  const scriptOf = (v: AnyDoc) => scripts.find(x => String(x.id) === String(v.scriptId));
  videos.forEach(v => {
    const sc = scriptOf(v), notes = Array.isArray(v.notes) ? v.notes.map((n: any) => String(n && n.text || "")).join(" ") : "";
    const hay = [v.title, v.topic, v.stage, v.source, v.kind, sc && sc.title, notes].join(" ").toLowerCase();
    if (hay.indexOf(q) >= 0) hits.push({ kind: "Clip", title: String(v.title || "Untitled clip"), detail: (sc ? String(sc.title) + " · " : "") + String(v.stage || ""), go: { video: v.id } });
    (Array.isArray(v.notes) ? v.notes : []).forEach((n: any) => {
      if (String(n && n.text || "").toLowerCase().indexOf(q) >= 0) hits.push({ kind: "Note · " + mmss(n.t), title: String(v.title || "Untitled clip"), detail: String(n.text || ""), go: { video: v.id } });
    });
  });
  scripts.filter(s => s.status !== "skipped" && [s.title, s.topic, s.hook, [s.body || ""].flat().join(" "), [s.questions || ""].flat().join(" ")].join(" ").toLowerCase().indexOf(q) >= 0)
    .forEach(s => hits.push({ kind: "Script", title: String(s.title || "Untitled script"), detail: String(s.topic || s.status || ""), go: { script: s.id, filmed: s.status === "filmed" } }));
  cars.filter(c => [c.title, c.topic, c.from].join(" ").toLowerCase().indexOf(q) >= 0)
    .forEach(c => hits.push({ kind: "Carousel", title: String(c.title || "Untitled carousel"), detail: String(c.topic || "Publishing"), go: { carousels: true } }));
  return hits;
}

export function LabSearch({ onVideo, onScript, onCarousels }: { onVideo: (v: Video) => void; onScript: (id: string, filmed: boolean) => void; onCarousels: () => void }) {
  const [data, setData] = useState<{ videos: AnyDoc[]; scripts: AnyDoc[]; cars: AnyDoc[] } | null>(null);
  const [q, setQ] = useState(""), [err, setErr] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  function load() {
    setErr(false);
    Promise.all([loadVideos(), loadCollection("scripts"), loadCollection("carousels")])
      .then(([videos, scripts, cars]) => setData({ videos: videos as AnyDoc[], scripts: scripts as Doc[], cars: cars as Doc[] }), () => setErr(true));
  }
  // The header button opens this, so it is ready to type in as soon as it shows.
  useEffect(() => { box.current?.focus(); load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const hits = data ? searchLab(q, data.videos, data.scripts, data.cars) : [];
  function go(h: Hit) {
    if (h.go.video) { const v = data?.videos.find(x => x.id === h.go.video); if (v) onVideo(v as Video); }
    else if (h.go.script) onScript(h.go.script, !!h.go.filmed);
    else onCarousels();
  }
  return <div className="opt labsearch" role="search">
    <label className="label" htmlFor="lab-q">Search your Lab</label>
    <input ref={box} id="lab-q" type="search" autoComplete="off" placeholder="Title, script, or a note…" value={q} onChange={e => setQ(e.target.value)} />
    <div className="lab-results" role="listbox" aria-label="Matches">
      {err ? <p className="warn">Search could not load. Check your connection. <button className="link" onClick={load}>Try again</button></p>
        : !data ? <p className="meta">Loading…</p>
        : !q.trim() ? <p className="meta">Type to search your clips, scripts, and notes.</p>
        : !hits.length ? <p className="meta">No clips, scripts, or notes match “{q.trim().toLowerCase()}”.</p>
        : <>{hits.slice(0, 14).map((h, i) => <button key={i} type="button" role="option" aria-selected={false} onClick={() => go(h)}>
            <b>{h.title}</b><small>{h.kind + (h.detail ? " · " + h.detail : "")}</small></button>)}
          {hits.length > 14 ? <p className="meta">Showing the first 14 matches.</p> : null}</>}
    </div>
  </div>;
}
