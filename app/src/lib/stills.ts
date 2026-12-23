// One still per video for the library, taken from the real footage. Stills are drawn one at a time
// (phones allow few videos at once) and kept in this browser, so each video is read only once.
import { loadSourceUrl, type Video } from "./labDocs";
const BOX = "studio-stills", W = 360, H = 640;
const clip = (u?: string) => !!u && /^https:\/\/.+\.(mp4|mov)(\?|$)/i.test(u);
let line: Promise<unknown> = Promise.resolve();

export function stillOf(v: Video, stop: AbortSignal): Promise<Blob | null> {
  // The link is part of the key, so a new cut gets a new still.
  const from = clip(v.link) ? v.link!.split("?")[0] : v.upload?.done && v.upload.id ? v.upload.id : "";
  if (!from) return Promise.resolve(null);
  const key = "/still?of=" + encodeURIComponent(from);
  return kept(key).then(hit => hit || (line = line.then(async () => {
    if (stop.aborted) return null;
    try {
      const b = await draw(clip(v.link) ? v.link! : await loadSourceUrl(v.upload!.id!), stop);
      if (b) try { await (await caches.open(BOX)).put(key, new Response(b)); } catch { /* no room: draw it again next time */ }
      return b;
    } catch { return null; }
  })) as Promise<Blob | null>);
}
async function kept(key: string) { try { return await (await (await caches.open(BOX)).match(key))?.blob() || null; } catch { return null; } }

function draw(url: string, stop: AbortSignal): Promise<Blob | null> {
  return new Promise(ok => {
    const v = document.createElement("video"), end = (b: Blob | null) => { clearTimeout(t); stop.removeEventListener("abort", quit); v.onseeked = v.onerror = v.onloadedmetadata = null; v.removeAttribute("src"); v.load(); ok(b); };
    const quit = () => end(null), t = setTimeout(quit, 12000);
    stop.addEventListener("abort", quit);
    v.muted = true; v.playsInline = true; v.preload = "auto"; v.crossOrigin = "anonymous"; v.onerror = quit;
    v.onloadedmetadata = () => { v.currentTime = Math.min(1, (v.duration || 0) / 3); };
    v.onseeked = () => {
      const c = document.createElement("canvas"), x = c.getContext("2d"); c.width = W; c.height = H;
      if (!x || !v.videoWidth) return end(null);
      const s = Math.max(W / v.videoWidth, H / v.videoHeight), w = v.videoWidth * s, h = v.videoHeight * s;
      try { x.drawImage(v, (W - w) / 2, (H - h) / 2, w, h); c.toBlob(end, "image/jpeg", 0.72); } catch { end(null); }
    };
    v.src = url;
  });
}
