import { visualModel, type VisualResolution } from "../../../supabase/functions/_shared/visualRunner.ts";
import { customPrompt } from "../../../supabase/functions/_shared/performer.ts";
import type { Shot } from "../room/modes.ts";
import { matches, type Clip } from "./beats.ts";

export type VisualKind = "library" | "film" | "reframe" | "angle" | "cleanup";
export type VisualChoice = { id: string; kind: VisualKind; name: string; angle: string; why: string; clip?: Clip };
export type VisualBeat = Pick<Shot, "text" | "line" | "spot" | "on">;
export type VisualEdit = "angle" | "cleanup";

/** Three different, practical choices; metadata is not visual inspection. Never invent a location or an upload. */
export function visualChoices(beat: VisualBeat, clips: Clip[], hasSource: boolean): VisualChoice[] {
  const words = [beat.text, beat.line, beat.spot].join(" ").toLowerCase();
  const room = /\b(room|living room|kitchen|couch|sofa|home|apartment|house)\b/.test(words);
  const desk = /\b(desk|paper|notebook|phone|laptop|budget|write|checklist)\b/.test(words);
  const action = /\b(walk|walking|drive|driving|door|street|enter|leav\w+)\b/.test(words);
  const camera = room ? "Wide from a room corner, level horizon; hold the actual layout" : desk ? "Oblique close-up at desk height; slow move, no readable private details" : action ? "Medium side view, eye level; steady hold or gentle follow" : beat.on === "camera" ? "Medium 45-degree side view at eye level; look toward the original mark" : "Medium detail of the actual subject from a slight side angle; steady hold";
  const close = room ? "Tight detail of an actual furnishing, natural window light" : desk ? "Close overhead of hands and the actual object; hide sensitive text" : "Tighter crop around the original subject, no added objects";
  const own = matches({ ...beat, how: "", screen: "" }, clips)[0];
  const film: VisualChoice = { id: "film", kind: "film", name: "Film a real cutaway", angle: camera, why: "A practical view of this beat, in the real location." };
  const alternate: VisualChoice = hasSource
    ? { id: "reframe", kind: "reframe", name: "Reframe your footage", angle: close + "; crop only if the source supports it", why: "Keeps the recorded moment; no invented camera view." }
    : { id: "detail", kind: "film", name: "Film a detail", angle: close, why: "Adds visual variety without changing the story." };
  const generated: VisualChoice = { id: "angle", kind: "angle", name: "Alternate camera view", angle: camera + "; different perspective of the same source", why: hasSource ? "Optional source-based AI view; review against your original." : "Available after your original footage is uploaded." };
  const library: VisualChoice | null = own ? { id: "library-" + own.clip.id, kind: "library", name: own.clip.name, angle: "Use its recorded framing; preview the actual clip", why: "Library tag match: " + own.on.join(", ") + ". Not inspected for this beat.", clip: own.clip } : null;
  return library ? [library, film, hasSource ? alternate : generated] : hasSource ? [alternate, film, generated] : [film, alternate, generated];
}

export function visualDirection(kind: VisualEdit, angle = "") {
  return kind === "cleanup"
    ? "Tidily clean the real room in the supplied footage: remove visible everyday clutter, clean and refresh existing couch upholstery, floors, counters and kitchen cabinets. Keep the same architecture, furniture, room layout, proportions and lighting. Keep the same camera and performer. Photorealistic surfaces, no luxury replacements or fabricated proof. This is a cosmetic visualization."
    : ("Create a physically plausible alternate viewpoint of this exact recorded moment by moving the camera horizontally around the subject. Keep vertical lines upright and the horizon level; show real changes in perspective and occlusion. Never simply rotate, roll, tilt, crop, zoom or mirror the source frame. Preserve the original location, objects, proportions, light and performer. No invented claims, documents, or people. " + (angle || "Use a natural 30–45 degree side view at eye level.") + ". Use only after source comparison.").slice(0, 600);
}

export function validRange(start: number, duration: number, total: number) {
  return Number.isFinite(start) && start >= 0 && [5, 8, 10].includes(duration) && Number.isFinite(total) && start + duration <= total + .001;
}

/** Quote only. Existing AI Clips owns approval; never attach a fictitious video card or an unverified source range. */
export function visualRequest(input: { postId: string; uploadId: string; title: string; beat: number; beatKey?: string; kind: VisualEdit; resolution?: VisualResolution; prompt: string; start: number; duration: number; total: number; at: string }) {
  const ask = customPrompt(input.prompt), spec=visualModel(input.kind,input.resolution||"720p");
  if (!spec || !input.beatKey || !input.postId || !input.uploadId || !Number.isInteger(input.beat) || input.beat < 0 || !ask || !validRange(input.start, input.duration, input.total)) return null;
  const name = input.kind === "cleanup" ? "Room cleanup" : "Alternate camera view";
  return { roomPostId: input.postId, uploadId: input.uploadId, title: (name + " · " + input.title).slice(0, 80), ask, kind: "restyle", visualKind: input.kind, beatIndex: input.beat, beatKey: input.beatKey, visualProtocol:1, visualAttempt:input.at, modelHint:spec.model, modelParamsHint:spec.params, duration: input.duration, startSeconds: input.start, aspect: "9:16", by: "AI Director", why: "Source-based " + name.toLowerCase() + "; beat " + (input.beat + 1) + ". Check the real footage and price before making.", status: "suggested", at: input.at };
}

/** Explicit plan selection, never marks a shot filmed or destroys a locked beat. */
export function chooseVisual(shot: Shot, choice: VisualChoice): Shot {
  if (shot.locked || choice.kind === "angle" || choice.kind === "cleanup") return shot;
  if (choice.kind === "library" && choice.clip) return { ...shot, clip: { id: choice.clip.id, name: choice.clip.name } };
  return { ...shot, shoot: choice.angle };
}

