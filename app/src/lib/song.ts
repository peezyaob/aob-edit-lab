// Music video edits: one song sets the clock and the footage is cut to it. Pure: every function returns
// a new draft or a message. The song starts at 0 and only `trimSong` ever changes what is heard of it.
import {
  TB, clipLen, clipStart, fileLen, fileOf, footLen, frameTicks, masterOf, newId, srcAt, steady, ticks, totalLen, validate, withClips,
  type Clip, type ClipFx, type EditDoc, type Layer, type Ticks,
} from "./editModel.ts";
import type { Result } from "./layers.ts";

type Told = Result & { missed?: number; pieces?: number; loose?: number };
const done = (d: EditDoc, patch: Partial<EditDoc>): Result => { const doc = { ...d, ...patch, updatedAt: new Date().toISOString() }, e = validate(doc); return e.length ? { error: e[0] } : { doc }; };
const NONE = "Set a song as the master track first.";
const songLen = (l: Layer) => l.mediaLen || l.end - l.start + (l.mediaIn || 0);

// --- the song --------------------------------------------------------------------------------
/** Make a music layer the clock. It moves to the start and plays to its own end; its marked beats go with it. */
const LOCKED = "The song is locked. Unlock it to change it.";
export function setMaster(d: EditDoc, id: string): Result {
  const l = d.layers?.find(x => x.id === id && x.kind === "music"); if (!l) return { error: "That song is no longer on the timeline." };
  if (l.locked || masterOf(d)?.locked) return { error: LOCKED };
  const end = songLen(l) - (l.mediaIn || 0);
  return done(d, { layers: d.layers!.map(x => x.id === id ? { ...l, start: 0, end, master: true, duck: 0, hidden: false } : x.master ? { ...x, master: undefined } : x), markers: shift(d, -l.start, end) });
}
export function clearMaster(d: EditDoc): Result {
  if (masterOf(d)?.locked) return { error: LOCKED };
  return done(d, { layers: (d.layers || []).map(l => l.master ? { ...l, master: undefined } : l) });
}
const shift = (d: EditDoc, by: Ticks, end: Ticks) => d.markers?.map(m => m.beat ? { ...m, t: m.t + by } : m).filter(m => !m.beat || (m.t >= 0 && m.t < end));
/** Use only part of the song. The one thing that changes it, and only when asked. Lined-up takes follow it. */
export function trimSong(d: EditDoc, from: Ticks, to: Ticks): Told {
  const l = masterOf(d); if (!l) return { error: NONE }; if (l.locked) return { error: LOCKED };
  const a = Math.max(0, Math.round(from)), b = Math.min(songLen(l), Math.round(to)); if (b - a < TB) return { error: "Keep at least 1 second of the song." };
  const by = a - (l.mediaIn || 0);
  const r = done(d, { layers: d.layers!.map(x => x === l ? { ...l, mediaIn: a, end: b - a } : x), markers: shift(d, -by, b - a),
    ...(d.sync ? { sync: Object.fromEntries(Object.entries(d.sync).map(([k, v]) => [k, v + by])) } : {}) });
  return "error" in r || !by || !d.sync ? r : reline(r.doc);
}
/** How far the footage runs short of the song (above 0) or past it (below 0). */
export const songGap = (d: EditDoc): Ticks => masterOf(d) ? totalLen(d) - footLen(d) : 0;
/** Cut off the footage that runs on after the song has ended. */
export function fitToSong(d: EditDoc): Result {
  const total = totalLen(d), min = frameTicks(d.base.fps), clips: Clip[] = []; let s = 0;
  if (d.clips.some(c => c.locked && clipStart(d, c.id)! + clipLen(c) > total)) return { error: "A clip that runs past the song is locked. Unlock it first: this cuts it." };
  for (const c of d.clips) { const len = clipLen(c); if (total - s >= min) clips.push(s + len <= total ? c : { ...c, out: Math.max(c.in + min, srcAt(c, total - s)) }); s += len; }
  return done(d, { clips });
}

