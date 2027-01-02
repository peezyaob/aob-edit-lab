import type { Video } from "../lib/labDocs";
import { phaseOf } from "../lib/phases.ts";
import { near } from "../room/dates.ts";
import { cleanWork, modeOf } from "../room/modes.ts";
import type { Post } from "../room/posts.ts";
import { allSet, prepped } from "../room/ready.ts";

// Every project as one list, whichever records it is kept in. Worked out from what is saved; nothing here is stored.
export const STEPS = ["Idea", "Script", "Film", "Edit", "Test", "Post"] as const;
export type Item = {
  key: string; title: string; /** What it is waiting on, in a few words. */ state: string; /** What the button says. */ go: string; /** Which of STEPS it is on. */ step: number;
  /** Lower needs him sooner. */ rank: number; /** There is a finished cut to play. */ preview: boolean; date: string; at: string;
} & ({ post: Post; video?: undefined } | { video: Video; post?: undefined });
type Status = { label: string; group: "needs" | "working" | "footage" | "done" };

const STALE = 21 * 86400000;
/** A project nobody has touched in three weeks waits behind the live ones. It is never hidden from Create. */
const old = (at: string, now: number) => { const t = Date.parse(at); return isNaN(t) || now - t > STALE ? 10 : 0; };

export function postItem(p: Post, today: string, now = Date.now()): Item | null {
  if (p.stage === "posted") return null;
  const w = cleanWork(p.work[p.mode], modeOf(p.mode)), due = !!p.postDate && p.postDate <= today, set = p.stage === "approved" && prepped(p) && allSet(w.kit, p.postDate);
  const [state, go, step, rank] = p.stage === "idea" ? w.lines.length ? ["Script started", "Keep going", 1, 3] as const : w.way === "talk" ? ["Ready to film", "Film it", 2, 3] as const : ["Idea", "Write the script", 0, 4] as const
    : p.stage === "script" ? ["Film next", "Film it", 2, 2] as const : p.stage === "filmed" ? ["Ready to cut", "Cut it", 3, 1] as const
    : p.stage === "cut" ? ["Review the cut", "Review cut", 3, 0] as const : set || !prepped(p) ? ["Ready to post", "Post it", 5, 1] as const : ["Approved", "Get it ready", 5, 1] as const;
  return { key: "p" + p.id, title: p.title, state, go, step, rank: (due ? Math.min(rank, 1) : rank + old(p.updatedAt || p.createdAt, now)) - (due ? 0.5 : 0), preview: p.stage === "cut" || p.stage === "approved", date: p.postDate, at: p.updatedAt || p.createdAt, post: p };
}
const PHASE: Record<string, number> = { plan: 1, capture: 2, create: 3, review: 3, publish: 4, grow: 5 };
export function videoItem(v: Video, s: Status, now = Date.now()): Item | null {
  const review = s.label === "Review the video" || (v.turn === "you" && (v.stage === "review" || v.stage === "cut")), away = !!(v as { archivedAt?: string }).archivedAt;
  // An archived one stays out of the way, unless it still waits for him.
  if (v.stage === "posted" || v.stage === "dropped" || (away && !review && s.group !== "needs") || (s.group === "done" && v.source === "personal")) return null;
  const pick = s.label === "Ready to post", stuck = s.label === "Needs attention";
  const rank = s.group === "done" ? 6 : review ? 0 : stuck ? 1 : s.group === "needs" ? 1 : s.group === "footage" ? 4 : 5;
  return { key: "v" + v.id, title: v.title || "Untitled video", state: review ? "Review edit" : s.label, go: review ? "Review cut" : pick ? "Pick one" : stuck ? "Try again" : s.group === "footage" ? "Add the clips" : "Open it", step: PHASE[phaseOf(v)],
    rank: rank + old(String(v.updatedAt || v.createdAt || ""), now), preview: review || pick || s.label.startsWith("Version chosen") || s.label.startsWith("Picked"), date: "", at: String(v.updatedAt || v.createdAt || ""), video: v };
}
export const inOrder = (l: (Item | null)[]): Item[] => l.filter((x): x is Item => !!x).sort((a, b) => a.rank - b.rank || (a.date || "9").localeCompare(b.date || "9") || b.at.localeCompare(a.at));
/** Started and left: no name, nothing written, no footage and no date. Home leaves these out of the row; Create still has them. */
export function blank(i: Item): boolean {
  const p = i.post; if (!p || p.stage !== "idea" || p.postDate || p.title !== "New video") return false;
  const w = cleanWork(p.work[p.mode], modeOf(p.mode)); return !w.clips && !w.song && !w.lines.length && !w.brief && !w.said && !w.way && !Object.keys(w.made).length;
}
/** A cut that finished while he was away counts as ready to watch. Opening the video saves that; this only shows it. */
export const seenCut = (p: Post, done: boolean): Post => done && p.stage === "filmed" ? { ...p, stage: "cut" } : p;
export const when = (i: Item, today: string) => i.date ? `${i.date < today ? "Was due" : "Posts"} ${near(i.date, today)}` : "";
export type Booked = { day: string; title: string };
/** What the team already scheduled, by the day it goes out in Los Angeles. Clips that drip out by themselves are left out. */
export function bookedOn(upcoming: unknown): Booked[] {
  const dayOf = (at: unknown) => { const d = new Date(String(at)); return isNaN(+d) ? "" : new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(d); };
  return ((Array.isArray(upcoming) ? upcoming : []) as { at?: unknown; title?: unknown; role?: unknown }[]).filter(x => x?.role !== "drip").map(x => ({ day: dayOf(x?.at), title: String(x?.title || "A scheduled post") })).filter(x => x.day);
}
/** Seven days from today: how many videos go out on each. Posts already scheduled by the team count too. */
export function week(posts: Post[], upcoming: unknown, days: string[]): { day: string; titles: string[] }[] {
  const up = bookedOn(upcoming); return days.map(day => ({ day, titles: [...posts.filter(p => p.postDate === day).map(p => p.title), ...up.filter(x => x.day === day).map(x => x.title)] }));
}
