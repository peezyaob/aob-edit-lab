// What an opening is and how a studied video is judged. No loading here, so it can be tested on its own.
export const TYPES = [["question", "Question"], ["mistake", "Mistake"], ["myth", "Myth"], ["story", "Story"], ["number", "Number"], ["callout", "Call out"], ["show", "Show it"], ["other", "Other"]] as const;
export type HookType = typeof TYPES[number][0];
export const typeName = (t: HookType) => TYPES.find(x => x[0] === t)![1];
/** `post`: the video made from it, so tapping twice opens that one instead of making another. */
export type Hook = { id: string; text: string; type: HookType; from: string; post: string; createdAt: string };
export type Ref = { id: string; url: string; who: string; hook: string; note: string; /** Views on this one, and what that account usually gets, counted over `sample` videos on `seen`. */ views: number | null; usual: number | null; sample: number | null; seen: string; post: string; createdAt: string };

const s = (x: unknown, most = 600) => typeof x === "string" ? x.trim().slice(0, most) : "";
/** A whole number that was really typed in, or nothing. "12.5k" and "1,200" count. */
export function whole(x: unknown): number | null {
  const m = /^(\d+(?:\.\d+)?)\s*([km])?$/i.exec(String(x ?? "").replace(/,/g, "").trim()); if (!m) return null;
  const n = Math.round(Number(m[1]) * (m[2] ? m[2].toLowerCase() === "k" ? 1e3 : 1e6 : 1)); return Number.isSafeInteger(n) ? n : null;
}
export function cleanHook(d: Record<string, unknown> & { id: string }): Hook | null {
  const text = s(d.text, 300); return text ? { id: d.id, text, type: TYPES.some(t => t[0] === d.type) ? d.type as HookType : "other", from: s(d.from, 200), post: s(d.post), createdAt: s(d.createdAt) } : null;
}
export function cleanRef(d: Record<string, unknown> & { id: string }): Ref | null {
  const url = link(d.url); return url ? { id: d.id, url, who: s(d.who, 80), hook: s(d.hook, 300), note: s(d.note), views: whole(d.views), usual: whole(d.usual), sample: whole(d.sample), seen: s(d.seen, 10), post: s(d.post), createdAt: s(d.createdAt) } : null;
}
/** Only web links, so nothing typed here can run. */
export function link(x: unknown): string { try { const u = new URL(s(x, 500)); return u.protocol === "https:" ? u.href : ""; } catch { return ""; } }
/** A guess from the words, which he can change. */
export function guess(text: string): HookType {
  const t = text.toLowerCase();
  if (/\?/.test(t)) return "question"; if (/\b(mistake|stop|wrong|never)\b/.test(t)) return "mistake"; if (/\b(myth|lie|lied|not true|isn't true)\b/.test(t)) return "myth";
  if (/^(i|my|when i)\b/.test(t)) return "story"; if (/\d/.test(t)) return "number"; if (/^(if you|you)\b/.test(t)) return "callout"; if (/\b(watch|look at|here's)\b/.test(t)) return "show";
  return "other";
}
export const ENOUGH = 5;
/** Against that account's own usual, never against other accounts. Says nothing with fewer than five of its videos to compare. */
export function outlier(r: Pick<Ref, "views" | "usual" | "sample">): { times: number; big: boolean } | null {
  if (r.views === null || !r.usual || (r.sample || 0) < ENOUGH) return null; const times = r.views / r.usual; return { times, big: times >= 3 };
}
export type Call = "remake" | "retest" | "retire" | "early";
/** What his own numbers suggest, against his own usual. He decides. */
export const callOf = (b: { ratio: number | null } | null): Call => !b || b.ratio === null ? "early" : b.ratio >= 1.5 ? "remake" : b.ratio >= 0.6 ? "retest" : "retire";
