// Batch 6 analytics: pure functions over the Lab's recorded results (video.debrief).
// Rules from the brief: null/blank is "unavailable", zero is a real zero; rates are count ÷ views × 100
// with positive views only; aggregates sum counts over eligible views (never average percentages);
// comparisons use the same platform, format and window, the prior 10 eligible posts, median views,
// at least 5 posts and a positive median. Personal videos are always excluded.
import type { Video } from "./labDocs";

export type Metric = "views" | "saves" | "shares" | "follows" | "comments";
export type Snapshot = {
  videoId: string; title: string; platform: string; format: string; window: string; postId: string;
  at: string | null; source: string | null; counts: Record<Metric, number | null>;
  avgWatch: string | null; skipRate: string | null; kept: string | null;
};

/** A count the user can trust: a non-negative whole number, or null when it isn't recorded. */
export function count(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" && !value.trim()) return null;
  const n = typeof value === "number" ? value : Number(String(value).replace(/,/g, ""));
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}
const text = (v: unknown) => (typeof v === "number" && Number.isFinite(v)) ? String(v) : (typeof v === "string" && v.trim() ? v.trim() : null);

export function platformOf(source: unknown): string {
  const s = String(source || "").toLowerCase();
  if (s.includes("instagram") || s.includes("reel")) return "instagram";
  if (s.includes("tiktok")) return "tiktok";
  if (s.includes("youtube") || s.includes("short")) return "youtube";
  return "unknown";
}

/** One snapshot per posted, non-personal video with a debrief. */
export function snapshotOf(v: Video): Snapshot | null {
  const d = v.debrief as Record<string, unknown> | undefined;
  if (!d || typeof d !== "object" || v.source === "personal") return null;
  const counts = { views: count(d.views), saves: count(d.saves), shares: count(d.shares), follows: count(d.follows), comments: count(d.comments) };
  if (Object.values(counts).every(c => c === null)) return null;
  return {
    videoId: v.id, title: v.title || "Untitled video", platform: platformOf(d.source), format: "reel",
    window: typeof d.window === "string" && d.window ? d.window : "48h",
    postId: typeof d.postId === "string" && d.postId ? d.postId : v.id,
    at: typeof d.at === "string" && d.at ? d.at : null, source: typeof d.source === "string" ? d.source : null,
    counts, avgWatch: text(d.avgWatch), skipRate: text(d.skipRate), kept: text(d.kept),
  };
}

/** Same platform + post + window counts once: keep the most recently read snapshot. */
export function dedupe(list: Snapshot[]): Snapshot[] {
  const best = new Map<string, Snapshot>();
  for (const s of list) {
    const k = `${s.platform}|${s.postId}|${s.window}`;
    const prev = best.get(k);
    if (!prev || String(s.at || "") > String(prev.at || "")) best.set(k, s);
  }
  return [...best.values()];
}

/** count ÷ views × 100, or null when either is missing or views aren't positive. */
export function rate(n: number | null, views: number | null): number | null {
  return n === null || views === null || views <= 0 ? null : (n / views) * 100;
}

/** Summed counts over summed eligible views; a post missing the count is left out of both sums. */
export function aggregateRate(list: Snapshot[], m: Exclude<Metric, "views">): { rate: number | null; posts: number; views: number; count: number } {
  let views = 0, total = 0, posts = 0;
  for (const s of list) {
    const v = s.counts.views, c = s.counts[m];
    if (v === null || v <= 0 || c === null) continue;
    views += v; total += c; posts++;
  }
  return { rate: views > 0 ? (total / views) * 100 : null, posts, views, count: total };
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const a = xs.slice().sort((p, q) => p - q), m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

/** Views against the median of the prior 10 eligible posts (same platform, format and window). */
export function baseline(target: Snapshot, all: Snapshot[]): { median: number; sample: number; ratio: number | null } | null {
  if (!target.at) return null;
  const prior = all.filter(s => s !== target && s.platform === target.platform && s.format === target.format && s.window === target.window &&
    s.at !== null && s.at < target.at! && s.counts.views !== null)
    .sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 10);
  if (prior.length < 5) return null;
  const med = median(prior.map(s => s.counts.views!));
  if (med === null || med <= 0) return null;
  return { median: med, sample: prior.length, ratio: target.counts.views === null ? null : target.counts.views / med };
}

export function inWindow(list: Snapshot[], days: number, now = Date.now()): Snapshot[] {
  return list.filter(s => s.at && now - Date.parse(s.at) <= days * 86400000);
}

/** One next experiment, from evidence in these numbers only (never implies a cause). */
export function nextExperiment(list: Snapshot[]): string | null {
  const rated = list.map(s => ({ s, r: rate(s.counts.saves, s.counts.views) })).filter((x): x is { s: Snapshot; r: number } => x.r !== null);
  if (rated.length < 3) return null;
  rated.sort((a, b) => b.r - a.r);
  const top = rated[0], all = aggregateRate(list, "saves");
  if (all.rate === null) return null;
  return `“${top.s.title}” had your best save rate (${top.r.toFixed(1)}% vs ${all.rate.toFixed(1)}% across ${all.posts} posts). ` +
    `Make one more video with the same kind of opening and compare its 48-hour save rate. One post can't prove why it did well.`;
}

export const pct = (r: number | null, digits = 1) => r === null ? "—" : `${r.toFixed(digits)}%`;
