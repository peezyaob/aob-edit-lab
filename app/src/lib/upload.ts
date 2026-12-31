import * as tus from "tus-js-client";
import { catalog } from "./catalog";
import { sb, SUPABASE_URL } from "./supabase";
import { clipOrder as sortClips, uploadOrder } from "./clipOrder";
import { HOURS_KEPT, PREFIX, unfinishedOrder, uploadKey } from "./uploadResume";

// Upload in the Studio (owner, 2026-12-19). A line-by-line port of the classic page's upload:
// window.labUpload / window.labUploadClips (RPCs + resumable upload), upDirect (find or make
// the video card), sendClip (save `upload`) and runDirectorForVideo (stills -> AI Director ->
// save the plan). Same RPCs, same storage paths, same lab_docs fields, same values.

const PUBLISHABLE_KEY = "sb_publishable_tGbBBwoJP7R2zR5F5j1nbQ_kubt4Emk";

type Doc = Record<string, any>;
export type Progress = (text: string) => void;

const extOf = (f: File) => ((/\.([A-Za-z0-9]+)$/.exec(f.name || "") || [])[1] || (/quicktime/.test(f.type || "") ? "mov" : "mp4")).toLowerCase();
export const isClip = (f: File) => /^video\//.test(f.type || "video/") || /\.(mov|mp4|m4v)$/i.test(f.name || "");
export const clipOrder = (list: FileList | File[], most?: number) => sortClips<File>(list, most);
export const clipName = (files: File[]) => files.length > 1 ? `${files.length} clips: ${files[0].name || ""}` : String(files[0]?.name || "");
const clipSize = (files: File[]) => files.reduce((t, f) => t + (Number(f.size) || 0), 0);
export const titleFromFile = (f: File) => String(f.name || "").replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").slice(0, 90);
export const mb = (n: number) => (n / 1048576).toFixed(n > 10485760 ? 0 : 1) + " MB";
const norm = (s: unknown) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const newCode = () => { const a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; let o = ""; for (let i = 0; i < 4; i++) o += a.charAt(Math.floor(Math.random() * a.length)); return o; };
const newId = () => { const a = "abcdefghijklmnopqrstuvwxyz0123456789"; let o = ""; for (let i = 0; i < 16; i++) o += a.charAt(Math.floor(Math.random() * a.length)); return o; };

// --- lab_docs, written the way the classic page's db.doc().update / collection().add write ---
async function readDoc(collection: string, id: string): Promise<Doc> {
  const { data, error } = await sb.from("lab_docs").select("data").eq("collection", collection).eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("That record no longer exists.");
  return (data.data || {}) as Doc;
}
async function putDoc(collection: string, id: string, data: Doc) {
  const { error } = await sb.from("lab_docs").upsert({ collection, id, data }, { onConflict: "collection,id" });
  if (error) throw error;
}
async function updateDoc(collection: string, id: string, patch: Doc) {
  const cur = await readDoc(collection, id);
  const next = { ...cur, ...patch };
  await putDoc(collection, id, next);
  return next;
}
async function listDocs(collection: string): Promise<Doc[]> {
  const out: Doc[] = [];
  let after: string | undefined;
  for (;;) {
    let q = sb.from("lab_docs").select("id,data").eq("collection", collection).order("id", { ascending: true }).limit(1000);
    if (after !== undefined) q = q.gt("id", after);
    const { data, error } = await q;
    if (error) throw error;
    if (!data?.length) break;
    for (const r of data) out.push({ ...(r.data || {}), id: r.id });
    if (data.length < 1000) break;
    after = data[data.length - 1].id;
  }
  return out;
}