// --- footage from several files ----------------------------------------------------------------
export type Source = { key: string; name: string; len: Ticks; clip: Clip };
/** Every file the edit's footage comes from, in the order they first show. */
export function sources(d: EditDoc): Source[] {
  const out = new Map<string, Source>();
  for (const c of d.clips) if (!out.has(fileOf(c))) out.set(fileOf(c), { key: fileOf(c), name: c.media ? c.name || "Added clip" : d.base.label, len: fileLen(d, c), clip: c });
  return [...out.values()];
}
export const allMuted = (d: EditDoc) => d.clips.every(c => c.fx?.mute);
/** Put files from the phone after the last clip, each with its own picture and sound. */
export function addClips(d: EditDoc, files: { id: string; name: string; seconds: number }[]): Result {
  const quiet = allMuted(d), add = files.map((f): Clip => ({ id: newId(), in: 0, out: ticks(f.seconds), media: f.id, mediaLen: ticks(f.seconds), name: f.name, ...(quiet ? { fx: { mute: true } } : {}) }));
  const r = withClips(d, [...d.clips, ...add]), e = validate(r); return e.length ? { error: e[0] } : { doc: r };
}

// --- lining takes up with the song ---------------------------------------------------------------
/** How far a clip is from its lined-up place: above 0 means the picture is ahead. Null when its file isn't lined up. */
export function offBy(d: EditDoc, c: Clip): Ticks | null { const s = d.sync?.[fileOf(c)]; return s === undefined || !steady(c) ? null : c.in - clipStart(d, c.id)! - s; }
/** Slip every piece of the lined-up files so its picture matches the song where it sits. Cuts stay where they are,
 *  unless a file runs out. `missed` counts pieces with no footage there, or locked, or at another speed. */
export function reline(d: EditDoc, only?: string): Told {
  const min = frameTicks(d.base.fps); let s = 0, missed = 0;
  const clips = d.clips.map(c => {
    const key = fileOf(c), sync = d.sync?.[key], len = clipLen(c), at = s; s += len;
    if (sync === undefined || (only !== undefined && key !== only)) return c;
    const a = at + sync, b = Math.min(a + len, fileLen(d, c));
    if (c.in === a && c.out === b) return c;
    if (c.locked || !steady(c) || a < 0 || b - a < min) { missed++; return c; }
    s = at + (b - a); return { ...c, in: a, out: b, ...(c.fx?.keys ? { fx: { ...c.fx, keys: c.fx.keys.map(k => ({ ...k, t: k.t + a - c.in })) } } : {}) };
  });
  return { ...done(d, { clips }), missed };
}
/** Say where a file sits against the song (its time when the edit starts), or null to treat it as B-roll. */
export function setSync(d: EditDoc, key: string, at: Ticks | null): Told {
  const { [key]: _old, ...rest } = d.sync || {}, r = done(d, { sync: at === null ? rest : { ...rest, [key]: Math.round(at) } });
  return "error" in r || at === null ? r : reline(r.doc, key);
}
/** Move one file's picture against the song. Above 0 shows it later. The first nudge starts from where it sits now. */
export function nudge(d: EditDoc, id: string, later: Ticks): Told {
  if (!masterOf(d)) return { error: NONE };
  const c = d.clips.find(x => x.id === id); if (!c) return { error: "That clip is no longer on the timeline." };
  if (c.locked) return { error: "That clip is locked. Unlock it to move it." };
  if (!steady(c)) return { error: "Set that clip back to normal speed first. At another speed it can't stay in time." };
  const key = fileOf(c), r = setSync(d, key, (d.sync?.[key] ?? c.in - clipStart(d, id)!) - later);
  // A lined-up file whose piece sits where it has no footage still takes the nudge: cutting on the beat uses it.
  if ("error" in r || r.doc.clips.find(x => x.id === id)!.in !== c.in || offBy(d, c)) return r;
  return { error: later > 0 ? "There's no footage before this point to show. Trim the start of the clip a little, then nudge it." : "There's no footage left in this clip to show here." };
}

