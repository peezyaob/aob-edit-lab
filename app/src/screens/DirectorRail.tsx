import { useMemo, useState } from "react";
import { sec } from "../lib/editModel";
import type { Mark } from "../lib/directorMarks";
import "./directorRail.css";

function stamp(t: number) {
  const n = Math.floor(sec(t)*100);
  return [Math.floor(n/6000), Math.floor(n/100)%60, n%100].map(x => String(x).padStart(2,"0")).join(":");
}

type Props = {
  marks: Mark[]; cues: {start:number; text:string}[]; head:number;
  jump: (at:number) => void;
};

export function DirectorRail({marks,cues,head,jump}: Props) {
  const [open,setOpen] = useState(false);
  const [tab,setTab] = useState<"Director"|"Captions">("Director");
  const [query,setQuery] = useState("");
  const captions = useMemo<Mark[]>(() => cues.map(q => ({
    at:q.start, title:q.text, lane:"Captions", reason:""
  })),[cues]);
  const mode = !marks.length ? "Captions" : !captions.length ? "Director" : tab;
  const all = mode === "Captions" ? captions : marks;
  const rows = useMemo(() => mode === "Director" ? all :
    all.filter(m => m.title.toLowerCase().includes(query.trim().toLowerCase())), [all,mode,query]);
  if (!marks.length && !captions.length) return null;
  const next = rows.findIndex(m => m.at > head);
  const current = next === -1 ? rows.length-1 : next-1;
  let prev = current;
  while (prev >= 0 && rows[prev].at === head) prev--;
  return <div className="dr">
    <div className="dr-bar">
      <button type="button" aria-label="Previous moment" disabled={prev < 0} onClick={()=>jump(rows[prev].at)}>‹</button>
      <button type="button" className="dr-toggle" aria-expanded={open} onClick={()=>setOpen(!open)}>
        <span>{mode} · {rows.length}</span>
        <b>{current >= 0 ? rows[current].title : rows.length ? "Next · " + rows[0].title : "No matches"}</b>
      </button>
      <button type="button" aria-label="Next moment" disabled={next < 0} onClick={()=>jump(rows[next].at)}>›</button>
    </div>
    {open && <div className="dr-body">
      {!!marks.length && !!captions.length && <div className="dr-tabs">
        {(["Director","Captions"] as const).map(name=><button key={name} aria-pressed={mode===name} onClick={()=>setTab(name)}>{name}</button>)}
      </div>}
      {mode === "Captions" ? <input type="search" aria-label="Find spoken words" placeholder="Find spoken words" value={query} onChange={e=>setQuery(e.target.value)}/> :
        <p>Planned effects · Tap to check the render</p>}
      <div className="dr-list">
        {rows.map((m,n)=><button key={n} className="dr-row" aria-current={n===current ? "true" : undefined}
          onClick={()=>{jump(m.at);setOpen(false);}}>
          <span>{stamp(m.at)}</span><div><b>{m.title}</b>{m.reason && <small>{m.reason}</small>}</div>
        </button>)}
      </div>
    </div>}
  </div>;
}