// --- Scripts, for "Which script is this?" ---
export type Script = { id: string; title?: string; status?: string; kind?: string; job?: string; topic?: string; [k: string]: any };
export async function loadScripts(): Promise<Script[]> {
  const all = (await listDocs("scripts")) as Script[];
  return all.filter((x) => x.status !== "skipped")
    .sort((a, b) => String(b.updatedAt || b.createdAt || "").localeCompare(String(a.updatedAt || a.createdAt || ""))).slice(0, 80);
}
// Same text the classic page sends as `script` (scriptText + closerLines).
function scriptText(sc: Script): string[] {
  const out: string[] = [];
  const hs = (Array.isArray(sc.hooks) ? sc.hooks : []).filter((x: any) => x && x.text);
  if (hs.length && sc.hookPick === "all") hs.forEach((x: any, i: number) => out.push(`Hook ${i + 1}: ${String(x.text)}`));
  else if (hs.length && hs[Number(sc.hookPick)]) out.push(String(hs[Number(sc.hookPick)].text));
  else if (sc.hook) out.push(String(sc.hook));
  (Array.isArray(sc.body) ? sc.body : []).forEach((p: any) => out.push(String(p)));
  if (sc.cta) out.push(String(sc.cta));
  const c = sc.closer;
  if (c && typeof c === "object") {
    if (c.opinion) out.push("[End on your opinion, in your own words] " + String(c.opinion));
    if (c.part2) out.push("[Name part 2] " + String(c.part2));
  }
  return out;
}

// --- Resumable upload: window.labUpload / window.labUploadClips ---
async function token(): Promise<string> {
  const { data, error } = await sb.auth.getSession();
  const t = data.session?.access_token;
  // No answer while renewing the sign-in is a lost connection, not a sign-out.
  if (!t) throw error?.name === "AuthRetryableFetchError" ? error : new Error(SIGNED_OUT);
  return t;
}
const SIGNED_OUT = "Sign in again, then retry.";
const videoType = (f: File) => f.type || (extOf(f) === "mov" ? "video/quicktime" : "video/mp4");
// Picks up where it stopped (Dec 2026): tus saves the upload address in this browser under the storage
// path, and every request asks for the current sign-in, so a long upload outlives the one-hour token.
// Supabase's own address for files is the faster way in for big ones. If this device can't reach it, the usual address does the same job.
const USUAL = SUPABASE_URL + "/storage/v1/upload/resumable", QUICK = USUAL.replace(".supabase.co/", ".storage.supabase.co/");
let way: Promise<string> | undefined;
const wayIn = () => way ||= fetch(QUICK, { method: "OPTIONS", signal: AbortSignal.timeout(4000) }).then(r => r.ok ? QUICK : USUAL, () => { way = undefined; return USUAL; });
// One go at it. A phone can leave a request hanging after the screen was locked, so 90 seconds on screen without a byte ends the go.
function tusOnce(endpoint: string, file: File, objectName: string, contentType: string, onBytes: (sent: number) => void, onKept: () => void) {
  return new Promise<void>((resolve, reject) => {
    let moved = Date.now(), tick = moved;
    const watch = window.setInterval(() => {
      const t = Date.now();
      if (t - tick > 15000 || !reachable()) moved = t; // the phone was asleep, or is away
      tick = t;
      if (t - moved > 90000) { clearInterval(watch); void up.abort().catch(() => undefined); reject(new Stalled("The connection stopped answering.")); }
    }, 5000);
    const up = new tus.Upload(file, {
      endpoint,
      retryDelays: [0, 3000, 5000, 10000, 20000],
      headers: { apikey: PUBLISHABLE_KEY, "x-upsert": "false" },
      onBeforeRequest: async (req) => { req.setHeader("authorization", "Bearer " + await token()); },
      fingerprint: () => Promise.resolve(objectName),
      uploadDataDuringCreation: true, removeFingerprintOnSuccess: true, chunkSize: 6 * 1024 * 1024,
      metadata: { bucketName: "reels", objectName, contentType, cacheControl: "3600" },
      onChunkComplete: onKept,
      onProgress: (sent) => { moved = Date.now(); onBytes(sent); },
      onError: (e) => { clearInterval(watch); reject(e); }, onSuccess: () => { clearInterval(watch); resolve(); },
    });
    up.findPreviousUploads().then((prev) => { if (prev[0]) up.resumeFromPreviousUpload(prev[0]); up.start(); }).catch((e) => { clearInterval(watch); reject(e); });
  });
}
class Stalled extends Error {}
const reachable = () => document.visibilityState === "visible" && navigator.onLine !== false;
const whenReachable = () => new Promise<void>((resolve) => {
  const t = window.setInterval(() => { if (reachable()) { clearInterval(t); resolve(); } }, 1500);
});
/** A lost connection or a busy server. A refusal, a sign-out or a file the phone no longer gives us is not. */
function lost(e: any): boolean {
  if (e instanceof Stalled) return true;
  if (!e?.originalRequest || String(e.causingError?.message || "") === SIGNED_OUT) return false;
  const status = e.originalResponse?.getStatus() || 0;
  return !status || status >= 500;
}
// Carries on by itself after a lost connection or a locked phone. It gives up after four goes in a row that saved nothing.
async function tusPut(file: File, objectName: string, contentType: string, onBytes: (sent: number) => void, onLost: () => void) {
  for (let empty = 0; ;) {
    try { return await tusOnce(await wayIn(), file, objectName, contentType, onBytes, () => { empty = 0; }); }
    catch (e) { if (!lost(e) || ++empty >= 4) throw e; onLost(); await whenReachable(); }
  }
}

