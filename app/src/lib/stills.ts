// One still per video for the library, taken from the real footage. Stills are drawn one at a time
// (phones allow few videos at once) and kept in this browser, so each video is read only once.
import { loadSourceUrl, type Video } from "./labDocs";
/** A finished file that isn't on a card of the older kind. `key` names this exact cut; the link to it may change. */
export type From = { key: string; url: string };
// Kept in the video's own shape, 480 on the short side. The older box held upright crops, so it goes.
const BOX = "studio-stills-2", SHORT = 480;
try { void caches.delete("studio-stills").catch(() => undefined); } catch { /* no cache here */ }
const clip = (u?: string) => !!u && /^https:\/\/.+\.(mp4|mov)(\?|$)/i.test(u);
let line: Promise<unknown> = Promise.resolve();
const failed = new Set<string>(); // tried this visit and couldn't be drawn: don't spend data on it again

export const stillOf = (v: Video, stop: AbortSignal) => still(keyOf(v), async () => clip(v.link) ? v.link! : loadSourceUrl(v.upload!.id!), stop);
export const stillFrom = (f: From, stop: AbortSignal) => still(keyFrom(f.key), async () => f.url, stop);
const keyFrom = (from: string) => "/still?of=" + encodeURIComponent(from);
/** A picture the Editor already made for a card whose link is a page, not a video: a clean frame, or else the cover. */
export function coverOf(v: Video): string {
  if (clip(v.link)) return "";
  const x = v as Video & { coverFrames?: unknown; recommended?: unknown }, all = (Array.isArray(v.variants) ? v.variants : []) as { name?: string; cover?: unknown }[];
  const by = (n: unknown) => all.find(a => n && a.name === n)?.cover;
  return [Array.isArray(x.coverFrames) ? x.coverFrames[0] : "", by(v.pickedVariant), by(x.recommended), ...all.map(a => a.cover)].find((u): u is string => typeof u === "string" && /^https:\/\/.+\.(jpe?g|png|webp)(\?|$)/i.test(u)) || "";
}

function still(key: string, where: () => Promise<string>, stop: AbortSignal): Promise<Blob | null> {
  if (!key || failed.has(key)) return Promise.resolve(null);
  return kept(key).then(hit => hit || (line = line.then(async () => {
    if (stop.aborted || failed.has(key)) return null;
    const twin = await kept(key); if (twin) return twin; // the same video shown twice on one screen
    try {
      const url = await where();
      if (stop.aborted) return null;
      const b = await draw(url, stop);
      if (!b && !stop.aborted) failed.add(key);
      if (b) try { await (await caches.open(BOX)).put(key, new Response(b)); } catch { /* no room: draw it again next time */ }
      return b;
    } catch { if (!stop.aborted) failed.add(key); return null; }
  })) as Promise<Blob | null>);
}
// The link is part of the key, so a new cut gets a new still.
function keyOf(v: Video) {
  const from = clip(v.link) ? v.link!.split("?")[0] : v.upload?.done && v.upload.id ? v.upload.id : "";
  return from ? keyFrom(from) : "";
}
/** Forget one deleted video's still, or every still when a different person signs in. */
export async function dropStills(v?: Video) { try { if (!v) await caches.delete(BOX); else { const k = keyOf(v); if (k) await (await caches.open(BOX)).delete(k); } } catch { /* no cache here */ } }
/** Forget the stills of a deleted Cinematic, Yap or Music video, by the id of its clips. */
export async function dropCuts(id: string) { try { const box = await caches.open(BOX), mine = keyFrom(`room/${id}/`); for (const r of await box.keys()) if (r.url.includes(mine)) await box.delete(r); } catch { /* no cache here */ } }
async function kept(key: string) { try { return await (await (await caches.open(BOX)).match(key))?.blob() || null; } catch { return null; } }

function draw(url: string, stop: AbortSignal): Promise<Blob | null> {
  return new Promise(ok => {
    const v = document.createElement("video"), end = (b: Blob | null) => { clearTimeout(t); stop.removeEventListener("abort", quit); v.onseeked = v.onerror = v.onloadedmetadata = null; v.removeAttribute("src"); v.load(); ok(b); };
    const quit = () => end(null), t = setTimeout(quit, 12000);
    stop.addEventListener("abort", quit);
    v.muted = true; v.playsInline = true; v.preload = "auto"; v.crossOrigin = "anonymous"; v.onerror = quit;
    v.onloadedmetadata = () => { v.currentTime = Math.min(1, (v.duration || 0) / 3); };
    v.onseeked = () => {
      const c = document.createElement("canvas"), x = c.getContext("2d"), s = Math.min(1, SHORT / Math.min(v.videoWidth, v.videoHeight));
      if (!x || !v.videoWidth) return end(null);
      c.width = Math.round(v.videoWidth * s); c.height = Math.round(v.videoHeight * s);
      try { x.drawImage(v, 0, 0, c.width, c.height); c.toBlob(end, "image/jpeg", 0.72); } catch { end(null); }
    };
    v.src = url;
  });
}
