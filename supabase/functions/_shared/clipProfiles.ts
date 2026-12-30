// Source color is separate from the creative look. Positions are the upload's original part order.
export const SOURCE_PROFILES = ["auto", "dlogm", "rec709", "hlg", "pq"] as const;
export type SourceProfile = typeof SOURCE_PROFILES[number];
export type ClipSource = { name: string; profile: SourceProfile; balance?: boolean };
export const sourceProfile = (x: unknown): SourceProfile => SOURCE_PROFILES.includes(x as SourceProfile) ? x as SourceProfile : "auto";
export const clipCount = (n: unknown): number => { const v = typeof n === "number" || typeof n === "string" ? Number(n) : NaN; return Number.isInteger(v) && v >= 1 && v <= 10 ? v : 1; };
export function clipSources(n: number, raw?: unknown): ClipSource[] {
  // A wrong-length list is never aligned to other footage.
  const count = clipCount(n), list = Array.isArray(raw) && raw.length === count ? raw : [];
  return Array.from({ length: count }, (_, i) => ({
    name: typeof list[i]?.name === "string" ? list[i].name.slice(0, 160) : "",
    profile: sourceProfile(list[i]?.profile),
    ...(list[i]?.balance === false ? { balance: false } : {}),
  }));
}
export function uploadedSources(names: string[], prior?: { id: string; n: number; sources?: ClipSource[] }, id = ""): ClipSource[] {
  const next = clipSources(names.length, names.map(name => ({ name, profile: "auto" })));
  // Resuming exactly the same upload may keep its choices; replacing it never inherits them.
  const old = prior?.id === id && prior.n === next.length ? clipSources(prior.n, prior.sources) : [];
  return next.map((s, i) => old[i]?.name === s.name ? { ...s, profile: old[i].profile, ...(old[i].balance === false ? { balance: false } : {}) } : s);
}
export type SourceColor = { camera: string; look: string; log: boolean; version: 2; cameraProfile: "dlogm" | "normal"; profiles: SourceProfile[]; balance?: boolean[]; inspector?: 1 };
export function jobColor(camera: unknown, look: unknown, lut: string, profiles: SourceProfile[], balance?: boolean[]): SourceColor {
  const cam = camera as { profile?: string; lut?: string } | null, chosen = look as { log?: boolean } | null;
  return { camera: typeof cam?.lut === "string" ? cam.lut : "", look: chosen && lut ? lut : "", log: !!chosen && !!lut && chosen.log === true,
    version: 2, cameraProfile: cam?.profile === "normal" ? "normal" : "dlogm", profiles: profiles.map(sourceProfile), ...(balance && balance.length === profiles.length ? { balance: balance.map(v => v !== false), inspector: 1 as const } : {}) };
}
export const needsConversion = (c: SourceColor) => c.profiles.includes("dlogm") && !c.camera && !(c.log && c.look);
/** Each room job owns its immutable grade, not the video's latest selection. Old non-room jobs keep their existing grade. */
export function gradeForJob(snapshot: unknown, existing: Record<string, unknown> | null): Record<string, unknown> | null {
  const s = snapshot as Record<string, unknown> | null;
  if (!s?.room) return existing;
  return s.clipColor && typeof s.clipColor === "object" ? { by: "room-color", parts: [s.clipColor] } : null;
}
