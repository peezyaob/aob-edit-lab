// Finished AI clips that belong to one video, from the two places they are kept: `higgsfield` requests, and the paid effects the
// AI Director's server lists. Reads only: nothing here starts, prices, approves or repeats a clip.
type Any = Record<string, unknown>;
export type ProjectClip = { key: string; name: string; url: string; start: number | null; seconds: number | null };
const num = (x: unknown) => typeof x === "number" && Number.isFinite(x) ? x : null, https = (x: unknown) => typeof x === "string" && /^https:\/\//.test(x) ? x : "";
const text = (...x: unknown[]) => (x.find(y => typeof y === "string" && y.trim()) as string | undefined)?.trim().replace(/\s+/g, " ").slice(0, 90) || "AI clip";
/** A request counts once Peezy approved its price and the team marked it done. `url` is "" when no link was saved. */
export function requestClips(docs: (Any & { id: string })[], video: { id: string; uploadId?: string }): ProjectClip[] {
  return docs.filter(d => d.status === "done" && (num(d.approvedCredits) !== null || (typeof d.approvedAt === "string" && !!d.approvedAt)) && d.videoId === video.id && (!d.uploadId || d.uploadId === video.uploadId))
    .sort((a, b) => String(b.updatedAt || b.at || "").localeCompare(String(a.updatedAt || a.at || "")))
    .map(d => ({ key: "h" + d.id, name: text(d.title, d.ask), url: https((d.result as Any | null | undefined)?.url), start: num(d.startSeconds), seconds: Number(d.duration) > 0 ? Number(d.duration) : null }));
}
/** The server lists an effect as completed only after its price was confirmed and it was made. */
export function effectClips(items: unknown, name: (prompt: string) => string = p => p): ProjectClip[] {
  return (Array.isArray(items) ? items as Any[] : []).filter(i => i && i.status === "completed" && i.id)
    .map(i => ({ key: "e" + i.id, name: text(name(String(i.prompt || "")), i.prompt), url: https(i.url), start: num(i.start_seconds), seconds: Number(i.seconds) > 0 ? Number(i.seconds) : null }));
}