/** The same clips in the order of the unfinished upload they belong to, or null. */
export function unfinished(files: File[], song?: File | null, finish = finishOf(files, !!song)): File[] | null {
  const saved: { key: string; at: number }[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) { const key = localStorage.key(i) || ""; if (key.startsWith(PREFIX)) saved.push({ key, at: Number(JSON.parse(localStorage.getItem(key) || "null")?.at) || 0 }); }
  } catch { return null; }
  const all = unfinishedOrder(song ? [...files, song] : files, finish, saved, Date.now());
  if (!all || (song && all[all.length - 1] !== song)) return null;
  return song ? all.slice(0, -1) : all;
}
const finishOf = (files: File[], song: boolean) => song ? "lab_finish_music_upload" : files.length === 1 ? "lab_finish_upload" : "lab_finish_upload_parts";

// Sends a few files at a time, then runs the finish step. The upload's id, paths and how many files are
// done stay in this browser, so trying again with the same files for the same card continues that upload.
// Supabase drops an unfinished upload after 24 hours, so an older one starts over.
const AT_ONCE = 3; // a phone sends three clips side by side sooner than one after the other
type OnProg = (a: number, b: number, i: number, n: number) => void;
async function sendAll(files: File[], types: string[], note: string, begin: () => Promise<{ id: string; paths: string[] }>, finish: string, onProg: OnProg, onLost: () => void,
  commit?: (up: { id: string; paths: string[] }) => Promise<unknown>) {
  const key = uploadKey(finish, note, files);
  // `done` was a count while clips went up one at a time. Now it is which ones are up.
  let up: { id: string; paths: string[]; done: number | number[]; at: number } | null = null;
  try { up = JSON.parse(localStorage.getItem(key) || "null"); } catch { /* start over */ }
  if (!up || Date.now() - up.at > HOURS_KEPT * 3600000) up = { ...(await begin()), done: [], at: Date.now() };
  const save = () => { try { localStorage.setItem(key, JSON.stringify(up)); } catch { /* private tab: no resume */ } };
  save();
  const total = clipSize(files), kept = up, done = new Set(Array.isArray(up.done) ? up.done : Array.from({ length: up.done }, (_, i) => i));
  const sent = files.map((f, i) => done.has(i) ? f.size : 0), left = files.map((_, i) => i).filter(i => !done.has(i));
  const tell = () => onProg(sent.reduce((a, b) => a + b, 0), total, Math.min(files.length, done.size + 1), files.length);
  let wrong: unknown;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    // One that fails stops new ones, but what is on its way still finishes, so nothing sends the same clip twice.
    for (let i = left.shift(); i !== undefined && !wrong; i = left.shift()) {
      const n = i;
      try { await tusPut(files[n], kept.paths[n], types[n], b => { sent[n] = b; tell(); }, onLost); done.add(n); sent[n] = files[n].size; kept.done = [...done]; save(); tell(); }
      catch (e) { wrong ||= e || new Error("The upload stopped."); }
    }
  }));
  if (wrong) throw wrong;
  if (commit) { await commit(up); localStorage.removeItem(key); return { id: up.id, bytes: total }; }
  const r = await sb.rpc(finish, { p_id: up.id });
  // P0001 is the database saying this upload can't be finished. Forget it so the next try starts clean.
  if (!r.error || r.error.code === "P0001") localStorage.removeItem(key);
  if (r.error) throw r.error;
  return { id: up.id, bytes: Number(r.data) || total };
}

