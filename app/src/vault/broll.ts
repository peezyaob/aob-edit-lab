import { allowed, nameOf, SCENES, SHOTS, type Roll } from "../../../supabase/functions/_shared/broll.ts";
import type { Shot } from "../room/modes.ts";
import { find, matches, type Clip } from "./beats.ts";

// The B-roll library's rules on the page: what a search finds, and which saved clips go into a new video.
// Pure, no AI and no network. Tested in tests/unit/broll.test.ts.
export const wordsOf = (r: Roll) => [r.desc, nameOf(SHOTS, r.shot), nameOf(SCENES, r.scene), ...r.tags, ...r.fits].join(" ");
export const asClip = (r: Roll): Clip => ({ id: r.id, name: r.desc, words: [nameOf(SCENES, r.scene), ...r.tags, ...r.fits].join(" "), seconds: r.lengthSec, ready: !!r.clip });
export type View = "all" | "ask" | "off";
/** `ask`: held for his own yes. `off`: he said not to use it. */
export const viewOf = (r: Roll): View => r.use === "no" ? "off" : allowed(r) ? "all" : "ask";
export function sift(l: Roll[], view: View, q: string, shot: string, scene: string): Roll[] {
  const t = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return l.filter(r => viewOf(r) === view && (!shot || r.shot === shot) && (!scene || r.scene === scene) && t.every(w => wordsOf(r).toLowerCase().includes(w))).sort((a, b) => (b.filmedAt || b.addedAt).localeCompare(a.filmedAt || a.addedAt));
}
/** How many clips each shot or scene has, most first, leaving out the empty ones. */
export const counts = (l: Roll[], by: "shot" | "scene"): [string, string, number][] => (by === "shot" ? SHOTS : SCENES).map(([id, name]): [string, string, number] => [id, name, l.filter(r => r[by] === id).length]).filter(x => x[2]).sort((a, b) => b[2] - a[2]);

export type Picked = { roll: Roll; /** The planned shot it covers. */ shot: string; /** He chose it himself on that beat. */ his: boolean; why: string };
/** The most the Lab adds by itself, so his own new footage stays the video. */
export const MOST_SAVED = 6;
/** The saved clips that go with a video: what he chose on a beat, then a strong match for each picture he didn't film. Each clip once, and never one he took out. */
export function pick(shots: Shot[], all: Roll[], off: string[] = []): Picked[] {
  const free = all.filter(r => r.clip && allowed(r) && !off.includes(r.id)), out: Picked[] = [], used = new Set<string>();
  const put = (roll: Roll | undefined, s: Shot, his: boolean, why: string) => { if (roll && !used.has(roll.id)) { used.add(roll.id); out.push({ roll, shot: s.text, his, why }); } };
  const open = shots.filter(s => s.on === "broll" && s.state !== "skip");
  for (const s of open) if (s.clip) put(free.find(r => r.id === s.clip!.id), s, true, "In your shot list");
  for (const s of open) if (!s.clip && !s.done && out.length < MOST_SAVED) { const m = matches(s, free.filter(r => !used.has(r.id)).map(asClip)).find(m => m.sure === "Strong match"); if (m) put(free.find(r => r.id === m.clip.id), s, false, m.on.join(", ")); }
  return out;
}
/** Shots with no clip yet that a saved one fits: what he can add to a script he wrote before he had the clip. */
export function fitsNow(shots: Shot[], all: Roll[], off: string[] = []): { i: number; was: Shot; roll: Roll }[] {
  const taken = new Set(shots.map(s => s.clip?.id)); return pick(shots.map(s => ({ ...s, clip: undefined, ...(s.clip ? { state: "skip" as const } : {}) })), all.filter(r => !taken.has(r.id)), off).map(p => { const i = shots.findIndex(s => s.text === p.shot && !s.clip && s.on === "broll" && !s.done); return { i, was: shots[i], roll: p.roll }; }).filter(x => x.i >= 0);
}
/** Puts them in the newest list, each shot found again by its words. */
export const putIn = (shots: Shot[], l: { i: number; was: Shot; roll: Roll }[]): Shot[] => { const out = [...shots]; for (const x of l) { const at = find(out, x.i, x.was); if (at >= 0 && !out[at].clip) out[at] = { ...out[at], clip: { id: x.roll.id, name: x.roll.desc } }; } return out; };
/** Leaves out what doesn't fit beside his own clips. `secs` is 0 when nobody knows how long his own are, and then a minute is kept free. */
export function fitting(l: Picked[], room: { clips: number; seconds: number }): Picked[] {
  let { clips, seconds } = room; return l.filter(p => clips > 0 && p.roll.lengthSec <= seconds && (clips--, seconds -= p.roll.lengthSec, true));
}
