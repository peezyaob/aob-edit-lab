// Batch 5 quality check of the actual rendered file, before Peezy reviews a post.
// Reads the video only (no server calls besides loading the file). Anything it can't measure is
// "unchecked", never "pass". Silence or black at the very start or end is flagged as a likely
// fade, not as broken output.

export type Dest = "instagram" | "tiktok" | "youtube";
export const DESTS: { id: Dest; label: string; maxSec: number; caption: number; tags: number }[] = [
  { id: "instagram", label: "Instagram Reel", maxSec: 180, caption: 2200, tags: 30 },
  { id: "tiktok", label: "TikTok", maxSec: 600, caption: 2200, tags: 30 },
  { id: "youtube", label: "YouTube Short", maxSec: 180, caption: 5000, tags: 15 },
];
export type Status = "pass" | "warn" | "fail" | "unchecked";
export type Check = { id: string; label: string; status: Status; detail: string; at?: number; fix?: string };
export type PostDraft = {
  renderId: string; title: string; caption: string; cta: string; hashtags: string; alt: string; firstComment: string;
  coverAt: number; when: string; tz: string;
};

export const tagList = (s: string) => (s.match(/#[\p{L}\p{N}_]+/gu) || []);
export function fullCaption(d: PostDraft) { return [d.caption.trim(), d.cta.trim(), tagList(d.hashtags).join(" ")].filter(Boolean).join("\n\n"); }

/** Checks on the words, which need no file. */
export function textChecks(d: PostDraft, dest: Dest): Check[] {
  const rules = DESTS.find(x => x.id === dest)!;
  const out: Check[] = [];
  const cap = fullCaption(d);
  out.push(!d.caption.trim() ? { id: "caption", label: "Caption", status: "fail", detail: "No caption yet.", fix: "Write the caption." }
    : cap.length > rules.caption ? { id: "caption", label: "Caption", status: "fail", detail: `${cap.length} characters; ${rules.label} allows ${rules.caption}.`, fix: "Shorten the caption or hashtags." }
    : { id: "caption", label: "Caption", status: "pass", detail: `${cap.length} of ${rules.caption} characters.` });
  const tags = tagList(d.hashtags);
  out.push(tags.length > rules.tags ? { id: "tags", label: "Hashtags", status: "fail", detail: `${tags.length} hashtags; the limit is ${rules.tags}.`, fix: "Remove some hashtags." }
    : { id: "tags", label: "Hashtags", status: "pass", detail: `${tags.length} hashtag${tags.length === 1 ? "" : "s"}.` });
  if (dest === "youtube") out.push(!d.title.trim() ? { id: "title", label: "Title", status: "fail", detail: "YouTube needs a title.", fix: "Add a title." }
    : d.title.length > 100 ? { id: "title", label: "Title", status: "fail", detail: `${d.title.length} characters; the limit is 100.`, fix: "Shorten the title." }
    : { id: "title", label: "Title", status: "pass", detail: `${d.title.length} of 100 characters.` });
  out.push(d.alt.trim() ? { id: "alt", label: "Alt text", status: "pass", detail: "Written." } : { id: "alt", label: "Alt text", status: "warn", detail: "No alt text.", fix: "Describe the video in one sentence." });
  return out;
}

const once = (el: EventTarget, ev: string, ms = 15000) => new Promise<void>((ok, no) => {
  const t = setTimeout(() => no(new Error("timeout")), ms);
  el.addEventListener(ev, () => { clearTimeout(t); ok(); }, { once: true });
});

/** Checks on the actual file. The render id is kept so a newer render makes these stale. */
export async function fileChecks(url: string | null | undefined, dest: Dest, cueTexts: string[], signal?: { stop: boolean }): Promise<Check[]> {
  const rules = DESTS.find(x => x.id === dest)!;
  if (!url) return [{ id: "media", label: "Video file", status: "fail", detail: "This version has no finished file.", fix: "Wait for the render, or redo the version." }];
  const out: Check[] = [];
  const v = document.createElement("video");
  v.crossOrigin = "anonymous"; v.muted = true; v.preload = "auto"; v.playsInline = true; v.src = url;
  try {
    await Promise.race([once(v, "loadedmetadata"), new Promise((_, no) => v.addEventListener("error", () => no(new Error("error")), { once: true }))]);
  } catch {
    return [{ id: "media", label: "Video file", status: "fail", detail: "The file didn't open on this device: it's missing or uses a format this browser can't play.", fix: "Redo the version, or try on another browser." }];
  }
  out.push({ id: "media", label: "Video file", status: "pass", detail: "Plays on this device." });
  const w = v.videoWidth, h = v.videoHeight, dur = v.duration;
  const vertical = w > 0 && Math.abs(w / h - 9 / 16) < 0.02;
  out.push(!w ? { id: "size", label: "Size", status: "unchecked", detail: "The size couldn't be read." }
    : !vertical ? { id: "size", label: "Size", status: "fail", detail: `${w}×${h} isn't 9:16 vertical.`, fix: "Render a vertical version." }
    : h < 1280 ? { id: "size", label: "Size", status: "warn", detail: `${w}×${h} is vertical but below 720×1280.`, fix: "Re-render at 1080×1920 if you can." }
    : { id: "size", label: "Size", status: "pass", detail: `${w}×${h}.` });
  out.push(!isFinite(dur) ? { id: "length", label: "Length", status: "unchecked", detail: "The length couldn't be read." }
    : dur > rules.maxSec ? { id: "length", label: "Length", status: "fail", detail: `${dur.toFixed(1)} s; ${rules.label} allows ${rules.maxSec} s.`, fix: "Trim it in Edit timeline." }
    : dur < 3 ? { id: "length", label: "Length", status: "warn", detail: `${dur.toFixed(1)} s is very short.` }
    : { id: "length", label: "Length", status: "pass", detail: `${dur.toFixed(1)} s.` });

  // Sound: decode the real audio.
  try {
    const buf = await (await fetch(url)).arrayBuffer();
    const audio = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(buf);
    const ch = audio.getChannelData(0), sr = audio.sampleRate, step = Math.max(1, Math.floor(sr / 20));
    let peak = 0, peakAt = 0, quietRun = 0, longest = 0, longestAt = 0;
    for (let i = 0; i < ch.length; i += step) {
      let m = 0; for (let j = i; j < Math.min(i + step, ch.length); j++) m = Math.max(m, Math.abs(ch[j]));
      if (m > peak) { peak = m; peakAt = i / sr; }
      if (m < 0.01) { quietRun++; if (quietRun > longest) { longest = quietRun; longestAt = i / sr - (quietRun - 1) / 20; } } else quietRun = 0;
    }
    const silentSec = longest / 20, edge = longestAt < 0.3 || longestAt + silentSec > audio.duration - 0.3;
    out.push(peak < 0.01 ? { id: "sound", label: "Sound", status: "fail", detail: "No sound in the file.", fix: "Check the version's sound, then redo it." }
      : peak >= 0.999 ? { id: "sound", label: "Sound", status: "warn", detail: "Sound hits full scale and may distort.", at: peakAt, fix: "Lower that part's volume in Edit timeline." }
      : { id: "sound", label: "Sound", status: "pass", detail: `Peaks at ${(20 * Math.log10(peak)).toFixed(1)} dB.` });
    if (silentSec >= 2) out.push(edge
      ? { id: "silence", label: "Silence", status: "warn", detail: `${silentSec.toFixed(1)} s of silence at the ${longestAt < 0.3 ? "start" : "end"}. Likely a fade; check it's on purpose.`, at: longestAt }
      : { id: "silence", label: "Silence", status: "fail", detail: `${silentSec.toFixed(1)} s of silence in the middle.`, at: longestAt, fix: "Use Remove dead space in Edit timeline." });
  } catch {
    out.push({ id: "sound", label: "Sound", status: "unchecked", detail: "The sound couldn't be read on this device." });
  }

  // Picture: look at 8 frames for black or frozen-blank frames.
  try {
    const c = document.createElement("canvas"); c.width = 36; c.height = 64;
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    const bad: { t: number; edge: boolean }[] = [];
    for (let k = 0; k < 8 && isFinite(dur); k++) {
      if (signal?.stop) break;
      const t = Math.min(dur - 0.05, (k + 0.5) * dur / 8);
      v.currentTime = t; await once(v, "seeked", 8000);
      ctx.drawImage(v, 0, 0, c.width, c.height);
      const px = ctx.getImageData(0, 0, c.width, c.height).data; // throws if the file blocks reading
      let sum = 0, sq = 0, n = 0;
      for (let i = 0; i < px.length; i += 4) { const y = 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]; sum += y; sq += y * y; n++; }
      const mean = sum / n, sd = Math.sqrt(Math.max(0, sq / n - mean * mean));
      if (mean < 8 && sd < 4) bad.push({ t, edge: k === 0 || k === 7 });
    }
    const mid = bad.filter(b => !b.edge);
    out.push(mid.length ? { id: "frames", label: "Picture", status: "fail", detail: `Black frame at ${mid[0].t.toFixed(1)} s.`, at: mid[0].t, fix: "Trim or redo that part." }
      : bad.length ? { id: "frames", label: "Picture", status: "warn", detail: `Black at the ${bad[0].t < dur / 2 ? "start" : "end"}. Likely a fade; check it's on purpose.`, at: bad[0].t }
      : { id: "frames", label: "Picture", status: "pass", detail: "No black frames in 8 samples." });
  } catch {
    out.push({ id: "frames", label: "Picture", status: "unchecked", detail: "Frames couldn't be read on this device." });
  } finally { v.removeAttribute("src"); v.load(); }

  const long = cueTexts.filter(t => t.length > 64);
  out.push(!cueTexts.length ? { id: "captions-fit", label: "Caption fit", status: "unchecked", detail: "This version has no caption timings to check." }
    : long.length ? { id: "captions-fit", label: "Caption fit", status: "warn", detail: `${long.length} caption phrase${long.length > 1 ? "s are" : " is"} over 64 characters and may run past two lines.`, fix: "Watch those moments in the preview." }
    : { id: "captions-fit", label: "Caption fit", status: "pass", detail: "Every phrase fits two lines." });
  out.push({ id: "sync", label: "Lip sync", status: "unchecked", detail: "Sync can't be measured here. Watch the preview once." });
  return out;
}

export type Readiness = "Posted" | "Ready for review" | "Needs fixes" | "Draft";
/** Posted only from the server's own record; blocking failures never read as ready. */
export function readiness(checks: Check[] | null, posted: boolean, stale: boolean): Readiness {
  if (posted) return "Posted";
  if (!checks || stale) return "Draft";
  if (checks.some(c => c.status === "fail")) return "Needs fixes";
  return checks.some(c => c.id === "media" && c.status === "pass") ? "Ready for review" : "Draft";
}
