// Pipeline (12 features #2): columns are the six project phases (lib/phases.ts); "stuck" counts days since the video last changed.
import type { StageLook } from "./stage";

/** Days a not-finished video has sat without changing; 0 when it's moving, finished, or the date is unknown. */
export function stuckDays(look: StageLook, updatedAt: unknown, now = Date.now(), after = 3): number {
  if (look === "ready" || look === "posted") return 0;
  const t = new Date(String(updatedAt ?? "")).getTime();
  if (!updatedAt || isNaN(t)) return 0;
  const days = Math.floor((now - t) / 86400000);
  return days >= after ? days : 0;
}
