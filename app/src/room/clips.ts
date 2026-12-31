import type { ColorReport } from "../../../supabase/functions/_shared/colorReport";
import { useSyncExternalStore } from "react";
import { keepAwake } from "../lib/awake";
import { clipOrder, isClip, lengthOf, sendRoomClips } from "../lib/upload";
import { appendedSources } from "../../../supabase/functions/_shared/clipProfiles";
import type { Clips } from "./modes";
import { CUT_CENTS, CUTS, MOST_CLIPS, MOST_SECONDS } from "../../../supabase/functions/_shared/cut";
import type { Placed } from "../../../supabase/functions/_shared/touches";
import { call } from "./director";
import { localFootage, rememberFootage } from "./footageSamples";

/** Raw clips on their way to the Director. An upload carries on while he moves to the next step or another video. */
export type Sending = { text: string; part: number; wrong: string; /** He was adding to what the video has, so trying again adds too. */ more?: boolean };
export const MOST = MOST_CLIPS;
const now = new Map<string, Sending>(), heard = new Set<() => void>();
const put = (id: string, s: Sending | null) => { if (s) now.set(id, s); else now.delete(id); heard.forEach(f => f()); };
const listen = (f: () => void) => { heard.add(f); return () => { heard.delete(f); }; };
export const useSending = (id: string): Sending | undefined => useSyncExternalStore(listen, () => now.get(id));
const busy = () => [...now.values()].some(s => !s.wrong);
addEventListener("beforeunload", e => { if (busy()) e.preventDefault(); });

const left = (s: number) => s < 60 ? "under a minute left" : `about ${Math.round(s / 60)} min left`;
/** Uploads the clips, a few at a time, and puts them on the video. `have` is what the video already has when he adds more. Picking the same ones again after a lost connection carries on. */
export async function sendClips(postId: string, title: string, picked: File[], have: Clips | undefined, done: (c: Clips) => Promise<boolean>) {
  const last = now.get(postId); if (last && !last.wrong) return;
  const fail = (wrong: string) => put(postId, { text: "", part: 0, wrong, more: !!have }), room = MOST - (have?.n || 0);
  if (picked.some(f => !isClip(f))) return fail("One of those isn't a video.");
  if (picked.length > room) return fail(have ? `A video can have up to ${MOST} clips. You can add ${room} more.` : `Pick up to ${MOST} clips. You picked ${picked.length}.`);
  const files = clipOrder(picked, MOST), rest = keepAwake(); let part = 0;
  put(postId, { text: "Starting", part, wrong: "" });
  try {
    const secs = await lengthOf(files), all = secs && (!have || have.secs) ? Math.round(secs + (have?.secs || 0)) : 0;
    if (all > MOST_SECONDS) return fail(`That's ${Math.floor(all / 60)}:${String(all % 60).padStart(2, "0")} of footage. The Lab can cut up to ${MOST_SECONDS / 60} minutes, so leave some out.`);
    let from = 0, began = 0;
    await sendRoomClips(files, "LAB room " + postId, have?.id || "", (sent, total, i, of) => {
      part = sent / Math.max(1, total); if (!began) { began = Date.now(); from = sent; }
      const t = (Date.now() - began) / 1000, speed = (sent - from) / Math.max(1, t);
      put(postId, { text: `${of > 1 ? `Clip ${i} of ${of}` : "Uploading"}${t > 8 && speed ? ", " + left((total - sent) / speed) : ""}`, part, wrong: "" });
    }, () => put(postId, { text: "Connection lost. It carries on by itself", part, wrong: "" }),
      async (up, ordered) => {
        const result = await call<{ n: number; paths: string[] }>("room-cut", { action: "clips", postId, videoId: up.id, title, paths: up.paths });
        if (!Array.isArray(result.paths) || result.paths.length !== result.n || up.paths.length !== ordered.length || !up.paths.every(path => result.paths.includes(path))) throw new Error("The uploaded clips changed.");
        const { sources, previous } = appendedSources(result.paths, up.paths, ordered.map(f => f.name), have, up.id);
        const old = localFootage(up.id);
        if (!await done({ id: up.id, n: result.n, sources, ...(all ? { secs: all } : {}) })) throw new Error("Your clips are up, but this didn't save. Pick them again.");
        rememberFootage(up.id, result.paths.map((path, i) => { const j = up.paths.indexOf(path); return j >= 0 ? ordered[j] : old?.[previous[i]]; }));
      });
    put(postId, null);
  } catch (e) { const says = (e as Error)?.message || ""; fail(/^Sign in/.test(says) ? "Sign in again, then pick the same clips. It carries on." : /can have up to|being cut|was deleted|uploaded clips changed|clips are up/.test(says) ? says : "The upload stopped. Pick the same clips again and it carries on."); }
  finally { rest(); }
}

export type Cut = { index: number; name: string; about: string; state: "none" | "working" | "done" | "failed"; says: string; url: string; at: string; note: string; missing: string;
  /** Missing until the newer room-cut is deployed. */ checks?: Check[]; unseen?: string[]; rows?: { part: string; seconds: number; why: string }[];
  /** When the Director decided this cut. `at` is when its video was made, which is later again after he takes an effect off. */ asked?: string; touches?: Placed[];
  /** Yap: what the Director would call it, the words said in it, and whether making it costs nothing. */ named?: string; text?: string; free?: boolean };
/** A short Reel the Director found inside a yap. */
export type Reel = { index: number; name: string; why: string; seconds: number };
export type Check = { says: string; part: string; ask: string };
/** Every cut of a video, always three, and the Reels found in a yap. */
export const watchCuts = (postId: string, videoId: string) => call<{ cuts: (Cut & { name?: string })[]; reels?: Reel[] }>("room-cut", { action: "status", postId, videoId }).then(r => ({ reels: r.reels || [],
  cuts: CUTS.map((c, i): Cut => ({ says: "", url: "", at: "", note: "", missing: "", state: "none", ...(r.cuts?.[i] ? { ...r.cuts[i], named: r.cuts[i].name } : {}), index: i, name: c.name, about: c.about })) }));
export const cutStatus = (postId: string, videoId: string) => watchCuts(postId, videoId).then(r => r.cuts);

export const footageLinks = (postId: string, videoId: string, indices: number[]) => call<{ sources: { index: number; url: string }[] }>("room-cut", { action: "grade-sources", postId, videoId, indices });
export const inspectColor = (postId: string, videoId: string, cut: number, at: string) => call<{ report: ColorReport | null }>("room-cut", { action: "inspect-color", postId, videoId, cut, at });
/** Paid, about `CUT_CENTS` each. Only ever from a tap, with the price beside it. No `cut`: every one that isn't made yet. */
export const startCut = (postId: string, videoId: string, cut?: number) => call<{ ok: true }>("room-cut", { action: "start", postId, videoId, ...(cut === undefined ? {} : { cut }) });
/** Free: the same cut again, without the sounds and effects he took off. `off` is the whole list, so leaving one out puts it back. */
export const redoCut = (postId: string, videoId: string, cut: number, off: string[]) => call<{ ok: true }>("room-cut", { action: "touches", postId, videoId, cut, off });
export type { Placed };
export const costOf = (n: number) => `About ${CUT_CENTS * n} cents`;