export const songExt = (f: File) => ((/\.([A-Za-z0-9]+)$/.exec(f.name || "") || [])[1] || (/wav/.test(f.type || "") ? "wav" : /aac/.test(f.type || "") ? "aac" : /mp4|m4a/.test(f.type || "") ? "m4a" : "mp3")).toLowerCase();
export const isSong = (f: File) => ["mp3", "m4a", "wav", "aac"].includes(songExt(f));
const songType = (f: File) => f.type || ({ mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", aac: "audio/aac" } as Record<string, string>)[songExt(f)];

// Music video (owner, 2026-12-19): the song and 1 to 10 clips. The worker lines the clips up with
// the song by their sound and saves the cut, with the song as its sound, as the video's source.
async function sendMusic(files: File[], song: File, title: string, note: string, onProg: OnProg, onLost: () => void) {
  return sendAll([...files, song], [...files.map(videoType), songType(song)], note, async () => {
    const r = await sb.rpc("lab_new_music_upload", { p_title: title, p_exts: files.map(extOf), p_song_ext: songExt(song), p_note: note });
    if (r.error) throw r.error;
    const row = Array.isArray(r.data) ? r.data[0] : r.data;
    if (!row?.id || !Array.isArray(row.parts) || row.parts.length !== files.length || !row.song) throw new Error("Could not start the upload.");
    return { id: String(row.id), paths: [...row.parts, row.song] };
  }, finishOf(files, true), onProg, onLost);
}

export const songSeconds = (f: File) => new Promise<number>((resolve) => {
  const a = document.createElement("audio"), url = URL.createObjectURL(f);
  const end = (n: number) => { URL.revokeObjectURL(url); resolve(n); };
  a.preload = "metadata"; a.onloadedmetadata = () => end(isFinite(a.duration) ? a.duration : 0); a.onerror = () => end(0);
  setTimeout(() => end(0), 8000); a.src = url;
});

async function sendFiles(files: File[], title: string, note: string, onProg: OnProg, onLost: () => void) {
  const one = files.length === 1;
  return sendAll(files, files.map(videoType), note, async () => {
    const r = one ? await sb.rpc("lab_new_upload", { p_title: title, p_ext: extOf(files[0]), p_note: note })
      : await sb.rpc("lab_new_upload_parts", { p_title: title, p_exts: files.map(extOf), p_note: note });
    if (r.error) throw r.error;
    const row = Array.isArray(r.data) ? r.data[0] : r.data;
    const paths: string[] = one ? [row?.path] : row?.parts;
    if (!row?.id || !Array.isArray(paths) || paths.length !== files.length) throw new Error("Could not start the upload.");
    return { id: String(row.id), paths };
  }, finishOf(files, false), onProg, onLost);
}

/** The new Lab's raw clips: no card in the current Lab and no old Director. `videoId` is empty for the first ones and names the video when he adds more.
 * They go straight to storage, and `save` puts them on the video once every one is up, so a stopped upload never harms what is already there. */
export async function sendRoomClips(picked: File[], note: string, videoId: string, onProg: OnProg, onLost: () => void, save: (up: { id: string; paths: string[] }) => Promise<unknown>): Promise<string> {
  const finish = "room_clips" + videoId, files = unfinished(picked, null, finish) || picked;
  return (await sendAll(files, files.map(videoType), note, async () => { const id = videoId || crypto.randomUUID(); return { id, paths: files.map(f => `incoming/${id}/part-${newId()}.${extOf(f)}`) }; }, finish, onProg, onLost, save)).id;
}
/** New Lab music videos: the finished song, in a folder of its own. `room-cut` puts it on the video when its cut starts. */
export async function sendRoomSong(song: File, note: string, onProg: OnProg, onLost: () => void): Promise<string> {
  let path = "";
  await sendAll([song], [songType(song)], note, async () => { const id = crypto.randomUUID(); return { id, paths: [`incoming/${id}/song-${newId()}.${songExt(song)}`] }; }, "room_song", onProg, onLost, async up => { path = up.paths[0]; });
  return path;
}
/** What a file picker asks for. With `video/*` an iPhone makes a smaller copy of every clip first, which takes minutes and flattens D-Log M. Naming the formats gives the clip as it was filmed. */
export const VIDEOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) ? "video/quicktime,video/mp4,video/hevc,.mov,.mp4,.m4v" : "video/*,.mov,.mp4,.m4v";
/** How long the clips are together, in seconds. 0 when this browser can't tell. */
export async function lengthOf(files: File[]): Promise<number> {
  let all = 0;
  for (const f of files) {
    const n = await new Promise<number>(done => { const v = document.createElement("video"), url = URL.createObjectURL(f), end = (n: number) => { clearTimeout(t); v.removeAttribute("src"); URL.revokeObjectURL(url); done(n); }, t = setTimeout(() => end(0), 4000); v.preload = "metadata"; v.onloadedmetadata = () => end(isFinite(v.duration) ? v.duration : 0); v.onerror = () => end(0); v.src = url; });
    if (!n) return 0; all += n;
  }
  return all;
}

// --- Stills for the AI Director: grabFrames / grabClipFrames ---
/** `most` is the longest side of each picture. */
export function grabFrames(file: File | string, n: number, most = 560): Promise<{ frames: Blob[]; len: number }> {
  return new Promise((resolve, reject) => {
    const owns = typeof file !== "string", url = owns ? URL.createObjectURL(file) : file, v = document.createElement("video"), out: Blob[] = [], times: number[] = [];
    let done = false, i = 0, tok = 0, wait: number | undefined, started = false;
    v.muted = true; v.defaultMuted = true; v.playsInline = true; v.setAttribute("muted", ""); v.setAttribute("playsinline", ""); v.setAttribute("webkit-playsinline", "");
    v.preload = "auto"; v.crossOrigin = "anonymous";
    v.style.cssText = "position:fixed;left:-10000px;top:0;width:4px;height:4px;opacity:0.01;pointer-events:none";
    const fin = (err?: Error) => {
      if (done) return; done = true; clearTimeout(guard); clearTimeout(cap); clearTimeout(wait);
      const len = isFinite(v.duration) ? v.duration : 0;
      try { v.pause(); } catch { /* */ } try { v.removeAttribute("src"); v.load(); } catch { /* */ } v.remove(); if (owns) URL.revokeObjectURL(url);
      if (err) reject(err);
      else if (!out.length) reject(new Error("The browser opened the clip but could not read any pictures from it. Try an MP4 (H.264) copy."));
      else resolve({ frames: out, len });
    };
    // A saved clip streams from storage (a retry), so a big phone file needs longer per still (2026-12-22:
    // a 308 MB .mov timed out at 30 s). The limit counts time without a new still; the cap is the whole read.
    const remote = !owns, slow = () => fin(new Error("Reading the clip took too long. Keep the Studio open and try again with an MP4 (H.264) copy."));
    let guard = window.setTimeout(slow, remote ? 60000 : 30000);
    const cap = window.setTimeout(slow, remote ? 240000 : 120000);
    const progress = () => { clearTimeout(guard); guard = window.setTimeout(slow, remote ? 60000 : 30000); };
    const shot = (t: number) => {
      if (done || t !== tok) return; tok++; clearTimeout(wait);
      try {
        const w = v.videoWidth, h = v.videoHeight;
        if (w && h) {
          const sc = Math.min(1, most / Math.max(w, h)), c = document.createElement("canvas");
          c.width = Math.round(w * sc); c.height = Math.round(h * sc);
          const ctx = c.getContext("2d"); if (!ctx) throw new Error("no canvas");
          ctx.drawImage(v, 0, 0, c.width, c.height);
          c.toBlob((b) => { if (done) return; if (b) { out.push(b); progress(); } next(); }, "image/jpeg", most > 560 ? 0.9 : 0.72);
          return;
        }
      } catch (e) { fin(new Error("Could not read a picture from the clip: " + String((e as Error)?.message || e).slice(0, 120))); return; }
      next();
    };
    const next = () => {
      if (done) return; if (i >= times.length) { fin(); return; }
      const t = times[i++], my = ++tok; wait = window.setTimeout(() => shot(my), remote ? 20000 : 4000);
      try { v.currentTime = t; } catch (e) { fin(new Error("Could not move through the clip.")); }
    };
    v.addEventListener("seeked", () => {
      const my = tok;
      const rvfc = (v as any).requestVideoFrameCallback;
      if (rvfc) { let fired = false; rvfc.call(v, () => { if (!fired) { fired = true; shot(my); } }); setTimeout(() => { if (!fired) { fired = true; shot(my); } }, 700); }
      else setTimeout(() => shot(my), 160);
    });
    v.addEventListener("error", () => fin(new Error("The browser could not open this video file. Try an MP4 (H.264) export.")));
    const begin = () => {
      if (started) return; const d = isFinite(v.duration) && v.duration > 0 ? v.duration : 0; if (!d) return; started = true;
      for (let k = 0; k < n; k++) times.push(Math.min(d - 0.05, Math.max(0.05, d * (k + 0.5) / n)));
      let p: Promise<void> | undefined; try { p = v.play(); } catch { /* */ }
      if (p?.then) p.then(() => { v.pause(); next(); }, () => next()); else next();
    };
    v.addEventListener("loadedmetadata", () => { if (!(isFinite(v.duration) && v.duration > 0)) { fin(new Error("This video has no readable length. Export it as MP4 (H.264) and try again.")); return; } if (v.readyState >= 2) begin(); });
    v.addEventListener("loadeddata", begin); v.addEventListener("canplay", begin);
    document.body.appendChild(v); v.src = url; try { v.load(); } catch { fin(new Error("The browser could not open this video.")); }
  });
}
async function grabClipFrames(files: File[] | string, n: number) {
  if (typeof files === "string") return grabFrames(files, n);
  if (files.length === 1) return grabFrames(files[0], n);
  const per = Math.max(1, Math.ceil(n / files.length)), all: Blob[] = []; let len = 0;
  for (const f of files) { const r = await grabFrames(f, per); all.push(...r.frames); len += r.len || 0; }
  const k = Math.min(n, all.length), out: Blob[] = [];
  for (let i = 0; i < k; i++) out.push(all[Math.floor(i * all.length / k)]);
  return { frames: out, len };
}
export const toDataUrl = (b: Blob) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result || "")); r.onerror = () => rej(r.error); r.readAsDataURL(b); });

