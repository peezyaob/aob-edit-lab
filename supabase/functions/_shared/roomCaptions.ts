// A render worker reports this only after encoding a room cut with a verified, unchanged clock.
// Absent is NOT the same as an explicitly verified empty caption track.
export type RoomCaptionMap = { version: 1; duration: number; cues: { start: number; end: number; text: string }[] };
const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
export function roomCaptionMap(value: unknown): RoomCaptionMap | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (v.version !== 1 || !finite(v.duration) || v.duration < 0.1 || v.duration > 3600 || !Array.isArray(v.cues) || v.cues.length > 4000) return null;
  const cues: RoomCaptionMap["cues"] = [];
  let last = 0;
  for (const q of v.cues) {
    if (!q || !finite(q.start) || !finite(q.end) || q.start < last || q.end <= q.start || q.end > v.duration || typeof q.text !== "string" || !q.text.trim() || q.text.length > 360) return null;
    cues.push({start:q.start,end:q.end,text:q.text}); last=q.end;
  }
  return {version:1,duration:v.duration,cues};
}
