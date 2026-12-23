import { useEffect, useRef, useState } from "react";
import { sec, ticks, type Layer, type Ticks } from "../lib/editModel";
import { dropAsset, keepFile } from "../lib/media";
import { Sheet } from "./LayerSheets";
import { Icon } from "./icons";

export type Given = { name: string; blob?: Blob; url?: string };
/** The approved AI clip handed to the editor, if it's something that can be used at all. */
export function givenClip(c: unknown): Given | null {
  const x = c as Partial<Given> | null | undefined; if (!x || typeof x !== "object") return null;
  const name = typeof x.name === "string" && x.name.trim() ? x.name.trim().slice(0, 80) : "AI clip";
  if (x.blob instanceof Blob && x.blob.size) return { name, blob: x.blob };
  if (typeof x.url !== "string" || !x.url.trim()) return null;
  try { const u = new URL(x.url, location.href); return u.protocol === "https:" || u.protocol === "blob:" || (u.protocol === "http:" && u.origin === location.origin) ? { name, url: u.href } : null; } catch { return null; }
}
async function fetched(c: Given, signal: AbortSignal): Promise<File> {
  let b = c.blob;
  if (!b) { const r = await fetch(c.url!, { signal }).catch(() => null); if (!r?.ok) throw new Error("That clip couldn't be loaded. Its link may have run out, or its site won't let this page read it. Go back and open it again, or save it to this device and use Add clips."); b = await r.blob(); }
  const type = /^(video|image)\//.test(b.type) ? b.type : /\.webm(\?|$)/i.test(c.url || c.name) ? "video/webm" : "video/mp4"; // some servers don't say what a file is
  return new File([b], c.name, { type });
}
/** Puts an approved AI clip over the footage. It lands as a B-roll layer, so the sound under it stays and it can be moved or deleted. */
export function ClipSheet({ clip, stretch, add, onClose }: { clip: Given; stretch: [Ticks, Ticks] | null; add: (l: Omit<Layer, "id" | "start" | "end">, seconds: number, at?: Ticks, say?: string) => void; onClose: () => void }) {
  const [busy, setBusy] = useState(""), [err, setErr] = useState("");
  // Closing the sheet while it loads calls it off: nothing lands later, and no copy is left behind.
  const off = useRef(new AbortController()); useEffect(() => { const c = off.current = new AbortController(); return () => c.abort(); }, []);
  async function put(how: "head" | "over") {
    setBusy(how); setErr(""); const { signal } = off.current;
    try {
      const f = await fetched(clip, signal); if (signal.aborted) return;
      const a = await keepFile(f, "picture"); if (signal.aborted) { void dropAsset(a.id).catch(() => {}); return; }
      const still = a.type.startsWith("image/"), len = still ? 3 : a.seconds, room = stretch ? sec(stretch[1] - stretch[0]) : 0;
      const l = { kind: "broll" as const, media: a.id, name: a.name, still, ...(still ? {} : { mediaLen: ticks(a.seconds) }), x: 0.5, y: 0.5, s: 1 };
      if (how === "head") add(l, len, undefined, "Clip added at the playhead. The sound under it stays.");
      else add(l, still ? room : Math.min(len, room), stretch![0], !still && len < room - 0.05 ? `The clip is ${len.toFixed(1)} s, so it covers the first ${len.toFixed(1)} s of that stretch.` : "The clip covers that stretch. The sound under it stays.");
    } catch (x) { if (signal.aborted) return; setErr(x instanceof Error ? x.message : "That clip couldn't be added."); setBusy(""); }
  }
  return <Sheet title="Add the AI clip" onClose={onClose}>
    <p className="meta">{clip.name}</p>
    <div className="rows">
      {stretch ? <button className="rowbtn" disabled={!!busy} onClick={() => void put("over")}><Icon n="video" /><span><b>{busy === "over" ? "Adding…" : "Cover the selected stretch"}</b><small>{sec(stretch[1] - stretch[0]).toFixed(1)} s, with the original sound kept</small></span></button> : null}
      <button className="rowbtn" disabled={!!busy} onClick={() => void put("head")}><Icon n="plus" /><span><b>{busy === "head" ? "Adding…" : "Put it at the playhead"}</b><small>Over the footage, with the original sound kept</small></span></button>
    </div>
    {err ? <p className="warn" role="alert">{err}</p> : null}
    <p className="meta">It lands as a B-roll layer. Move it, trim it or delete it any time. The clip's own sound isn't used.</p>
  </Sheet>;
}
