import { editHookIndex, editPatch, editStart, hookList, type Script, type SceneNote } from "./scriptModel.ts";
import { allLines, settle, splitCta, NOTE_KEYS, type Line, type Shot } from "./scenes.ts";

// Script Studio's edits as one small patch: only the fields that changed. Spoken words go through the
// classic editPatch (recheck: true); everything else is a plan or a note and never asks for a recheck.

export type PlainKey = "title" | "onScreenHook" | "cover" | "caption" | "setup" | "filming" | "keyFacts" | "delivery" | "stressWords" | "targetSec"
  | "cameraAngles" | "props" | "wardrobe" | "lighting" | "graphics" | "interrupts" | "editNotes";
export const PLAIN: PlainKey[] = ["title", "onScreenHook", "cover", "caption", "setup", "filming", "keyFacts", "delivery", "stressWords", "targetSec",
  "cameraAngles", "props", "wardrobe", "lighting", "graphics", "interrupts", "editNotes"];
export type Edits = Partial<Record<PlainKey | "body" | "cta", string>> & { hooks?: string[]; shots?: Shot[]; sceneNotes?: SceneNote[];
  /** The lines as they read when `sceneNotes` was last typed in, unsaved words included. Never saved to the script. */
  sceneLines?: Line[] };
export type EditKey = keyof Edits;
/** Saved values as they were when typing started, so a save can tell when someone else changed the same field. */
export type Base = Record<string, unknown>;
export const NEEDS = "A script needs a hook and at least one line.";

const textOf = (v: unknown, sep = "\n") => Array.isArray(v) ? v.map(String).join(sep) : v == null || typeof v === "object" ? "" : String(v);
export const plainStart = (s: Script, k: PlainKey) => textOf(s[k], k === "stressWords" ? ", " : "\n");
export function wordsStart(s: Script) {
  const hs = hookList(s), { body, cta } = splitCta(s);
  return { hooks: hs.length ? hs.map(h => String(h.text)) : [editStart(s).hook], body: body.join("\n\n"), cta };
}
const join = (body: string, cta: string) => [body.trim(), cta.trim()].filter(Boolean).join("\n\n");
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

const trimEnd = (l: string[]) => { const o = l.slice(); while (o.length && !o[o.length - 1]) o.pop(); return o; };

/** The words part. Text that did change is saved exactly as the classic edit saves it; hooks or lines that did not are left out. */
function wordsPatch(s: Script, e: Edits): Record<string, unknown> | null | "bad" {
  if (!e.hooks && e.body == null && e.cta == null) return null;
  const was = wordsStart(s), hooks = trimEnd((e.hooks || was.hooks).map(h => h.trim())), at = editHookIndex(s);
  // A pick can point past the list after a rewrite with fewer hooks. The first hook is the one being edited then.
  const cur = was.hooks[at] == null ? 0 : at;
  const text = join(e.body ?? was.body, e.cta ?? was.cta), start = join(was.body, was.cta);
  const parts = (t: string) => t.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
  const newHooks = !same(hooks, trimEnd(was.hooks.map(h => h.trim()))), newText = !same(parts(text), parts(start));
  if (!newHooks && !newText) return null;
  const full = editPatch(s, hooks[cur] || "", text);
  if (!full) return "bad";
  if (!newText) { delete full.body; delete full.cta; }
  if (!newHooks) { delete full.hook; delete full.hooks; return full; }
  if (hooks[cur] === (was.hooks[cur] || "").trim()) delete full.hook;
  const had = hookList(s), kept = hooks.map((text, i) => ({ text, i })).filter(h => h.text);
  if (had.length || kept.length > 1) {
    full.hooks = kept.map(h => ({ ...(had[h.i] || {}), text: h.text }));
    // hookPick counts places in the list, so it moves when an earlier hook is taken out.
    const pick = s.hookPick === "all" ? (kept.length > 1 ? "all" : "0") : s.hookPick == null || (cur !== at && kept.length <= at) ? s.hookPick : String(Math.max(0, kept.findIndex(h => h.i === cur)));
    if (!same(pick, s.hookPick) && s.hookPick != null && String(pick) !== String(s.hookPick)) full.hookPick = pick;
  }
  return full;
}

/** The lines the current scene notes were written against. */
export const linesOfNotes = (s: Script, e: Edits) => (e.sceneNotes && e.sceneLines) || allLines(s);