async function directorError(error: any): Promise<Error> {
  const detail = await error?.context?.json?.().catch(() => null);
  return new Error(detail?.error || error?.message || "AI Director request failed.");
}

// --- The whole flow: card -> upload -> AI Director ---
/** What the finished edit should be like. Saved on the card as `editWants`, so a retry asks for the same. Music videos follow their song instead. */
export type Wants = { seconds?: 30 | 60 | 90; framing?: "whole" | "fill"; timeline?: boolean; order?: "mine" };
export type UploadInput = { manualOrder?: boolean; files: File[]; title: string; scriptId?: string; songTitle?: string; lyrics?: string; song?: File | null; wants?: Wants };
export async function uploadAndDirect(input: UploadInput, tell: Progress): Promise<{ videoId: string; analyzed: boolean }> {
  const sorted = uploadOrder(input.files, input);
  // A music video always goes in filming order, so an unfinished one keeps the order it started with.
  const files = (input.song && unfinished(sorted, input.song)) || sorted;
  if (!files.length) throw new Error("Pick your clip first.");
  if (files.some((f) => !isClip(f))) throw new Error(files.length > 1 ? "One of those is not a video file. Pick clips from your device." : "That is not a video file. Pick a clip from your device.");
  const scripts = input.scriptId ? await loadScripts() : [];
  const sc = scripts.find((x) => x.id === input.scriptId) || null;
  let title = input.title.trim() || String(sc?.title || "");
  if (!title) throw new Error("Type what the clip is about first.");
  if (input.song && !isSong(input.song)) throw new Error("The song must be an .mp3, .m4a, .wav or .aac file.");
  const song: Doc = {};
  if (input.songTitle?.trim()) song.songTitle = input.songTitle.trim().slice(0, 90);
  else if (input.song) song.songTitle = titleFromFile(input.song);
  if (input.lyrics?.trim()) song.lyrics = input.lyrics.trim().slice(0, 6000);

  if (!input.song && input.wants) song.editWants = input.wants;

  // upGo + upDirect: reuse the waiting card for this script, or a dropped card with the same title.
  const videos = await listDocs("videos");
  let v: Doc | null = null;
  if (input.scriptId) v = videos.find((x) => !(x.upload && x.upload.done) && String(x.scriptId || "") === String(input.scriptId) && x.stage !== "posted" && x.source !== "personal") || null;
  if (v && !input.title.trim()) title = String(v.title || title);
  if (!v) { const nt = norm(title); v = videos.find((x) => x.stage === "dropped" && !x.engineId && !(x.upload && x.upload.done) && x.source !== "personal" && norm(x.title) === nt) || null; }
  const now = new Date().toISOString();
  if (v) {
    if (Object.keys(song).length) await updateDoc("videos", v.id, song);
    if (input.scriptId && !v.scriptId) { await updateDoc("videos", v.id, { scriptId: input.scriptId }); v.scriptId = input.scriptId; }
  } else {
    const o: Doc = { title: title.slice(0, 90), kind: sc?.kind || "straight", source: "aob", stage: "dropped", turn: "editor", color: "", layout: "full",
      code: newCode(), draftFirst: true, notes: [], scriptId: input.scriptId || "", job: sc?.job || "", topic: sc?.topic || "", createdAt: now, updatedAt: now, ...song };
    const id = newId();
    await putDoc("videos", id, o);
    v = { ...o, id };
  }
  v = { ...v, ...song };
  const videoId = String(v.id);

  // sendClip
  const code = v.code || newCode();
  tell("Starting the upload. Keep this screen open.");
  const clipTitle = String(v.title || clipName(files) || "Clip");
  const progress = (a: number, b: number, i: number, n: number) => {
    const what = input.song && i === n ? "the song" : n > 1 ? `clip ${i} of ${input.song ? n - 1 : n}` : "";
    tell(`Uploading ${what ? what + ": " : ""}${Math.floor(100 * a / Math.max(1, b))}% of ${mb(b)}. Keep this screen open.`);
  };
  const away = () => tell("The connection dropped. The upload carries on by itself when it’s back. Keep this screen open.");
  const r = input.song ? await sendMusic(files, input.song, clipTitle, "LAB " + code, progress, away)
    : await sendFiles(files, clipTitle, "LAB " + code, progress, away);
  const at = new Date().toISOString();
  const name = input.song ? `${files.length > 1 ? files.length + " clips" : "1 clip"} and the song: ${files[0].name || ""}` : clipName(files);
  const size = clipSize(input.song ? [...files, input.song] : files);
  const upload = { id: r.id, name: name.slice(0, 120), size, bytes: r.bytes, at, done: true };
  await updateDoc("videos", videoId, { code, sentAt: at, upload, updatedAt: at });
  tell("Upload complete. The AI Director is looking at your footage. Keep this screen open for about a minute.");
  await updateDoc("videos", videoId, { directorStatus: "analyzing", directorError: "", updatedAt: new Date().toISOString() }).catch(() => undefined);

  const songLength = input.song ? await songSeconds(input.song) : 0;
  return { videoId, analyzed: await direct(videoId, v, files, sc, r.id, String(v.title || clipName(files) || "Untitled video"), tell, songLength) };
}

