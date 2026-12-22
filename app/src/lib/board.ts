// Pipeline board (12 features #2, approved 2026-12-22): the same videos as the list, in stage columns.
// Columns come from the stage look (lib/stage.ts); "stuck" counts days since the video last changed.
import type { StageLook } from "./stage";

export type Column = { id: "footage" | "editing" | "yours" | "ready" | "posted"; title: string };
export const COLUMNS: Column[] = [
  { id: "footage", title: "Footage" }, { id: "editing", title: "Editing" }, { id: "yours", title: "Your turn" },
  { id: "ready", title: "Ready" }, { id: "posted", title: "Posted" },
];
const COL: Record<StageLook, Column["id"]> = { script: "footage", film: "footage", edit: "editing", review: "yours", stuck: "yours", ready: "ready", posted: "posted" };
export const columnOf = (look: StageLook): Column["id"] => COL[look];

/** Days a not-finished video has sat without changing; 0 when it's moving, finished, or the date is unknown. */
export function stuckDays(look: StageLook, updatedAt: unknown, now = Date.now(), after = 3): number {
  if (look === "ready" || look === "posted") return 0;
  const t = new Date(String(updatedAt ?? "")).getTime();
  if (!updatedAt || isNaN(t)) return 0;
  const days = Math.floor((now - t) / 86400000);
  return days >= after ? days : 0;
}
