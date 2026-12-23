// Growth center rules: pure functions over what the Lab has recorded. Nothing is projected and no outside
// benchmark is used. Every statement carries the number of videos behind it.
import type { Video } from "./labDocs";
import { count as whole, median, snapshotOf, type Metric, type Snapshot } from "./analytics.ts";
import { hookList, PILLARS, type Script } from "./scriptModel.ts";

type Any = Record<string, any>;
const s = (x: unknown) => x == null ? "" : String(x).trim();

// ---- Followers. The Lab has no follower field, so a reading is a normal team note with exactly these words. ----
export const GOAL = 20000;
export type Reading = { day: string; count: number };
export const followerNote = (count: number) => `Followers: ${count.toLocaleString("en-US")} on Instagram.`;
/** Whole numbers only: "12.4K" is rounded, so it isn't taken as a reading. */
export function followerCount(typed: string): number | null {
  const t = typed.trim();
  if (!/^(\d+|\d{1,3}(,\d{3})+)$/.test(t)) return null;
  const n = Number(t.replace(/,/g, "")); return n <= 1e9 ? n : null;
}
export const dayOf = (at: unknown) => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(s(at))) return s(at); // a plain date is already a day; read as a time it would land on the day before
  const d = new Date(s(at)); if (isNaN(+d)) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
};
export const showDay = (d: string) => d ? new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "";
/** Oldest first, one per day: the last one sent that day wins, so a typo is fixed by sending it again. */
export function readings(notes: Any[]): Reading[] {
  const days = new Map<string, { at: number; count: number }>();
  for (const n of notes) {
    const m = /^followers: ([\d,]+) on instagram\.?$/i.exec(s(n.text)), count = m ? followerCount(m[1]) : null, day = dayOf(n.at), at = Date.parse(s(n.at));
    if (count === null || !day) continue;
    const old = days.get(day); if (!old || at >= old.at) days.set(day, { at, count });
  }
  return [...days].map(([day, x]) => ({ day, count: x.count })).sort((a, b) => a.day.localeCompare(b.day));
}
export const toGoal = (count: number) => ({ share: Math.min(100, count / GOAL * 100), left: Math.max(0, GOAL - count) });

// ---- What the better videos have in common ----
export const MIN_KIND = 3, MIN_REST = 3;
export type DimKey = "pillar" | "hook" | "length" | "version";
export const DIMS: [DimKey, string, string][] = [["pillar", "Pillar", "a pillar (it comes from the linked script)"], ["hook", "Hook", "a hook type"], ["length", "Length", "a length"], ["version", "Version", "a picked version"]];
export type Row = { snap: Snapshot; dims: Record<DimKey, string> };

export function lengthBand(sec: unknown): string {
  const n = Number(sec); if (!(n > 0) || !isFinite(n)) return "";
  return n < 30 ? "Under 30 seconds" : n < 60 ? "30 to 59 seconds" : "60 seconds or more";
}
export function dimsOf(v: Any, script?: Script | null): Record<DimKey, string> {
  const hs = script ? hookList(script) : [], picked = script && script.hookPick != null && script.hookPick !== "" && script.hookPick !== "all" ? hs[Number(script.hookPick)] : undefined;
  const ver = (Array.isArray(v.variants) ? v.variants : []).find((x: Any) => x && v.pickedVariant && s(x.name || x.label) === s(v.pickedVariant));
  return {
    pillar: PILLARS[s(v.pillar)] || PILLARS[s(script?.pillar)] || "",
    // With every hook filmed there is no telling which one posted, so the script's type isn't used.
    hook: s(v.hookType) || (script?.hookPick === "all" ? "" : s(picked?.type) || s(script?.hookType)),
    length: lengthBand(v.lengthSec), version: ver ? s(ver.label || ver.name) : "",
  };
}
/** Saves plus shares over views, summed. Null unless every number needed is recorded. */
const kept = (x: Snapshot) => x.counts.views && x.counts.saves !== null && x.counts.shares !== null ? { views: x.counts.views, n: x.counts.saves + x.counts.shares } : null;
const sumRate = (list: Snapshot[]) => { let v = 0, n = 0; for (const x of list) { const k = kept(x)!; v += k.views; n += k.n; } return v ? n / v * 100 : 0; };

/** Videos that can be compared fairly: dated, with views, saves and shares, all from the most common platform and window. */
export function comparable(rows: Row[]): { rows: Row[]; platform: string; window: string; left: number } {
  const groups = new Map<string, Row[]>();
  for (const r of rows) if (dayOf(r.snap.at) && kept(r.snap)) { const k = r.snap.platform + "|" + r.snap.window; groups.set(k, [...(groups.get(k) || []), r]); }
  const best = [...groups.values()].sort((a, b) => b.length - a.length)[0] || [];
  return { rows: best, platform: best[0]?.snap.platform || "unknown", window: best[0]?.snap.window || "", left: rows.length - best.length };
}
export type Kind = { value: string; videos: number; rate: number; above: number };
export type Finding = { dim: DimKey; value: string; videos: number; rate: number; rest: number; restVideos: number; above: number };
export type DimResult = { key: DimKey; label: string; known: number; kinds: Kind[]; finding: Finding | null; note: string };