// runDirectorForVideo: stills -> AI Director -> save the plan on the card. `source` is the picked
// clips, or a private link to the saved upload when retrying.
async function direct(videoId: string, v: Doc, source: File[] | string, sc: Script | null, contentVideoId: string, title: string, tell: Progress, songLength = 0): Promise<boolean> {
  try {
    const shots = await grabClipFrames(source, 6);
    if (!shots.frames.length) throw new Error("This device could not read pictures from the clip.");
    const styles = await listDocs("styles");
    const layWhat = (id: string) => catalog.base.find((b) => b.id === id)?.what || String(styles.find((s) => s.id === id)?.what || "");
    const layouts = catalog.base.map((b) => [b.id, b.name]).concat(styles.map((x) => [x.id, String(x.name || "Saved style")]));
    const frames = await Promise.all(shots.frames.slice(0, 6).map(toDataUrl));
    const { data, error } = await sb.functions.invoke("aob-ai-director", { body: {
      action: "analyze", title, contentVideoId,
      script: sc ? scriptText(sc).join("\n").slice(0, 4500) : "", duration: songLength || shots.len || 0, frames,
      layouts: layouts.map(([id, name]) => ({ id, name, what: layWhat(id) })),
      ...(v.editWants && !songLength ? { wants: v.editWants } : {}),
      effects: catalog.effects, visuals: catalog.visuals,
      styles: styles.map((x) => ({ id: x.id, name: x.name, what: x.what, film: x.film, rules: x.rules })),
    } });
    if (error) throw await directorError(error);
    if (!data?.ok) throw new Error(data?.error || "AI Director could not finish.");
    const first = data.defaultTreatment;
    await updateDoc("videos", videoId, { directorPlan: data.directorPlan, suggest: data.suggest, directorStatus: "ready", directorError: "",
      layout: first.styleId, color: first.color, hookFx: first.hookFx || "", visuals: first.visuals || [], updatedAt: new Date().toISOString() });
    tell(songLength ? "The AI Director picked the best version and two alternatives. First the worker lines your clips up with the song, then they render." : "The AI Director picked the best version and two different alternatives. They're rendering now.");
    return true;
  } catch (e) {
    const msg = String((e as Error)?.message || "").slice(0, 180);
    await updateDoc("videos", videoId, { directorStatus: "needs_retry", directorError: msg, updatedAt: new Date().toISOString() }).catch(() => undefined);
    tell(`Your clip is saved. The AI Director couldn't finish: ${msg} Tap Try again; it uses the saved clip.`);
    return false;
  }
}

