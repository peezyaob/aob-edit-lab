// One project, six phases (Studio 3 brief). Worked out from fields the Lab already has: a video's stage and
// AI Director status, and the scriptId that links ideas, scripts and videos. Nothing new is stored.
import type { Video } from "./labDocs";
export const PHASES = [
  { id: "plan", title: "Plan" }, { id: "capture", title: "Capture" }, { id: "create", title: "Create" },
  { id: "review", title: "Review" }, { id: "publish", title: "Publish" }, { id: "grow", title: "Grow" },
] as const;
export type Phase = typeof PHASES[number]["id"];
type Linked = Video & { scriptId?: unknown };
type Doc = { id: string; [k: string]: unknown };

export const footageIn = (v: Video) => !!v.upload?.done || !!v.engineId;
export function phaseOf(v: Video): Phase {
  if (v.stage === "posted") return "grow";
  if (v.source !== "personal" && v.stage === "variants") return "publish";
  if (v.directorStatus === "needs_retry" || v.directorStatus === "analyzing") return "create";
  // Drop Box videos have no upload record: the team marks them received (engineId) and hands the cut over for review.
  if (!v.upload?.done && v.turn === "you" && (v.stage === "review" || v.stage === "cut")) return "review";
  if (!footageIn(v)) return "capture";
  return v.directorStatus === "ready" ? "review" : "create";
}
/** How each phase is drawn. A phase that was passed without its work is "skipped", never "done". */
export function phaseMarks(v: Video): Record<Phase, "done" | "now" | "next" | "skipped"> {
  const at = PHASES.findIndex(p => p.id === phaseOf(v)), out = {} as Record<Phase, "done" | "now" | "next" | "skipped">;
  PHASES.forEach((p, i) => { out[p.id] = i === at ? "now" : i > at ? "next" : "done"; });
  if (at > 0 && !(v as Linked).scriptId) out.plan = "skipped";
  if (at > 1 && !footageIn(v)) out.capture = "skipped";
  if (at > 3 && !v.pickedVariant && !(v.directorPlan as { chosenAt?: unknown } | undefined)?.chosenAt) out.review = "skipped";
  return out;
}

export type Card = { key: string; phase: Phase; title: string; note: string } & ({ video: Video } | { scriptId: string } | { ideaId: string });
const byDate = (a: Doc, b: Doc) => String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
/** Everything in the works as one list: a script with a video, or an idea with a script, is one project, not two. */
export function pipeline(videos: Video[], scripts: Doc[], ideas: Doc[]): Card[] {
  const filmed = new Set(videos.map(v => String((v as Linked).scriptId || "")).filter(Boolean));
  return [
    ...videos.map(video => ({ key: "v" + video.id, phase: phaseOf(video), title: video.title || "Untitled video", note: "", video })),
    ...scripts.filter(s => s.status !== "filmed" && s.status !== "skipped" && !filmed.has(s.id)).sort(byDate).map(s => ({
      key: "s" + s.id, phase: (s.approved ? "capture" : "plan") as Phase, title: String(s.title || "Untitled script"), note: s.approved ? "Script ready to film" : "Script to approve", scriptId: s.id })),
    ...ideas.filter(i => i.status !== "done" && !i.scriptId).sort(byDate).map(i => ({
      key: "i" + i.id, phase: "plan" as Phase, title: String(i.text || i.link || "Idea").slice(0, 90), note: i.status === "working" ? "Idea, Don is on it" : "Idea, waiting for Don", ideaId: i.id })),
  ];
}
