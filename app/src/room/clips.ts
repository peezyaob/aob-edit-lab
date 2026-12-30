import type { ColorReport } from "../../../supabase/functions/_shared/colorReport";
import { useSyncExternalStore } from "react";
import { clipOrder, isClip, sendRoomClips } from "../lib/upload";
import { CUT_CENTS, CUTS } from "../../../supabase/functions/_shared/cut";
import type { Placed } from "../../../supabase/functions/_shared/touches";
import { call } from "./director";
import { rememberFootage } from "./footageSamples";

/** Raw clips on their way to the Director. An upload carries on while he moves to the next step or another video. */
export type Sending = { text: string; part: number; wrong: string };
export const MOST = 10;
const now = new Map<string, Sending>(), heard = new Set<() => void>();
const put = (id: string, s: Sending | null) => { if (s) now.set(id, s); else now.delete(id); heard.forEach(f => f()); };
const listen = (f: () => void) => { heard.add(f); return () => { heard.delete(f); }; };
export const useSending = (id: string): Sending | undefined => useSyncExternalStore(listen, () => now.get(id));
const busy = () => [...now.values()].some(s => !s.wrong);
addEventListener("beforeunload", e => { if (busy()) e.preventDefault(); });

/** Uploads the clips in the order they were filmed. Picking the same ones again after a lost connection carries on. */
export async function sendClips(postId: string, title: string, picked: File[], done: (videoId: string, names: string[]) => Promise<boolean>) {
  const last = now.get(postId); if (last && !last.wrong) return;
  const fail = (wrong: string) => put(postId, { text: "", part: 0, wrong });
  if (picked.some(f => !isClip(f))) return fail("One of those isn't a video.");
  if (picked.length > MOST) return fail(`Pick up to ${MOST} clips. You picked ${picked.length}.`);
  const files = clipOrder(picked); let part = 0;
  put(postId, { text: "Starting", part, wrong: "" });
  try {
    const id = await sendRoomClips(files, title, "LAB room " + postId, (sent, total, i, n) => { part = sent / Math.max(1, total); put(postId, { text: n > 1 ? `Clip ${i} of ${n}` : "Uploading", part, wrong: "" }); },
      () => put(postId, { text: "Connection lost. It carries on by itself", part, wrong: "" }));
    if (!await done(id, files.map(f => f.name))) return fail("Your clips are up, but this didn't save. Pick them again.");
    rememberFootage(id, files);
    put(postId, null);
  } catch (e) { fail(/^Sign in/.test((e as Error)?.message) ? "Sign in again, then pick the same clips. It carries on." : "The upload stopped. Pick the same clips again and it carries on."); }
}

export type Cut = { index: number; name: string; about: string; state: "none" | "working" | "done" | "failed"; says: string; url: string; at: string; note: string; missing: string;
  /** Missing until the newer room-cut is deployed. */ checks?: Check[]; unseen?: string[]; rows?: { part: string; seconds: number; why: string }[];
  /** When the Director decided this cut. `at` is when its video was made, which is later again after he takes an effect off. */ asked?: string; touches?: Placed[] };
export type Check = { says: string; part: string; ask: string };
/** Every cut of a video, always three. */
export const cutStatus = (postId: string, videoId: string) => call<{ cuts: Cut[] }>("room-cut", { action: "status", postId, videoId }).then(r => CUTS.map((c, i): Cut => r.cuts?.[i] ? { ...r.cuts[i], index: i, name: c.name, about: c.about } : { index: i, name: c.name, about: c.about, state: "none", says: "", url: "", at: "", note: "", missing: "" }));
export const footageLinks = (postId: string, videoId: string, indices: number[]) => call<{ sources: { index: number; url: string }[] }>("room-cut", { action: "grade-sources", postId, videoId, indices });
export const inspectColor = (postId: string, videoId: string, cut: number, at: string) => call<{ report: ColorReport | null }>("room-cut", { action: "inspect-color", postId, videoId, cut, at });
/** Paid, about `CUT_CENTS` each. Only ever from a tap, with the price beside it. No `cut`: every one that isn't made yet. */
export const startCut = (postId: string, videoId: string, cut?: number) => call<{ ok: true }>("room-cut", { action: "start", postId, videoId, ...(cut === undefined ? {} : { cut }) });
/** Free: the same cut again, without the sounds and effects he took off. `off` is the whole list, so leaving one out puts it back. */
export const redoCut = (postId: string, videoId: string, cut: number, off: string[]) => call<{ ok: true }>("room-cut", { action: "touches", postId, videoId, cut, off });
export type { Placed };
export const costOf = (n: number) => `About ${CUT_CENTS * n} cents`;