// directorRetryBox: run the AI Director again on the saved upload, without uploading again.
export async function retryDirector(videoId: string, tell: Progress): Promise<boolean> {
  const v: Doc = { ...(await readDoc("videos", videoId)), id: videoId };
  if (!v.upload?.id) throw new Error("The saved upload reference is missing. Upload the clip again to restore it.");
  await updateDoc("videos", videoId, { directorStatus: "analyzing", directorError: "", updatedAt: new Date().toISOString() });
  tell("Opening your saved clip for the AI Director…");
  const { data, error } = await sb.functions.invoke("aob-ai-director", { body: { action: "source-url", contentVideoId: v.upload.id } });
  if (error || !data?.ok || !data.sourceUrl) {
    const msg = error ? (await directorError(error)).message : String(data?.error || "Could not open saved upload.");
    await updateDoc("videos", videoId, { directorStatus: "needs_retry", directorError: msg.slice(0, 180), updatedAt: new Date().toISOString() });
    throw new Error(msg);
  }
  const sc = v.scriptId ? (await loadScripts()).find((x) => x.id === v.scriptId) || null : null;
  tell("Looking at the saved clip. Keep the Studio open.");
  return direct(videoId, v, data.sourceUrl, sc, String(v.upload.id), String(v.title || v.upload.name || "Untitled video"), tell);
}
