import { useSyncExternalStore } from "react";
import { keepAwake } from "../lib/awake";
import { clipOrder, isClip, isSong, lengthOf, sendRoomClips, sendRoomSong, songSeconds } from "../lib/upload";
import type { Clips, ModeId, Song } from "./modes";
import { CUT_CENTS, CUTS, MOST_CLIPS, MOST_SECONDS } from "../../../supabase/functions/_shared/cut";
import { MOST_SONG_CLIPS, MOST_SONG_FOOTAGE, SONG_CENTS, VIDEOS2 } from "../../../supabase/functions/_shared/song";
import type { Placed } from "../../../supabase/functions/_shared/touches";
import { call } from "./director";

/** Raw clips on their way to the Director. An upload carries on while he moves to the next step or another video. */
export type Sending = { text: string; part: number; wrong: string; /** He was adding to what the video has, so trying again adds too. */ more?: boolean };
/** A music video takes far more footage: every take is the whole song. */
export const limitsOf = (mode: ModeId) => mode === "music" ? { most: MOST_SONG_CLIPS, seconds: MOST_SONG_FOOTAGE } : { most: MOST_CLIPS, seconds: MOST_SECONDS };
const now = new Map<string, Sending>(), heard = new Set<() => void>();
const put = (id: string, s: Sending | null) => { if (s) now.set(id, s); else now.delete(id); heard.forEach(f => f()); };
const listen = (f: () => void) => { heard.add(f); return () => { heard.delete(f); }; };
export const useSending = (id: string): Sending | undefined => useSyncExternalStore(listen, () => now.get(id));
const busy = () => [...now.values()].some(s => !s.wrong);
addEventListener("beforeunload", e => { if (busy()) e.preventDefault(); });

const left = (s: number) => s < 60 ? "under a minute left" : `about ${Math.round(s / 60)} min left`;
/** Videos whose cut waits for more clips because he said so, videos whose clips just came in, and videos he took to the last step. Until the page is closed. */
const held = new Set<string>(), fresh = new Set<string>(), last = new Set<string>();
export const isHeld = (id: string) => held.has(id);
export const hold = (id: string, on: boolean) => { if (on) held.add(id); else held.delete(id); const s = now.get(id); if (s) put(id, { ...s }); };
export const isFresh = (id: string) => fresh.has(id);
export const atLast = (id: string, on: boolean) => { if (on) last.add(id); else last.delete(id); };
export type Ready = { videoId: string; kinds?: typeof VIDEOS2; cut?: number } | null;
/** His clips just came in, so the first cut starts by itself (he asked for this on 2027-01-01). It's paid, so it happens only once for an upload, only on
 *  the last step with everything chosen, and only when nothing of these clips is made, in line or failed. Otherwise the button is there for him. */
export async function cutNow(postId: string, ready: () => Promise<Ready>) {
  const busy = now.get(postId); if (!fresh.has(postId) || !last.has(postId) || (busy && !busy.wrong)) return;
  fresh.delete(postId); if (held.has(postId)) return;
  put(postId, { text: "Starting your cut", part: 1, wrong: "" });
  try {
    const r = await ready();
    if (!r) fresh.add(postId); // something is still missing: it starts when that's in
    else if ((await watchCuts(postId, r.videoId, r.kinds)).cuts.every(c => c.state === "none")) await startCut(postId, r.videoId, r.cut);
  } catch { /* His clips are safe and the button is still there. */ }
  put(postId, null);
}
/** Uploads the clips, a few at a time, and puts them on the video. `have` is what the video already has when he adds more. Picking the same ones again after a lost connection carries on. */
export async function sendClips(postId: string, mode: ModeId, title: string, picked: File[], have: Clips | undefined, done: (c: Clips) => Promise<boolean>) {
  const before = now.get(postId), { most: MOST, seconds: MOST_SECONDS } = limitsOf(mode); if (before && !before.wrong) return;
  const fail = (wrong: string) => put(postId, { text: "", part: 0, wrong, more: !!have }), room = MOST - (have?.n || 0);
  if (picked.some(f => !isClip(f))) return fail("One of those isn't a video.");
  if (picked.length > room) return fail(have ? `A video can have up to ${MOST} clips. You can add ${room} more.` : `Pick up to ${MOST} clips. You picked ${picked.length}.`);
  const files = clipOrder(picked, MOST), rest = keepAwake(); let part = 0;
  put(postId, { text: "Starting", part, wrong: "" });
  try {
    const secs = await lengthOf(files), all = secs && (!have || have.secs) ? Math.round(secs + (have?.secs || 0)) : 0;
    if (all > MOST_SECONDS) return fail(`That's ${Math.floor(all / 60)}:${String(all % 60).padStart(2, "0")} of footage. The Lab can cut up to ${MOST_SECONDS / 60} minutes, so leave some out.`);
    let n = files.length, from = 0, began = 0;
    const id = await sendRoomClips(files, "LAB room " + postId, have?.id || "", (sent, total, i, of) => {
      part = sent / Math.max(1, total); if (!began) { began = Date.now(); from = sent; }
      const t = (Date.now() - began) / 1000, speed = (sent - from) / Math.max(1, t);
      put(postId, { text: `${of > 1 ? `Clip ${i} of ${of}` : "Uploading"}${t > 8 && speed ? ", " + left((total - sent) / speed) : ""}`, part, wrong: "" });
    }, () => put(postId, { text: "Connection lost. It carries on by itself", part, wrong: "" }),
      async up => { n = (await call<{ n: number }>("room-cut", { action: "clips", postId, videoId: up.id, title, paths: up.paths })).n; });
    if (!await done({ id, n, ...(all ? { secs: all } : {}) })) return fail("Your clips are up, but this didn't save. Pick them again.");
    fresh.add(postId); put(postId, null);
  } catch (e) { const says = (e as Error)?.message || ""; fail(/^Sign in/.test(says) ? "Sign in again, then pick the same clips. It carries on." : /can have up to|being cut|was deleted/.test(says) ? says : "The upload stopped. Pick the same clips again and it carries on."); }
  finally { rest(); }
}

