import { MAX_SOURCE_CLIPS } from "./clipProfiles.ts";
// Private sampled source color evidence. Only worker-generated, bounded JPEGs; no remote URLs.
export type BalanceResult = "off" | "combined" | "unchanged" | "uncertain" | "applied";
export type ColorEvidence = {
  index: number; profile: "rec709" | "dlogm" | "hlg" | "pq"; reason: string;
  conversion: "none" | "camera" | "hdr" | "combined"; look: "none" | "creative" | "combined";
  balance: BalanceResult; ev: number; gains: [number, number, number]; at: number;
  before: string; after: string;
};
export type ColorReport = { version: 1; clips: ColorEvidence[] };
const profiles = ["rec709", "dlogm", "hlg", "pq"];
const reasons = ["manual override", "HDR transfer tag", "phone camera, no HDR tag", "explicit D-Log M metadata", "DJI camera and flat image; estimate", "no reliable D-Log M tag; kept normal"];
const conversions = ["none", "camera", "hdr", "combined"], looks = ["none", "creative", "combined"], states = ["off", "combined", "unchanged", "uncertain", "applied"];
const object = (x: unknown): Record<string, unknown> => x && typeof x === "object" && !Array.isArray(x) ? x as Record<string, unknown> : {};
const number = (x: unknown, min: number, max: number): x is number => typeof x === "number" && Number.isFinite(x) && x >= min && x <= max;
const choice = (x: unknown, options: string[]): x is string => typeof x === "string" && options.includes(x);
const jpeg = (x: unknown): x is string => typeof x === "string" && (x === "" || (x.length <= 24000 && /^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(x)));
export function cleanColorReport(raw: unknown, color: unknown): ColorReport | null {
  const snap = object(color), r = object(raw);
  if (snap.inspector !== 1 || r.version !== 1 || !Array.isArray(snap.profiles) || !Array.isArray(r.clips) ||
      r.clips.length !== snap.profiles.length || r.clips.length < 1 || r.clips.length > MAX_SOURCE_CLIPS) return null;
  const result: ColorEvidence[] = [];
  for (const [i, item] of r.clips.entries()) {
    const c = object(item);
    if (c.index !== i || !choice(c.profile, profiles) || !choice(c.reason, reasons) ||
        !choice(c.conversion, conversions) || !choice(c.look, looks) || !choice(c.balance, states) ||
        !number(c.ev, -.301, .301) || !number(c.at, 0, 86400) || !Array.isArray(c.gains) ||
        c.gains.length !== 3 || !c.gains.every(g => number(g, .929, 1.071)) ||
        !jpeg(c.before) || !jpeg(c.after)) return null;
    if (snap.profiles[i] !== "auto" && c.profile !== snap.profiles[i]) return null;
    result.push({ index:i, profile:c.profile as ColorEvidence["profile"], reason:c.reason,
      conversion:c.conversion as ColorEvidence["conversion"], look:c.look as ColorEvidence["look"],
      balance:c.balance as BalanceResult, ev:c.ev, gains:c.gains as ColorEvidence["gains"], at:c.at,
      before:c.before, after:c.after });
  }
  return { version:1, clips:result };
}
/** Equal source choices regardless of JSON key ordering. No cross-video lookup. */
export const colorKey = (x: unknown): string => {
  const o = object(x);
  return JSON.stringify(Object.keys(o).sort().map(k => [k,o[k]]));
};
export function matchingReport(snapshot: unknown, siblings: unknown[]): ColorReport | null {
  const s=object(snapshot), key=colorKey(s.clipColor);
  const own=cleanColorReport(s.colorReport,s.clipColor);
  if (own) return own;
  for (const row of siblings) {
    const other=object(object(row).plan_snapshot);
    if (other.room !== s.room || colorKey(other.clipColor) !== key) continue;
    const report=cleanColorReport(other.colorReport,s.clipColor);
    if (report) return report;
  }
  return null;
}
