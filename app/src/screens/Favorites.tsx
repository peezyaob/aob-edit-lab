import { useEffect, useState, type ReactNode } from "react";
import type { Brand } from "../lib/brands";
import { KINDS, type Design } from "../lib/design";
import { savedDesigns } from "../lib/designStore";
import type { FavKind } from "../lib/library.ts";
import { listAssets, type Asset } from "../lib/media";
import { isReady, tools } from "../lib/registry";
import { loadCollection, type Doc } from "../lib/studioDocs";
import { useBrands } from "./DesignPreview";
import { Fav, FavFull, useFavorites } from "./Fav";
import type { DesignStart } from "./Design";
import { REEL_FX } from "../lib/reelfx";
import { FAV_ID } from "./ReelFx";
import { SOUND_FX, SOUND_ID } from "../lib/soundfx";
import { openClip, plainName, type PhoneClip } from "./PhoneEdits";
import { Icon } from "./icons";

type Row = { kind: FavKind; id: string; name: string; note: string; go?: () => void };
const LABEL: [FavKind, string, string][] = [["broll", "B-roll", "video"], ["effect", "Effects", "effects"], ["brand", "Brands", "color"], ["file", "Phone files", "upload"], ["design", "Designs", "image"]];
/** Assets, Favorites: one list across everything the Lab has, and the place to add to it. */
export function Favorites({ onDesign, onPhone, onPart }: { onDesign: (start?: DesignStart) => void; onPhone: (c: PhoneClip) => void; onPart: (part: "brand" | "library" | "effects" | "sounds" | "phone") => void }) {
  const favs = useFavorites(), [tab, setTab] = useState<"" | FavKind>(""), [q, setQ] = useState(""), [say, setSay] = useState("");
  const [broll, setBroll] = useState<Doc[] | null>(null), [files, setFiles] = useState<Asset[] | null>(null), [bad, setBad] = useState<FavKind[]>([]), [designs] = useState<Design[]>(() => savedDesigns().list), { brands, state } = useBrands();
  useEffect(() => {
    let live = true; const miss = (k: FavKind) => () => { if (live) setBad(b => [...b, k]); };
    loadCollection("broll").then(l => { if (live) setBroll(l); }, miss("broll")); listAssets().then(l => { if (live) setFiles(l); }, miss("file"));
    return () => { live = false; };
  }, []);
  const all: Record<FavKind, Row[] | null> = {
    broll: broll && broll.map(x => ({ kind: "broll", id: x.id, name: String(x.desc || "Clip"), note: Number(x.lengthSec) > 0 ? `${Math.round(Number(x.lengthSec))} s` : "", go: () => onPart("library") })),
    effect: tools.filter(t => ["hook-effect", "visual", "render-family", "color", "captions", "audio"].includes(t.category) && isReady(t)).map(t => ({ kind: "effect", id: t.id, name: t.name, note: t.description || "", go: () => onPart("effects") } as Row)).concat(SOUND_FX.map(f => ({ kind: "effect", id: SOUND_ID + f.id, name: f.name, note: `Sound for ${f.use}`, go: () => onPart("sounds") } as Row))).concat(REEL_FX.map(f => ({ kind: "effect", id: FAV_ID(f.id), name: f.name, note: f.what, go: () => onPart("effects") }))),
    brand: state === "loading" ? null : brands.map((b: Brand) => ({ kind: "brand", id: b.id, name: b.name, note: b.handle, go: () => onPart("brand") })),
    file: files && files.map(a => ({ kind: "file", id: a.id, name: plainName(a.name), note: a.type.startsWith("audio/") ? "Sound" : a.type.startsWith("image/") ? "Picture" : "Video",
      go: a.type.startsWith("video/") ? () => void openClip(a.id).then(onPhone, x => setSay(x.message)) : () => onPart("phone") })),
    design: designs.map(d => ({ kind: "design", id: d.id, name: d.name, note: KINDS.find(k => k.id === d.kind)?.name || "", go: () => onDesign({ open: d.id }) })),
  };
  const failed = (k: FavKind) => bad.includes(k) || (k === "brand" && state === "bad"), t = q.trim().toLowerCase();
  const line = (r: Row, icon: string): ReactNode => <li key={r.kind + r.id}>{r.go ? <button className="lib-open" onClick={r.go}><Icon n={icon} size={20} /><span><b>{r.name}</b>{r.note ? <small>{r.note}</small> : null}</span></button>
    : <div className="lib-open"><Icon n={icon} size={20} /><span><b>{r.name}</b><small>{r.note}</small></span></div>}<Fav favs={favs} kind={r.kind} id={r.id} name={r.name} /></li>;
  const mine = LABEL.map(([k, label, icon]) => ({ k, label, icon, rows: favs.list.filter(f => f.kind === k).map((f): Row => all[k]?.find(r => r.id === f.id) || { ...f, note: !all[k] && !failed(k) ? "Loading…" : failed(k) ? "Couldn't be checked just now" : "No longer there" }) })).filter(g => g.rows.length);
  const now = LABEL.find(l => l[0] === tab), rows = tab ? all[tab] : null, hits = (rows || []).filter(r => !t || (r.name + " " + r.note).toLowerCase().includes(t));
  return <section className="lib">
    <p className="meta">Kept in this browser only.</p>
    <FavFull favs={favs} />{say ? <p className="warn" role="alert">{say}</p> : null}
    <div className="chips scroll" role="group" aria-label="Show">{[["", "Favorites"] as const, ...LABEL].map(([k, l]) => <button key={k} className={"chip" + (tab === k ? " on" : "")} aria-pressed={tab === k} onClick={() => { setTab(k); setQ(""); }}>{l}</button>)}</div>
    {!now ? mine.length ? mine.map(g => <div key={g.k}><h3>{g.label}</h3><ul className="lib-list">{g.rows.map(r => line(r, g.icon))}</ul></div>) : <p className="empty">No favorites yet. Pick a kind above and tap a bookmark.</p>
      : failed(now[0]) && !rows ? <p className="warn" role="alert">{now[1]} didn't load. Check your connection and open this page again.</p> : !rows ? <p className="meta" role="status">Loading…</p> : !rows.length ? <p className="empty">Nothing there yet.</p>
      : <>{rows.length > 8 ? <input type="search" aria-label={"Find in " + now[1]} placeholder="Find" value={q} onChange={e => setQ(e.target.value)} /> : null}
        {hits.length ? <ul className="lib-list">{hits.slice(0, 80).map(r => line(r, now[2]))}</ul> : <p className="meta">Nothing matches that.</p>}{hits.length > 80 ? <p className="meta">Showing 80 of {hits.length}. Search to find the rest.</p> : null}</>}
  </section>;
}
