import { sb } from "../lib/supabase";
import { grabFrames, toDataUrl } from "../lib/upload";
import type { BrainKind, Choice, Kit, KitPart, Known, Line, ModeId, Shot } from "./modes";

/** The new Lab's own Director. It answers and writes; the page saves what is kept. */
export async function call<T>(fn: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await sb.functions.invoke(fn, { body });
  if (error) {
    const r = (error as { context?: Response }).context, j = await r?.json?.().catch(() => null);
    throw new Error(j?.error || (r?.status === 404 ? "The Director isn't turned on yet." : "Couldn't reach the Director. Check your connection."));
  }
  if (!data?.ok) throw new Error(data?.error || "Couldn't reach the Director. Try again.");
  return data as T;
}
export type Said = { who: "you" | "lab"; text: string; at: string };
export type Made = { question?: string; choices: Choice[]; lines: Line[]; shots: Shot[] };
export type Answer = { reply: string; learned: Known[]; script: string; title: string };
export const make = (postId: string, step: string, swap?: number) => call<Made>("room-director", { action: "make", postId, step, swap });
/** The one question he answers out loud before a script is written. */
export const question = (postId: string, step: string) => call<Made>("room-director", { action: "make", postId, step, first: true });
/** The caption, cover title and freebie for a video he approved. */
export const writeKit = async (postId: string, part: KitPart) => (await call<{ kit: Kit }>("room-director", { action: "kit", postId, part })).kit;
export const talk = (messages: Said[], postId: string) => call<Answer>("room-director", { action: "talk", messages: messages.slice(-20), postId });

const LINK = /https?:\/\/[^\s<>"]+/i, REEL = /^https?:\/\/(?:[\w-]+\.)*(instagram|tiktok)\.com\//i;
/** Downloads the video behind one Instagram or TikTok link. Other links can't be opened, and it says so. */
export async function openLink(url: string, step: (s: string) => void): Promise<{ clip: File; words: string[] }> {
  if (!REEL.test(url)) throw new Error("The Lab opens Instagram and TikTok links only. For this one, add the video or type what you like about it.");
  step("Opening the link");
  const r = await call<{ needFrames?: boolean; videoUrl?: string; prep?: { title?: string; text?: string } }>("lab-learn", { url, text: "", want: "", frames: [] }).catch(() => null);
  const res = r?.videoUrl ? await fetch(r.videoUrl).catch(() => null) : null;
  if (!res?.ok) throw new Error("That link wouldn't open. It may be private. Save the video and add it here.");
  return { clip: new File([await res.blob()], "reference.mp4", { type: "video/mp4" }), words: [r?.prep?.title || "", r?.prep?.text || ""] };
}
/** Notes, one link, or a video from this device. */
export async function learn(kind: BrainKind, mode: ModeId | "", text: string, video: File | null, step: (s: string) => void): Promise<Known[]> {
  const url = LINK.exec(text)?.[0] || ""; let words = text, clip: File | null = video;
  if (url && !video) {
    const got = await openLink(url, step), said = text.replace(url, "").trim(); clip = got.clip;
    words = [said && "What he says about it: " + said, ...got.words].filter(Boolean).join("\n");
  }
  if (clip) step("Watching the video");
  const frames = clip ? await Promise.all((await grabFrames(clip, 8)).frames.map(toDataUrl)) : [];
  step("Learning");
  return (await call<{ learned: Known[] }>("room-director", { action: "learn", kind, mode, text: words, frames })).learned;
}
