// Suggested AI clips for one video (2027-01-02). Free and written in code: no AI call. In order: a plan made for this
// video by hand (`clipPlan`), the AI Director's own ideas, then fixed starting points. Each one only fills the form.
import { clock, type ClipIdea } from "./recipeView.ts";
import { customPrompt, direction } from "../../../supabase/functions/_shared/performer.ts";

export type Suggestion = { id: string; title: string; prompt: string; at: number; seconds: 5 | 8 | 10; edits: string; effects: string; from: "plan" | "director" | "start" }; // for a Director idea, `edits` holds its reason
type Source = { songTitle?: unknown; projectType?: unknown; lengthSec?: unknown; clipPlan?: unknown; directorPlan?: { versions?: { higgsfield?: ClipIdea[] }[] } };
type Start = { title: string; prompt: string; part: number; edits: string; effects: string };

/** Light, place and camera only: never the person, their face, body or what they do. `part` is how far into the video. */
const SONG: Start[] = [
  { title: "Lights out", part: 0, prompt: "Turn this same place into night. Walls fall into deep shadow. One ruby red light from behind traces my head and shoulders. Thin haze hangs low. Slow push in. My skin tone stays natural and my face stays readable.", edits: "Open the video on it and cut back to the real footage on the beat.", effects: "Song title on screen, slow push in." },
  { title: "City behind me", part: .2, prompt: "Replace only the plain background behind me with a downtown skyline at night, small warm city lights, slightly out of focus. Everything near me stays where it is. Cool city light and a warm rim light. Keep the camera exactly as filmed.", edits: "Start it exactly where the beat drops, then two quick cuts.", effects: "One hard zoom on the drop. No flash." },
  { title: "One spotlight", part: .4, prompt: "Dim the place to near black. One hard, narrow, warm spotlight from above lands on me. Real, crisp highlights on any jewelry, and every piece keeps its exact shape. Slow push in. My face stays lit and readable. No added sparkles.", edits: "Use it on the hardest bar and hold it without a cut.", effects: "The hardest word big on screen." },
  { title: "Cold blue", part: .65, prompt: "Cold blue moonlight in this same place. Walls turn deep navy. One short flash of white lightning lights me from behind, then it goes dark again. Keep the camera exactly as filmed. My skin tone stays natural.", edits: "Use it when the hook comes back, so the second hook looks different from the first.", effects: "Camera shake on the lightning only." },
  { title: "Last look", part: .93, prompt: "The lights in this same place go out one after another. I end as a dark shape with a thin warm edge of light on my shoulders. Smooth, slow pull back. Deep blacks, soft film grain, no haze.", edits: "Make it the last shot. Let it run to black.", effects: "No effects. Artist name and title small at the end." },
];
const TALK: Start[] = [
  { title: "Better light", part: 0, prompt: "Light this same place like a film set. Soft warm key light from the side, a gentle rim light behind me, and a darker background. Keep the camera exactly as filmed. My skin tone stays natural.", edits: "Use it on the first line, then cut to the real footage on the next sentence.", effects: "Your captions as usual. Nothing else." },
  { title: "Lean in", part: .45, prompt: "Slow, smooth push in on me. The background falls softly out of focus and gets a little darker. The light on my face stays the same.", edits: "Use it on the one line you want them to remember.", effects: "That line's key word big on screen." },
  { title: "Close it out", part: .85, prompt: "Warm evening light comes in from one side of this same place. Slow pull back. Background lights glow softly out of focus. My skin tone stays natural.", edits: "Use it under your last line.", effects: "The comment word on screen, held to the end." },
];

const text = (x: unknown, max: number) => (typeof x === "string" ? x.trim().slice(0, max) : "");
/** The lengths the form offers, closest to what was asked. */
const near = (x: unknown) => ([5, 8, 10] as const).reduce<5 | 8 | 10>((best, n) => Math.abs(n - (Number(x) || 5)) < Math.abs(best - (Number(x) || 5)) ? n : best, 5);
const second = (x: unknown) => Math.max(0, Math.round((Number(x) || 0) * 10) / 10);

export function suggestions(v: Source, most = 5): Suggestion[] {
  const list: Suggestion[] = [], add = (x: Suggestion) => {
    if (list.length < most && x.prompt && customPrompt(x.prompt) && !list.some(y => y.prompt === x.prompt)) list.push(x);
  };
  const rows = Array.isArray(v.clipPlan) ? v.clipPlan as Record<string, unknown>[] : [];
  rows.forEach((r, i) => r && typeof r === "object" && add({ id: "plan-" + i, title: text(r.title, 60) || "Clip " + (i + 1), prompt: typeof r.prompt === "string" ? r.prompt.trim() : "", at: second(r.at), seconds: near(r.seconds), edits: text(r.edits, 300), effects: text(r.effects, 300), from: "plan" }));
  if (list.length) return list; // a plan made for this video is the whole answer
  (v.directorPlan?.versions || []).forEach((t, i) => (Array.isArray(t?.higgsfield) ? t.higgsfield : []).forEach((h, j) => {
    const prompt = direction(h?.prompt); // ideas that aren't about the real footage are left out
    add({ id: `director-${i}-${j}`, title: text(h?.idea, 60) || "AI clip", prompt, at: second(h?.at), seconds: near(h?.seconds), edits: text(h?.why, 300), effects: "", from: "director" });
  }));
  const song = !!text(v.songTitle, 1) || v.projectType === "music", long = Number(v.lengthSec) || 0;
  (song ? SONG : TALK).forEach((x, i) => add({ id: "start-" + i, title: x.title, prompt: x.prompt, at: long > 5 ? Math.floor(Math.min(long * x.part, long - 5)) : 0, seconds: 5, edits: x.edits, effects: x.effects, from: "start" }));
  return list;
}

/** What the request keeps of the edit idea, in its existing `why` field. */
export const planNote = (edits: string, effects: string) => [edits.trim() && "Edit: " + edits.trim(), effects.trim() && "Effects: " + effects.trim()].filter(Boolean).join(" ").slice(0, 600);
export const when = (x: Suggestion) => `${clock(x.at)} to ${clock(x.at + x.seconds)}`;
