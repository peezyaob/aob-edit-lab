// Where scripts are filmed, in a few real places, and a plan of which ones to film on which day (owner, 2026-12-28).
// Pure, tested in tests/unit/filmPlan.test.ts. The saved `setup` is never changed. A planned day is the optional field `filmDate` ("YYYY-MM-DD").
import { okDate, setupOf, type Script } from "./scriptModel.ts";

const PLACES: [string, RegExp][] = [
  ["Car and driveway", /\b(car|driveway|garage)\b/i], ["Kitchen", /\bkitchen\b/i], ["Couch and living room", /\b(couch|sofa|living room|bed|bedroom)\b/i],
  ["Bathroom mirror", /\b(bathroom|hallway mirror|mirror)\b/i], ["Desk", /\b(desk|work ?spot|office|back room)\b/i], ["Outside", /\b(outside|outdoors|street|block|sidewalk|parking lot)\b/i],
  ["Front door", /\b(front door|door|mailbox|hallway|porch)\b/i], ["Store", /\b(store|shop)\b/i]];
export const isNight = (s: Script) => /\bnight\b/i.test(setupOf(s));

/** Every place a script could be filmed at: "Couch or kitchen" is two. One we don't know keeps its own name. */
export function placesOf(s: Script): string[] {
  const setup = setupOf(s), out: string[] = [];
  for (const part of setup.split(/\s+or\s+|[,/]/i)) {
    let name = "", at = Infinity; for (const [n, re] of PLACES) { const i = part.search(re); if (i >= 0 && i < at) { at = i; name = n; } }
    if (name && !out.includes(name)) out.push(name);
  }
  return out.length ? out : [setup];
}

/** The fewest stops: the place that fits the most scripts takes them all, then the next. By day before at night. */
export function byPlace(list: Script[]): { place: string; scripts: Script[] }[] {
  const out: { place: string; scripts: Script[] }[] = []; let left = list.map(s => ({ s, at: placesOf(s) }));
  while (left.length) {
    const n = new Map<string, number>(); for (const x of left) for (const p of x.at) n.set(p, (n.get(p) || 0) + 1);
    const place = [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0], here = left.filter(x => x.at.includes(place)).map(x => x.s);
    out.push({ place, scripts: [...here.filter(s => !isNight(s)), ...here.filter(isNight)] }); left = left.filter(x => !x.at.includes(place));
  }
  return out;
}

/** Today in Los Angeles. */
export const todayLA = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
export const addDays = (d: string, n: number) => new Date(Date.parse(d + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
export const PER_DAY = 5;
export type FilmDay = { date: string; stops: { place: string; scripts: Script[] }[] };
const toFilm = (s: Script) => s.status === "new";
/** Scripts with a day from today on, by day. */
export function planned(list: Script[], today: string): FilmDay[] {
  const g = new Map<string, Script[]>(); for (const s of list) if (toFilm(s) && okDate(s.filmDate) && s.filmDate >= today) g.set(s.filmDate, [...(g.get(s.filmDate) || []), s]);
  return [...g].sort((a, b) => a[0].localeCompare(b[0])).map(([date, l]) => ({ date, stops: byPlace(l) }));
}
/** Approved scripts still without a day. A day that passed without filming counts as none. */
export const unplanned = (list: Script[], today: string) => list.filter(s => toFilm(s) && s.approved && !(okDate(s.filmDate) && s.filmDate >= today));

/** A week of filming: up to five scripts a day, one place a day, and two small places together. Days spread from tomorrow on, never on a
 *  day that already has a plan. `left` didn't fit this week. */
export function proposeWeek(list: Script[], today: string): { days: FilmDay[]; left: Script[] } {
  const when = (s: Script) => okDate(s.postDate) && s.postDate >= today ? s.postDate : "9999", busy = new Set(planned(list, today).map(d => d.date));
  const loads: FilmDay["stops"][] = [], size = (l: FilmDay["stops"]) => l.reduce((n, x) => n + x.scripts.length, 0);
  for (const { place, scripts } of byPlace(unplanned(list, today).sort((a, b) => when(a).localeCompare(when(b)))))
    for (let i = 0; i < scripts.length; i += PER_DAY) {
      const stop = { place, scripts: scripts.slice(i, i + PER_DAY) }, room = loads.find(l => l.length === 1 && l[0].place !== place && size(l) + stop.scripts.length <= PER_DAY);
      if (room) room.push(stop); else loads.push([stop]);
    }
  const free = Array.from({ length: 7 }, (_, i) => addDays(today, i + 1)).filter(d => !busy.has(d));
  // What posts soonest is filmed first; then the fullest days.
  loads.sort((a, b) => { const first = (l: FilmDay["stops"]) => l.flatMap(x => x.scripts).map(when).sort()[0]; return first(a).localeCompare(first(b)) || size(b) - size(a); });
  const now = loads.slice(0, free.length), step = free.length / Math.max(1, now.length);
  return { days: now.map((stops, i) => ({ date: free[Math.floor(i * step)], stops })), left: loads.slice(free.length).flatMap(l => l.flatMap(x => x.scripts)) };
}
