// Files added to an edit (music, voiceover, photos, B-roll). They stay in this browser's own
// storage (IndexedDB) and are never uploaded; the draft only holds their ids.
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
export const getAsset = (id: string) => run<Asset | undefined>("readonly", s => s.get(id));
export const listAssets = () => run<Asset[]>("readonly", s => s.getAll()).then(a => a.sort((x, y) => y.at - x.at));
export const dropAsset = (id: string) => run("readwrite", s => s.delete(id));

export type Want = "sound" | "picture";
export const accepts = (want: Want) => want === "sound" ? "audio/*,video/mp4,.m4a,.mp3,.wav" : "image/*,video/*";
/** Reads a picked file's length, then keeps a copy on this phone. */
export async function keepFile(file: File, want: Want): Promise<Asset> {
  const image = file.type.startsWith("image/");
  if (want === "sound" ? image : !image && !file.type.startsWith("video/")) throw new Error(want === "sound" ? "Pick a sound file." : "Pick a photo or a video.");
  if (file.size > 500e6) throw new Error("That file is over 500 MB. Trim it on your phone first.");
  const seconds = image ? 0 : await length(file, want === "sound");
  if (!image && !(seconds > 0)) throw new Error("This phone can't read that file. Try an MP3, M4A, MP4 or MOV.");
  const a: Asset = { id: crypto.randomUUID(), name: file.name, type: file.type, blob: file, seconds, at: Date.now() };
  try { await run("readwrite", s => s.put(a)); } catch { throw new Error("There isn't enough free storage in this browser to keep that file."); }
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