/** The finished song on its way up. `done` puts it on the video. */
export async function sendSong(key: string, song: File, done: (s: Partial<Song>) => Promise<boolean>) {
  const last = now.get(key); if (last && !last.wrong) return;
  const fail = (wrong: string) => put(key, { text: "", part: 0, wrong });
  if (!isSong(song)) return fail("Use an mp3, m4a, wav or aac file.");
  put(key, { text: "Uploading", part: 0, wrong: "" }); const rest = keepAwake(); let part = 0;
  try {
    const secs = Math.round(await songSeconds(song)); if (secs > 600) return fail("That's longer than 10 minutes. Pick the finished song.");
    const path = await sendRoomSong(song, "LAB room song " + key, (sent, total) => put(key, { text: "Uploading", part: part = sent / Math.max(1, total), wrong: "" }), () => put(key, { text: "Connection lost. It carries on by itself", part, wrong: "" }));
    if (!await done({ path, name: song.name.slice(0, 200), secs: secs || undefined })) return fail("Your song is up, but this didn't save. Pick it again.");
    put(key, null);
  } catch (e) { fail(/^Sign in/.test((e as Error)?.message || "") ? "Sign in again, then pick the song." : "The upload stopped. Pick the same song again and it carries on."); }
  finally { rest(); }
}

export type Cut = { index: number; name: string; about: string; state: "none" | "working" | "done" | "failed"; says: string; url: string; at: string; note: string; missing: string;
  /** Missing until the newer room-cut is deployed. */ checks?: Check[]; unseen?: string[]; rows?: { part: string; seconds: number; why: string }[];
  /** When the Director decided this cut. `at` is when its video was made, which is later again after he takes an effect off. */ asked?: string; touches?: Placed[];
  /** Yap: what the Director would call it, the words said in it, and whether making it costs nothing. */ named?: string; text?: string; free?: boolean };
/** A short Reel the Director found inside a yap. */
export type Reel = { index: number; name: string; why: string; seconds: number };
export type Check = { says: string; part: string; ask: string };
/** Every cut of a video, and the Reels found in a yap. The ways to cut a Cinematic, or the two videos a song gets. */
export type Another = { style: string; of: 0 | 1; name: string };
export const watchCuts = (postId: string, videoId: string, kinds: { name: string; about: string }[] = CUTS) => call<{ cuts: (Cut & { name?: string })[]; reels?: Reel[]; spare?: boolean[]; another?: Another | null }>("room-cut", { action: "status", postId, videoId }).then(r => ({ reels: r.reels || [], spare: r.spare || [], another: r.another || null,
  // A song shows the other style he asked for next to its two videos.
  cuts: [...kinds, ...(r.another && kinds === VIDEOS2 && r.cuts?.[2] && r.cuts[2].state !== "none" ? [{ name: r.another.name, about: "The other style you asked for." }] : [])].map((c, i): Cut => ({ says: "", url: "", at: "", note: "", missing: "", state: "none", ...(r.cuts?.[i] ? { ...r.cuts[i], named: r.cuts[i].name } : {}), index: i, name: c.name, about: c.about })) }));
export const cutStatus = (postId: string, videoId: string) => watchCuts(postId, videoId).then(r => r.cuts);
/** Paid, about `CUT_CENTS` each. From a tap, or from `cutNow` once his clips are in, always with the price shown first. No `cut`: a song's videos that aren't made yet, or a Cinematic's first cut. */
export const startCut = (postId: string, videoId: string, cut?: number, other?: { style: string; of: number }) => call<{ ok: true }>("room-cut", { action: "start", postId, videoId, ...(cut === undefined ? {} : { cut }), ...other });
/** Free: the same cut again, without the sounds and effects he took off. `off` is the whole list, so leaving one out puts it back. */
export const redoCut = (postId: string, videoId: string, cut: number, off: string[]) => call<{ ok: true }>("room-cut", { action: "touches", postId, videoId, cut, off });
export type { Placed };
export { VIDEOS2 };
export const SONG_COST = `About ${SONG_CENTS} cents`;
export const costOf = (n: number) => `About ${CUT_CENTS * n} cents`;