/** Everything typed so far as one patch, or an error to show. An empty patch means nothing changed. */
export function formPatch(s: Script, e: Edits, now = new Date().toISOString()): { patch: Record<string, unknown>; spoken: boolean; error?: string } {
  const w = wordsPatch(s, e);
  if (w === "bad") return { patch: {}, spoken: false, error: NEEDS };
  const patch: Record<string, unknown> = w ? { ...w, editedAt: now } : {};
  delete patch.updatedAt;
  for (const k of PLAIN) {
    const v = e[k]; if (v == null || v.trim() === plainStart(s, k).trim()) continue;
    const t = v.trim();
    if (k === "title" && !t) return { patch: {}, spoken: false, error: "Give the script a title." };
    if (k === "stressWords") { const l = t.split(/[,\n]/).map(x => x.trim()).filter(Boolean); if (!same(l, s.stressWords || [])) patch[k] = l; }
    else if (k === "targetSec") { const n = Math.round(Number(t)); if (t && !(n >= 5 && n <= 600)) return { patch: {}, spoken: false, error: "Target length is 5 to 600 seconds." }; patch[k] = t ? n : null; }
    else patch[k] = Array.isArray(s[k]) ? t.split("\n").map(x => x.trim()).filter(Boolean) : t;
  }
  if (e.shots) {
    const l = e.shots.map(x => ({ ...x, what: String(x.what || "").trim(), where: String(x.where || "").trim() })).filter(x => x.what || x.where);
    const old = (Array.isArray(s.shots) ? s.shots : []).map(x => ({ ...x, what: String(x?.what || "").trim(), where: String(x?.where || "").trim() })).filter(x => x.what || x.where);
    if (!same(l, old)) patch.shots = l;
  }
  if (e.sceneNotes || (w && Array.isArray(s.sceneNotes) && s.sceneNotes.length)) {
    const l = settle(e.sceneNotes || s.sceneNotes, linesOfNotes(s, e), allLines({ ...s, ...patch } as Script)).map(n => {
      const o = { ...n }; for (const k of NOTE_KEYS) { const t = String(o[k] ?? "").trim(); if (t) o[k] = t; else delete o[k]; } return o; });
    if (!same(l, s.sceneNotes || [])) patch.sceneNotes = l;
  }
  if (!Object.keys(patch).length) return { patch, spoken: false };
  return { patch: { ...patch, updatedAt: now }, spoken: !!w };
}

const RAW: Partial<Record<EditKey, string[]>> = { hooks: ["hook", "hooks"], body: ["body", "cta"], cta: ["body", "cta"] };
/** Remember the saved value the first time a field is touched. */
export function baseFor(base: Base, s: Script, k: EditKey): Base {
  const out = { ...base }; for (const r of RAW[k] || [k]) if (!(r in out)) out[r] = s[r] ?? null; return out;
}
const startOf = (s: Script, k: EditKey): unknown => k === "hooks" || k === "body" || k === "cta" ? wordsStart(s)[k] : k === "shots" || k === "sceneNotes" ? s[k] || [] : plainStart(s, k as PlainKey);
/** One more change typed. Text typed back to what is saved is no longer a change, so nothing is left behind for it. */
export function typed(s: Script, d: { edits: Edits; base: Base }, k: EditKey, v: unknown, lines?: Line[]): { edits: Edits; base: Base } {
  const edits = { ...d.edits, [k]: v, ...(lines ? { sceneLines: lines } : {}) } as Edits;
  if (!same(v, startOf(s, k))) return { edits, base: baseFor(d.base, s, k) };
  delete edits[k]; if (k === "sceneNotes") delete edits.sceneLines;
  const used = new Set(Object.keys(edits).flatMap(x => RAW[x as EditKey] || [x]));
  return { edits, base: Object.fromEntries(Object.entries(d.base).filter(([x]) => used.has(x))) };
}
const STAMPS = ["updatedAt", "editedAt", "recheck"];
/** Fields this save would write that no longer hold what they held when typing started. One that already holds the same
 *  text is not a clash: that is what a retry finds when the first save went through but its answer was lost. */
export const clashes = (patch: Record<string, unknown>, base: Base, seen: Script, fresh: Script) =>
  Object.keys(patch).filter(k => !STAMPS.includes(k) && !same(patch[k], fresh[k]) && !same(k in base ? base[k] : seen[k], fresh[k]));

const COPY = ["title", "topic", "pillar", "kind", "job", "hook", "hooks", "hookPick", "hookType", "hook3", "body", "cta", "closer", "onScreenHook", "cover", "filming", "setup", "angle", "structure", "openLoop",
  "shots", "plan", "filmHook", "filmHookPick", "questions", "gate", "grade", "check", "recheck", ...PLAIN, "sceneNotes"];
/** A new script from this one: same words and plans, not approved, not filmed, no planned date and no link to a video. */
export function duplicateOf(s: Script, now = new Date().toISOString()): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of COPY) if (s[k] != null) out[k] = JSON.parse(JSON.stringify(s[k]));
  return { ...out, title: String(s.title || "Untitled script") + " (copy)", status: "new", approved: false, source: "you", createdAt: now, updatedAt: now };
}

export const ASKS: [string, string][] = [["Rewrite", "write a fresh take on it"], ["Shorten", "make it shorter"], ["Expand", "make it longer"], ["Change tone", "change the tone"]];
/** The note that asks Don for another take. Plain words, because a note to the team is all the Lab can send. */
export function askText(s: Script, ask: string, more: string) {
  const what = (ASKS.find(a => a[0] === ask) || ASKS[0])[1], extra = more.trim();
  return `Script "${String(s.title || "Untitled script").slice(0, 120)}" (${s.id}): please ${what}. Keep the facts the same.${extra ? " " + extra : ""}`.slice(0, 800);
}