// --- cut on the beat ------------------------------------------------------------------------------
export const SPACING = [1, 2, 4, 8] as const;
/** Where the cuts land: every nth beat mark, starting at `first`, from the start of the song to its end. */
export function beatCuts(d: EditDoc, every: number, first = 0): Ticks[] {
  const end = totalLen(d), gap = TB / 5, beats = (d.markers || []).filter(m => m.beat).map(m => m.t).sort((a, b) => a - b), out = [0];
  for (let i = first; i < beats.length; i += every) if (beats[i] - out[out.length - 1] >= gap && end - beats[i] >= gap) out.push(beats[i]);
  return [...out, end];
}
/** Replace the footage with pieces of the chosen files, one per stretch between cuts, taking turns. A lined-up
 *  take shows the moment that matches the song and is skipped where it has no footage. Other files play on from
 *  where they start in the edit now. `loose` counts stretches no lined-up take could cover. Layers stay put. */
export function cutOnBeats(d: EditDoc, keys: string[], every: number, first = 0): Told {
  if (!masterOf(d)) return { error: NONE };
  if (d.clips.some(c => c.locked)) return { error: "A clip is locked. Unlock it first: this replaces the footage on the timeline." };
  const use = sources(d).filter(s => keys.includes(s.key)); if (!use.length) return { error: "Pick at least one clip to cut with." };
  const cuts = beatCuts(d, every, first); if (cuts.length < 3) return { error: "There aren't enough beat marks to cut on. Find the beats first." };
  const quiet = allMuted(d), from = new Map(use.map(s => [s.key, Math.min(...d.clips.filter(c => fileOf(c) === s.key).map(c => c.in))])), at = new Map(from), min = frameTicks(d.base.fps);
  const made = (s: Source, a: Ticks, b: Ticks): Clip => {
    const { keys: _k, ease: _e, fadeIn: _i, fadeOut: _o, mute: _m, ...fx } = (s.clip.fx || {}) as ClipFx; if (quiet) (fx as ClipFx).mute = true;
    return { id: newId(), in: a, out: b, ...(s.key ? { media: s.key, mediaLen: s.clip.mediaLen, name: s.clip.name } : {}), ...(Object.keys(fx).length ? { fx } : {}) };
  };
  const clips: Clip[] = []; let turn = 0, loose = 0;
  for (let i = 1; i < cuts.length; i++) {
    const a = cuts[i - 1], b = cuts[i], len = b - a;
    const fits = (s: Source) => { const y = d.sync?.[s.key]; return y === undefined ? s.len >= len : a + y >= 0 && b + y <= s.len; };
    const k = use.findIndex((_, n) => fits(use[(turn + n) % use.length])), s = k >= 0 ? use[(turn + k) % use.length] : use.find(x => d.sync?.[x.key] === undefined) || use[turn % use.length], y = d.sync?.[s.key];
    turn = use.indexOf(s) + 1;
    if (k >= 0 && y !== undefined) { clips.push(made(s, a + y, b + y)); continue; }
    if (k < 0 && y !== undefined) loose++;
    if (clips.length && fileOf(clips[clips.length - 1]) === s.key) at.set(s.key, at.get(s.key)! + len); // skip ahead, or the cut wouldn't show
    for (let left = len; left > 0;) { // a file shorter than the stretch starts over
      let p = at.get(s.key)!; if (s.len - p < Math.min(left, s.len)) p = s.len - from.get(s.key)! >= left ? from.get(s.key)! : 0;
      let n = Math.min(left, s.len - p); if (left > n && left - n < min) n -= min;
      clips.push(made(s, p, p + n)); at.set(s.key, p + n); left -= n;
    }
  }
  return { ...done(d, { clips }), pieces: clips.length, loose };
}
