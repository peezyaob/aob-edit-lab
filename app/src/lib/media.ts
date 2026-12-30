// Files added to an edit (music, voiceover, photos, clips, .cube color files). They stay in this browser's own
// storage (IndexedDB) and are never uploaded; the draft only holds their ids.
import { LUT_MAX, parseCube } from "./color.ts";
export type Asset = { id: string; name: string; type: string; blob: Blob; seconds: number; at: number };
const DB = "studio-media", STORE = "files";
function open(): Promise<IDBDatabase> {
  return new Promise((ok, no) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "id" });
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
}
async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((ok, no) => {
      const tx = db.transaction(STORE, mode), r = fn(tx.objectStore(STORE));
      tx.oncomplete = () => ok(r.result); tx.onerror = tx.onabort = () => no(tx.error || r.error);
    });
  } finally { db.close(); }
}
/** A file added on this device, or one of the 50 sound effects ("sfx:<id>"), which are made again each time and so can't go missing. */
export async function getAsset(id: string): Promise<Asset | undefined> {
  if (!id.startsWith("sfx:")) return run<Asset | undefined>("readonly", s => s.get(id));
  const { soundFx, wav } = await import("./soundfx.ts"), f = soundFx(id);
  return f && { id, name: f.name, type: "audio/wav", blob: wav(f), seconds: f.secs, at: 0 };
}
export const listAssets = () => run<Asset[]>("readonly", s => s.getAll()).then(a => a.sort((x, y) => y.at - x.at));
export const dropAsset = (id: string) => run("readwrite", s => s.delete(id));

export const CUBE = "application/x-cube";
/** Checks a .cube color file, then keeps it on this device like any other added file. */
export async function keepCube(file: File): Promise<Asset> {
  if (file.size > LUT_MAX) throw new Error("That file is too big to be a .cube LUT.");
  const c = parseCube(await file.text()); if ("error" in c) throw new Error(c.error);
  return keep({ id: crypto.randomUUID(), name: file.name, type: CUBE, blob: new Blob([file], { type: CUBE }), seconds: 0, at: Date.now() });
}
async function keep(a: Asset) { try { await run("readwrite", s => s.put(a)); } catch { throw new Error("There isn't enough free storage in this browser to keep that file."); } return a; }
export type Want = "sound" | "picture";
export const accepts = (want: Want) => want === "sound" ? "audio/*,video/mp4,.m4a,.mp3,.wav" : "image/*,video/*";
/** Reads a picked file's length, then keeps a copy on this device. */
export async function keepFile(file: File, want: Want): Promise<Asset> {
  const image = file.type.startsWith("image/");
  if (want === "sound" ? image : !image && !file.type.startsWith("video/")) throw new Error(want === "sound" ? "Pick a sound file." : "Pick a photo or a video.");
  if (file.size > 500e6) throw new Error("That file is over 500 MB. Trim it first.");
  const seconds = image ? 0 : await length(file, want === "sound");
  if (!image && !(seconds > 0)) throw new Error("This device can't read that file. Try an MP3, M4A, MP4 or MOV.");
  return keep({ id: crypto.randomUUID(), name: file.name, type: file.type, blob: file, seconds, at: Date.now() });
}
/** Finds a file that went missing: keeps the picked one if it is as long as the edit says (`seconds`, null when it doesn't). */
export async function findAgain(file: File, kind: Want | "lut", seconds: number | null): Promise<Asset> {
  if (kind === "lut") return keepCube(file);
  const a = await keepFile(file, kind);
  if (seconds !== null && Math.abs(a.seconds - seconds) > 0.5) { await dropAsset(a.id).catch(() => {}); throw new Error(`That isn't the same file: it is ${a.seconds.toFixed(1)} s, and the edit used one of ${seconds.toFixed(1)} s.`); }
  return a;
}
function length(file: Blob, sound: boolean): Promise<number> {
  return new Promise(ok => {
    const el = document.createElement(sound ? "audio" : "video"), url = URL.createObjectURL(file);
    const end = (n: number) => { clearTimeout(wait); URL.revokeObjectURL(url); ok(Number.isFinite(n) ? n : 0); };
    const wait = setTimeout(() => end(0), 15000);
    el.preload = "metadata"; el.onerror = () => end(0);
    el.onloadedmetadata = () => {
      if (!sound && !(el as HTMLVideoElement).videoWidth) return end(0); // sound only: this browser can't show the picture
      if (Number.isFinite(el.duration)) return end(el.duration);
      el.ondurationchange = () => { if (Number.isFinite(el.duration)) end(el.duration); }; el.currentTime = 1e7; // recordings with no length in the header
    };
    el.src = url;
  });
}