export function patterns(rows: Row[]): DimResult[] {
  return DIMS.map(([key, label, what]) => {
    const known = rows.filter(r => r.dims[key]), by = new Map<string, Row[]>();
    // The middle of the videos being compared. With the others mixed in, a kind could pass while most of the rest beat it.
    const mid = median(known.map(r => sumRate([r.snap]))) ?? 0;
    for (const r of known) by.set(r.dims[key], [...(by.get(r.dims[key]) || []), r]);
    const kinds = [...by].map(([value, l]) => ({ value, videos: l.length, rate: sumRate(l.map(r => r.snap)), above: l.filter(r => sumRate([r.snap]) > mid).length })).sort((a, b) => b.rate - a.rate);
    const tested = kinds.filter(k => k.videos >= MIN_KIND && known.length - k.videos >= MIN_REST);
    let finding: Finding | null = null;
    // A kind counts only when its own total is higher and most of its videos are, so one big post can't carry it.
    for (const k of tested) {
      const rest = sumRate(known.filter(r => r.dims[key] !== k.value).map(r => r.snap));
      if (k.rate > rest && k.above * 2 > k.videos) { finding = { dim: key, value: k.value, videos: k.videos, rate: k.rate, rest, restVideos: known.length - k.videos, above: k.above }; break; }
    }
    const note = finding ? "" : !tested.length
      ? `Not enough videos yet. ${known.length} of ${rows.length} ${rows.length === 1 ? "has" : "have"} ${what} recorded. It takes ${MIN_KIND} of one kind and ${MIN_REST} of another to compare.`
      : `No clear difference across ${known.length} videos.`;
    return { key, label, known: known.length, kinds, finding, note };
  });
}
const p1 = (n: number) => n.toFixed(1) + "%", vids = (n: number) => `${n} video${n === 1 ? "" : "s"}`;
export const sayFinding = (f: Finding) => `${f.value}: ${p1(f.rate)} of views saved or shared, against ${p1(f.rest)} for the rest. ${vids(f.videos)} against ${f.restVideos}, and ${f.above} of the ${f.videos} beat the middle one of those ${f.videos + f.restVideos}.`;

// ---- One number per video ----
export const PER: [Exclude<Metric, "views">, string][] = [["saves", "Saves"], ["shares", "Shares"], ["comments", "Comments"], ["follows", "Follows"]];
export function perVideo(list: Snapshot[], m: Metric) {
  const has = list.filter(x => x.counts[m] !== null).sort((a, b) => b.counts[m]! - a.counts[m]!);
  return { rows: has, missing: list.length - has.length, max: Math.max(1, ...has.map(x => x.counts[m]!)) };
}

// ---- Leads: recorded per keyword and in the weekly report, never per video ----
export function leadsOf(keywords: Any | null, reports: Any[]) {
  const list = (Array.isArray(keywords?.list) ? keywords!.list as Any[] : []).filter(k => k && s(k.keyword) && whole(k.leads) !== null)
    .map(k => ({ keyword: s(k.keyword), leads: whole(k.leads)! })).sort((a, b) => b.leads - a.leads);
  const r = reports.slice().sort((a, b) => s(b.id).localeCompare(s(a.id)))[0];
  return { list, at: dayOf(keywords?.updatedAt), report: r ? { title: s(r.title) || "Week of " + s(r.id), lines: (Array.isArray(r.leads) ? r.leads : []).map(s).filter(Boolean) as string[] } : null };
}

// ---- What to do next, only from the numbers above ----
export type Step = { key: string; do: string; why: string; videoId?: string };
export function nextSteps({ follow, found, rows, videos, now = Date.now() }: { follow: Reading[] | null; found: DimResult[]; rows: Row[]; videos: Video[]; now?: number }): Step[] {
  const out: Step[] = [], last = follow?.[follow.length - 1];
  if (follow && !last) out.push({ key: "follow", do: "Record your follower count", why: "The Lab has none yet, so it can't show progress to 20,000." });
  else if (last) { const d = Math.floor((Date.parse(dayOf(new Date(now).toISOString())) - Date.parse(last.day)) / 864e5); if (d >= 7) out.push({ key: "follow", do: "Record a new follower count", why: `The last one is ${d} days old.` }); }
  const f = found.flatMap(d => d.finding ? [d.finding] : []).sort((a, b) => b.rate - b.rest - (a.rate - a.rest))[0];
  if (f) out.push({ key: "again", do: `Make another one like this: ${f.value}`, why: sayFinding(f) + " This shows what went together, not why." });
  const top = rows.filter(r => kept(r.snap)).sort((a, b) => sumRate([b.snap]) - sumRate([a.snap]))[0];
  if (top && rows.length >= MIN_KIND && sumRate([top.snap]) > 0) out.push({ key: "reuse", do: `Reuse “${top.snap.title}”`, why: `Your most saved and shared for its views: ${p1(sumRate([top.snap]))} of ${top.snap.counts.views!.toLocaleString("en-US")} views, highest of ${rows.length}. Read ${showDay(dayOf(top.snap.at))}.`, videoId: top.snap.videoId });
  const none = videos.filter(v => v.stage === "posted" && v.source !== "personal" && !snapshotOf(v));
  if (none.length) out.push({ key: "missing", do: `${none.length} posted video${none.length === 1 ? " has" : "s have"} no numbers`, why: `${none.slice(0, 3).map(v => `“${v.title || "Untitled video"}”`).join(", ")}${none.length > 3 ? ` and ${none.length - 3} more` : ""}. The team reads them about 48 hours after posting. If it has been longer, tell Joan.`, videoId: none[0].id });
  return out;
}
