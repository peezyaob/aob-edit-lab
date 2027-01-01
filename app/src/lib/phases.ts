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
/** The Editor's own finished video on the card (`link`), when it is a file that plays. The AI Director's versions are kept
 *  apart from it, so a video can have this and no version, or versions that failed. "" when there is none. */
export function finishedEdit(v: Video): string {
  if (v.stage === "dropped" || typeof v.link !== "string") return "";
  try { const u = new URL(v.link); return u.protocol === "https:" && /\.(mp4|mov|m4v)$/i.test(u.pathname) ? v.link : ""; } catch { return ""; }
}
export function phaseOf(v: Video): Phase {
  if (v.stage === "posted") return "grow";
  if (v.source !== "personal" && v.stage === "variants") return "publish";
  if (v.directorStatus === "needs_retry" || v.directorStatus === "analyzing") return "create";
  // Drop Box videos have no upload record: the team marks them received (engineId) and hands the cut over for review.
  if (!v.upload?.done && v.turn === "you" && (v.stage === "review" || v.stage === "cut")) return "review";
  if (!footageIn(v)) return "capture";
  if (!v.directorStatus && finishedEdit(v)) return "review";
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

// Choosing a version. A pick only marks the version: the finished video is already final, and only a change renders again.
export const RENDER_TIME = "about 25–40 minutes";
type Render = { version_index: number; status: string; output_url?: string | null };
export type VersionState = { id: "chosen" | "ready" | "rendering" | "line" | "failed" | "none"; label: string };
/** What a version's tab says under its name. `renders` is null while they are being checked. */
export function versionState(i: number, renders: Render[] | null, pick: number | null): VersionState {
  const r = renders?.find(x => x.version_index === i), mine = pick === i;
  const at = (id: VersionState["id"], label: string) => ({ id, label: mine ? `Your choice, ${label[0].toLowerCase()}${label.slice(1)}` : label });
  if (r?.status === "rendering") return at("rendering", "Rendering, 25–40 min");
  if (r?.status === "queued") return at("line", "In line to render");
  if (r?.status === "failed") return at("failed", "Failed");
  if (mine) return { id: "chosen", label: "Your choice" };
  if (r?.status === "completed" && r.output_url) return { id: "ready", label: "Ready to watch" };
  return { id: "none", label: renders ? "Not made yet" : "" };
}
/** The one video the page shows: his choice, or the recommended one. When that one has nothing to watch and another has, the other. */
export function mainVersion(count: number, renders: Render[] | null, pick: number | null, recommended: number): number {
  const first = pick ?? (recommended >= 0 && recommended < count ? recommended : 0), plays = (i: number) => !!renders?.some(r => r.version_index === i && r.status === "completed" && r.output_url), there = renders?.find(r => r.version_index === first);
  if (pick !== null || !renders || plays(first) || there?.status === "queued" || there?.status === "rendering") return first;
  const other = Array.from({ length: count }, (_, i) => i).find(plays);
  return other ?? first;
}
/** Every version that was tried failed: there is nothing to watch or choose, whatever the video's own status says. */
export const noneRendered = (count: number, renders: Render[] | null) => !!renders && count > 0 &&
  renders.some(r => r.version_index < count) && renders.filter(r => r.version_index < count).every(r => r.status === "failed");
/** Why a version failed, in plain words where the saved note is written for a programmer. */
export function whyFailed(error?: string | null): string {
  const e = String(error || "").trim();
  if (/lease expired/i.test(e)) return "the editing machine stopped before it was finished, on every try. Your clips are safe.";
  if (/out of memory|SIGKILL/i.test(e)) return "this footage needs more memory than the editing machine has. Your clips are safe.";
  return e || "no reason was saved.";
}
/** The project page's next step while versions are being watched and chosen. "" when the video's own status says it better. */
export function choosingNext(names: string[], renders: Render[] | null, pick: number | null, personal = false): string {
  if (!renders) return "";
  const s = names.map((_, i) => versionState(i, renders, pick).id), busy = (x: string) => x === "rendering" || x === "line";
  if (pick !== null && names[pick]) {
    if (busy(s[pick])) return `Nothing to do: ${names[pick]} is rendering again. The new video shows here when it's done.`;
    if (s[pick] === "failed") return `${names[pick]} didn't render. Try another style, or see why in Health.`;
    return s[pick] === "chosen" ? `${names[pick]} is chosen and finished. ${personal ? "Save it" : "Post it"}, edit it or change something.` : "";
  }
  if (noneRendered(names.length, renders)) return "Your video didn't finish. Your clips are saved, so there's nothing to upload again.";
  if (!s.includes("ready")) return s.some(busy) ? "Nothing to do: your video is being made. You can leave this screen." : "";
  return `Watch your finished video, then ${personal ? "save" : "post"} it, edit it or change something.`;
}
export type NextAction = { id: "post" | "edit" | "change" | "save"; label: string; hint: string };
/** What can really be done with a chosen, finished version, in order. Personal videos aren't posted from here. */
export function nextActions(personal: boolean): NextAction[] {
  return [
    ...(personal ? [] : [{ id: "post" as const, label: "Post it", hint: "Opens caption and checks. Nothing posts by itself." }]),
    { id: "edit", label: "Edit it myself", hint: "Opens this video in the editor." },
    { id: "change", label: "Change something", hint: `You say what. It renders again, ${RENDER_TIME}.` },
    { id: "save", label: "Save to phone", hint: "Puts the finished video in Photos or Files." },
  ];
}
/** Changes made on this screen that are not in the video yet. */
export function notInVideo(changes: number, typed: boolean): { text: string; go: "decisions" | "change"; button: string } | null {
  if (changes > 0) return { text: `${changes === 1 ? "1 change isn't" : `${changes} changes aren't`} applied yet, so this is still the old version.${typed ? " Your typed request isn't sent either." : ""}`, go: "decisions", button: "Review and apply" };
  return typed ? { text: "Your request isn't sent yet, so this is still the old version.", go: "change", button: "Finish the request" } : null;
}
