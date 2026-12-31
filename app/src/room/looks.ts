import { addDoc, changeDoc, deleteDoc, loadCollection, loadDoc, restoreDoc, updateOrSet, type Doc } from "../lib/studioDocs";
import { pack, unpack, type Side, type Table } from "./color";

// His own looks (Peezy, 2026-12-30). `room_looks` is the light list; `room_luts` holds each one's color table under the same id.
// The document `camera` in `room_looks` says what he films in. DJI's own file stays in the database, never in this public repo.
const HOME = "room_looks", TABLES = "room_luts", CAMERA = "camera";
export type From = "file" | "mix" | "copy" | "manual";
export type OwnLook = { id: string; name: string; from: From; log: boolean; createdAt: string };
/** `lut` is the id of the table that turns D-Log M into normal color, or "" while it's missing. */
export type Camera = { profile: "dlogm" | "normal"; lut: string; name: string };
const s = (x: unknown) => typeof x === "string" ? x : "";
const cameraOf = (d?: Record<string, unknown> | null): Camera => ({ profile: d?.profile === "normal" ? "normal" : "dlogm", lut: s(d?.lut), name: s(d?.name) });
const read = (d: Doc): OwnLook => ({ id: d.id, name: s(d.name) || "My look", from: ["mix", "copy", "manual"].includes(s(d.from)) ? d.from as From : "file", log: d.log === true, createdAt: s(d.createdAt) });

export async function loadLooks(): Promise<{ camera: Camera; looks: OwnLook[] }> {
  const l = await loadCollection(HOME);
  return { camera: cameraOf(l.find(d => d.id === CAMERA)), looks: l.filter(d => d.id !== CAMERA).map(read).sort((a, b) => b.createdAt.localeCompare(a.createdAt)) };
}
const seen = new Map<string, Table>();
export async function tableOf(id: string): Promise<Table> {
  const have = seen.get(id); if (have) return have;
  const t = unpack((await loadDoc(TABLES, id))?.data); if (!t) throw new Error("gone"); seen.set(id, t); return t;
}
/** The table goes in first, so a look on the list always has one. */
export async function keepLook(name: string, from: From, look: Side): Promise<OwnLook> {
  const at = new Date().toISOString(), id = await addDoc(TABLES, { data: pack(look.table), createdAt: at }), data = { name: name.trim().slice(0, 60) || "My look", from, log: look.log, createdAt: at, updatedAt: at };
  await updateOrSet(HOME, id, data); seen.set(id, look.table); return read({ ...data, id });
}
export async function changeLook(id: string, change: Partial<Pick<OwnLook, "name" | "log">>) {
  await changeDoc(HOME, id, d => { if (!d) throw new Error("gone"); return { ...change, updatedAt: new Date().toISOString() }; });
}
/** Off the list first. Its table stays, so Undo and videos already cut with it lose nothing. */
export async function dropLook(l: OwnLook) { const data = await deleteDoc(HOME, l as unknown as Doc); return () => restoreDoc(HOME, l.id, data); }
export async function setCamera(change: Partial<Camera>): Promise<Camera> { return cameraOf(await changeDoc(HOME, CAMERA, () => ({ ...change, updatedAt: new Date().toISOString() }))); }
export async function setConversion(name: string, table: Table): Promise<Camera> {
  const id = await addDoc(TABLES, { data: pack(table), createdAt: new Date().toISOString() }); seen.set(id, table); return setCamera({ profile: "dlogm", lut: id, name: name.slice(0, 80) });
}

