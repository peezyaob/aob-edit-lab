import { cleanWork, modeOf, type Shot } from "./modes.ts";
import type { Post } from "./posts.ts";

// A film day: every shot still to film, from every planned video, one place at a time.
export type Todo = { post: Post; i: number; shot: Shot };
export type Place = { name: string; shots: Todo[] };
const shotsOf = (p: Post) => cleanWork(p.work[p.mode], modeOf(p.mode)).shots;
const plain = (s: string) => s.toLowerCase().replace(/^(in|on|at|by|the|your|my|a)\s+/g, "").replace(/^(the|your|my|a)\s+/, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** Videos not filmed yet that have a shot list, the ones that post first on top. */
export const toFilm = (posts: Post[]) => posts.filter(p => (p.stage === "idea" || p.stage === "script") && shotsOf(p).length).sort((a, b) => (a.postDate || "9").localeCompare(b.postDate || "9") || a.createdAt.localeCompare(b.createdAt));
/** The place with the most shots comes first. Shots with no place go last. */
export function places(posts: Post[]): Place[] {
  const by = new Map<string, Place>();
  for (const post of toFilm(posts)) shotsOf(post).forEach((shot, i) => { if (shot.state === "skip" || (shot.clip && !shot.done && shot.state !== "again")) return; const k = plain(shot.spot); by.set(k, { name: by.get(k)?.name || shot.spot || "Anywhere", shots: [...(by.get(k)?.shots || []), { post, i, shot }] }); });
  return [...by].sort((a, b) => Number(!a[0]) - Number(!b[0]) || b[1].shots.length - a[1].shots.length).map(x => x[1]);
}
