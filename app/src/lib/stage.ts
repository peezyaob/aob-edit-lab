// One color per stage (design: "12 features" #6, approved 2026-12-22).
// Maps the existing plain status (Projects.tsx statusOf) to a stage look. It never
// changes the words, only how the label is drawn; every stage keeps its written label.
export type StageLook = "script" | "film" | "edit" | "review" | "ready" | "posted" | "stuck";
export type PlainStatus = { label: string; tone: "ok" | "busy" | "warn" | "idle"; group: "needs" | "working" | "footage" | "done" };

export function stageOf(s: PlainStatus): StageLook {
  if (s.label === "Posted") return "posted";
  if (s.group === "done") return "ready";
  if (s.tone === "warn") return "stuck";
  if (s.group === "needs") return "review";
  if (s.group === "footage") return "script";
  return "edit";
}

/** Scripts list: filmed is "film"; approved is "script"; not yet approved waits on you, so "review" (gold). */
export const scriptStage = (filmed: boolean, approved: boolean): StageLook => (filmed ? "film" : approved ? "script" : "review");
