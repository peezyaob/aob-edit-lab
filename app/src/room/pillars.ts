import { day, plus } from "./dates.ts";
import type { Post, Stage } from "./posts.ts";

// The few things he wants to be known for. Each is one `room_brain` record of kind "pillar"; `days` are the weekdays it posts on, 0 for Monday.
// The pace is one video a day, filmed ahead (Peezy, 2026-12-30).
export type Pillar = { id: string; title: string; text: string; days: number[] };
export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
type P = Pick<Post, "id" | "mode" | "stage" | "postDate" | "pillar" | "createdAt">;
const weekday = (d: string) => (day(d).getDay() + 6) % 7;
/** Music videos stand outside the pillars. */
export const wants = (mode: P["mode"]) => mode !== "music";
export const pillarOf = (l: Pillar[], p: P) => wants(p.mode) ? l.find(x => x.id === p.pillar) : undefined;

/** The next seven days, tomorrow first: what posts, and which pillars the day is for. */
export const nextSeven = <T extends P>(posts: T[], l: Pillar[], today: string) => Array.from({ length: 7 }, (_, i) => plus(today, i + 1))
  .map(d => ({ day: d, posts: posts.filter(p => p.postDate === d), pillars: l.filter(x => x.days.includes(weekday(d))) }));

const ORDER: Stage[] = ["approved", "cut", "filmed", "script", "idea"];
/** Which waiting video goes on which open day. Each lands on a day of its own pillar, the one furthest along first. One that has a day never moves. */
export function planWeek(posts: P[], l: Pillar[], today: string): { id: string; day: string }[] {
  const left = posts.filter(p => !p.postDate && p.stage !== "posted" && pillarOf(l, p)).sort((a, b) => ORDER.indexOf(a.stage) - ORDER.indexOf(b.stage) || a.createdAt.localeCompare(b.createdAt));
  return nextSeven(posts, l, today).filter(d => !d.posts.length).flatMap(d => { const i = left.findIndex(p => d.pillars.some(x => x.id === p.pillar)); return i < 0 ? [] : [{ id: left.splice(i, 1)[0].id, day: d.day }]; });
}
/** The first pillar with an open day and nothing waiting for it. */
export function short(posts: P[], l: Pillar[], today: string): string {
  const plan = planWeek(posts, l, today);
  return (nextSeven(posts, l, today).find(d => d.pillars.length && !d.posts.length && !plan.some(x => x.day === d.day))?.pillars[0] || l[0])?.id || "";
}
/** The next day with nothing on it. Within a month, one of the pillar's own days. */
export function openDay(dates: string[], today: string, pillar?: Pillar): string {
  const taken = new Set(dates);
  if (pillar?.days.length) for (let i = 1; i <= 28; i++) { const d = plus(today, i); if (!taken.has(d) && pillar.days.includes(weekday(d))) return d; }
  for (let d = plus(today, 1); ; d = plus(d, 1)) if (!taken.has(d)) return d;
}
/** The day a video would get next. */
export const dayFor = (posts: P[], l: Pillar[], p: P, today: string) => openDay(posts.filter(x => x.id !== p.id && x.postDate).map(x => x.postDate), today, pillarOf(l, p));
/** Approved and not out yet. */
export const banked = (posts: P[]) => posts.filter(p => p.stage === "approved").length;
