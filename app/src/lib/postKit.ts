// Trial hooks, captions, sounds and prompts, from the owner's "Viral Engine" dashboard (2026-12-29).
// Pure rules, no network and no AI call: a prompt is only text to copy.
import { PROMISE } from "./campaign.ts";
import { clientCard, isArchived, isCompleted } from "./library.ts";
import type { Brand } from "./brands.ts";

type Any = Record<string, any>;
const s = (x: unknown) => typeof x === "string" ? x.trim() : "";

// ---- One video's kit: the optional field `postKit` on its card. Only this app reads it. ----
export const HOOKS = 3, HOOK_MAX = 80;
export type Kit = { hooks: string[]; audience: string; keywords: string; caption: string; tags: string; approvedAt: string };
export type Words = Omit<Kit, "approvedAt">;
export const WORD_KEYS = ["hooks", "audience", "keywords", "caption", "tags"] as const;
export function kitOf(v: Any): Kit {
  const k: Any = v.postKit && typeof v.postKit === "object" && !Array.isArray(v.postKit) ? v.postKit : {}, hooks = Array.isArray(k.hooks) ? k.hooks : [];
  return { hooks: Array.from({ length: HOOKS }, (_, i) => s(hooks[i])), audience: s(k.audience), keywords: s(k.keywords), caption: s(k.caption), tags: s(k.tags), approvedAt: s(k.approvedAt) };
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const tidy = (w: Words): Words => ({ hooks: w.hooks.map(s), audience: s(w.audience), keywords: s(w.keywords), caption: s(w.caption), tags: s(w.tags) });
export const kitChanged = (was: Words, now: Words) => { const a = tidy(was), b = tidy(now); return WORD_KEYS.some(k => !same(a[k], b[k])); };
/** What was typed since `was`, on top of a newer saved copy. Boxes that weren't touched show the newer words. */
export function rebase(fresh: Words, was: Words, now: Words): Words {
  const out: Words = { ...fresh, hooks: fresh.hooks.map((h, i) => now.hooks[i] !== was.hooks[i] ? now.hooks[i] : h) };
  for (const k of ["audience", "keywords", "caption", "tags"] as const) if (now[k] !== was[k]) out[k] = now[k];
  return out;
}
export const wordsOf = (v: Any): Words => { const { approvedAt: _, ...w } = kitOf(v); return w; };
/** Unsaved words kept on the device, with the saved copy they were typed over. */
export const packWords = (was: Words, now: Words) => kitChanged(was, now) ? JSON.stringify({ was, now }) : "";
export function unpackWords(kept: string, saved: Words): Words {
  try {
    const x = JSON.parse(kept || "null"), ok = (w: Any) => !!w && Array.isArray(w.hooks) && w.hooks.length === HOOKS && [...w.hooks, w.audience, w.keywords, w.caption, w.tags].every(t => typeof t === "string");
    return x && ok(x.was) && ok(x.now) ? rebase(saved, x.was, x.now) : saved;
  } catch { return saved; }
}
/** The kit to save on the newest card: only what was typed here changes, hook by hook. New caption or hashtags take the
 *  approval off, so an approval always belongs to the words on screen. `approve` sets it. */
export function mergeKit(card: Any, was: Words, now: Words, at: string, approve = false): Any {
  const raw: Any = card.postKit && typeof card.postKit === "object" && !Array.isArray(card.postKit) ? card.postKit : {}, fresh = kitOf(card), a = tidy(was), b = tidy(now), next: Any = { ...raw };
  for (const k of ["audience", "keywords", "caption", "tags"] as const) if (a[k] !== b[k]) next[k] = b[k];
  if (!same(a.hooks, b.hooks)) next.hooks = fresh.hooks.map((h, i) => a.hooks[i] !== b.hooks[i] ? b.hooks[i] : h);
  const done = kitOf({ postKit: next });
  if (done.caption !== fresh.caption || done.tags !== fresh.tags) next.approvedAt = "";
  if (approve) { if (done.caption !== b.caption || done.tags !== b.tags) throw new Error("changed"); next.approvedAt = at; }
  return { ...next, updatedAt: at };
}
/** Several lines pasted into one hook box fill the boxes from there on. Numbers and bullets in front are dropped. */
export function pasteHooks(hooks: string[], at: number, text: string): string[] | null {
  const lines = text.split(/\r?\n/).map(x => x.replace(/^\s*(?:(?:hook\s*)?\d+\s*[.):]|[-*•])\s+/i, "").replace(/^["“]|["”]$/g, "").trim()).filter(Boolean);
  if (lines.length < 2) return null;
  return hooks.map((h, i) => i >= at && lines[i - at] ? lines[i - at].slice(0, HOOK_MAX) : h);
}
export const keywordList = (t: string) => t.split(/[,\n]/).map(x => x.trim()).filter(Boolean);
export const readsAsPromise = (t: string) => PROMISE.test(t);
/** What an approved caption gives Prepare to post. */
export function approvedCaption(v: Any): { caption: string; tags: string } | null { const k = kitOf(v); return k.approvedAt && k.caption ? { caption: k.caption, tags: k.tags } : null; }

/** Videos that can get a kit. Personal ones are never posted. The approved ones come first, posted ones last. */
export function kitVideos<T extends Any>(videos: T[]): T[] {
  const rank = (v: Any) => v.stage === "posted" ? 2 : v.pickedVariant ? 0 : 1;
  return videos.filter(v => v.source !== "personal" && !isArchived(v as never)).map((v, i) => ({ v, i })).sort((a, b) => rank(a.v) - rank(b.v) || a.i - b.i).map(x => x.v);
}

// ---- Numbers for Home ----
export type Numbers = { film: number; edits: number; approved: number; hooks: number; captions: number };
export function numbersOf(videos: Any[], scripts: Any[]): Numbers {
  const mine = videos.filter(v => v.source !== "personal" && !isArchived(v as never)), edits = mine.filter(v => v.upload?.done || v.link || v.stage === "posted");
  return { film: scripts.filter(x => x.approved && x.status !== "filmed" && x.status !== "skipped").length, edits: edits.length, approved: edits.filter(v => isCompleted(v as never)).length,
    hooks: mine.reduce((n, v) => n + kitOf(v).hooks.filter(Boolean).length, 0), captions: mine.filter(v => approvedCaption(v)).length };
}
/** Views as typed from Instagram: "12.4K", "12,400". Anything else is not a number. */
export const viewsText = (t: string) => /^\d[\d,.]*\s?[KM]?$/i.test(t.trim()) && t.trim().length <= 12 ? t.trim().toUpperCase().replace(/\s/g, "") : null;
/** New posts already scheduled for the next 7 days. Trial Reels from the drip don't count toward the goal. */
export const scheduledSoon = (cal: Any | null, now = Date.now()) => (Array.isArray(cal?.upcoming) ? cal!.upcoming as Any[] : []).filter(x => { const t = Date.parse(s(x?.at)); return x?.role !== "drip" && t > now && t < now + 7 * 864e5; });

// ---- Sound pool ----
export const SOUNDS: [name: string, use: string][] = [
  ["Fast whoosh", "punch-in zooms and quick slides"], ["Soft whoosh", "slower slides and B-roll cuts"], ["Deep whoosh", "a new section"], ["Light swish", "a caption that needs a push"],
  ["Bright pop", "a key word or icon"], ["Soft pop", "labels and bubbles"], ["Click", "check marks, buttons and lists"], ["Knock", "a number landing"], ["Key tap", "typing on screen"], ["Ding", "a win"],
  ["Cha-ching", "funding or money saved"], ["Short riser", "one second before a moment"], ["Long riser", "two seconds of build in the hook"], ["Reverse swell", "right before a cut"], ["Sub boom", "the hook title hitting"], ["Deny buzz", "a denial or a mistake"],
];
export type Pool = { off: string[]; last: string };
export const poolOf = (d: Any | null): Pool => ({ off: Array.isArray(d?.off) ? d!.off.filter((x: unknown): x is string => typeof x === "string") : [], last: s(d?.last) });
export const soundsOn = (p: Pool) => SOUNDS.filter(x => !p.off.includes(x[0]));
/** Never the same one twice in a row, unless it is the only one left on. */
export function nextSound(p: Pool, random = Math.random()): string | null {
  const on = soundsOn(p).map(x => x[0]), other = on.filter(x => x !== p.last), from = other.length ? other : on;
  return from.length ? from[Math.min(from.length - 1, Math.floor(random * from.length))] : null;
}

// ---- Prompts to copy into Claude ----
export type Maker = { brand: Brand | null; client: { name: string } | null; voice: Any | null; keywords: Any | null };
const line = (label: string, x: unknown) => { const t = s(x).replace(/\s+/g, " "); return t ? [`${label}: ${t}`] : []; };
/** Who is talking. A client's commercial uses only the client's own words, never AOB's. */
export function whoAmI(m: Maker): string {
  const b = m.brand, words = [...line("Audience", b?.audience), ...line("Tone", b?.tone), ...line("Words to use", b?.use), ...line("Words to avoid", b?.avoid), ...line("Call to action", b?.cta), ...line("Must say", b?.disclaimers)];
  if (m.client) return [`This commercial is for ${m.client.name || "a client"}. Use only the client's words, not AOB Capital Group's.`, ...words].join("\n");
  const v = m.voice || {}, tested = (Array.isArray(m.keywords?.list) ? m.keywords!.list as Any[] : []).filter(k => k?.verified && s(k.keyword));
  return ["I'm Peezy, AOB Capital Group. I teach credit repair and business credit.", ...words, ...line("Words I use", v.uses), ...line("Words I never use", v.never), ...line("How I sound", s(v.samples).slice(0, 1200)),
    tested.length ? "Comment keywords I can use: " + tested.map(k => `${s(k.keyword)}${s(k.freebie) ? ` (${s(k.freebie)})` : ""}`).join(", ") + "." : "I have no tested comment keyword yet, so don't ask people to comment a word."].join("\n");
}
export const HOUSE = "Rules: never promise or hint at a result (points, deletions, approvals or how long it takes). No made-up numbers, clients or stories. Put [brackets] where I need to fill something in. Plain talk, no hype words, no em dashes.";
/** What was said in the video, or the script, or a place to paste it. */
export function saidIn(v: Any, script: Any | null): string {
  const t = s(v.directorPlan?.audio?.transcript) || [s(script?.hook), ...(Array.isArray(script?.body) ? script!.body.map(s) : [s(script?.body)])].filter(Boolean).join("\n");
  return t ? t.slice(0, 6000) : "[paste what you say in the video]";
}
const title = (v: Any) => `"${s(v.title) || "Untitled video"}"`;
export const PROMPTS = {
  trials: (m: Maker, v: Any, script: Any | null) => `${whoAmI(m)}\n\nMy video is ${title(v)}. What I say in it:\n${saidIn(v, script)}\n\nWrite 3 hooks for Trial Reels. The video stays the same and only the words on screen change. Give each one a different angle: curiosity, a pain point, and a common mistake. Under 8 words each.\n${HOUSE}\nAnswer with the 3 hooks only, one per line.`,
  caption: (m: Maker, v: Any, script: Any | null) => { const k = kitOf(v), aim = [...line("Who it's for", k.audience), ...line("Keywords", k.keywords)].join("\n");
    return `${whoAmI(m)}\n\nWrite an Instagram caption for my video ${title(v)}. What I say in it:\n${saidIn(v, script)}\n${aim ? "\n" + aim + "\n" : ""}\nStart with the words people would search for. Keep it under 120 words and end with one next step.\n${HOUSE}\nAnswer in four parts: who it's for, 4 to 6 keywords with commas between them, the caption, and 3 to 5 hashtags.`; },
  scripts: (m: Maker, have: string[]) => `${whoAmI(m)}\n\nWrite 5 new Reel scripts in my voice, 30 to 50 seconds each. For each one give me a title, 3 hooks under 14 words, the full script in short spoken lines, and one next step.${have.length ? "\nI already have these, so don't repeat them: " + have.slice(0, 20).join("; ") + "." : ""}\n${HOUSE}`,
  week: (m: Maker, perWeek: number, ready: string[], planned: string[]) => `${whoAmI(m)}\n\nPlan my next 7 days of posts. ${perWeek > 0 ? `I post ${perWeek} times a week` : "I haven't set how often I post"}, at 11:30 AM or 6:30 PM Pacific.\nReady to post: ${ready.join("; ") || "nothing yet"}.\nAlready scheduled: ${planned.join("; ") || "nothing"}.\nGive me a day, a time and one reason for each. Don't move what is already scheduled. If there isn't enough, tell me what to film first.\n${HOUSE}`,
  edit: (rules: { label?: unknown; value?: unknown }[], pool: Pool) => `My editing rules for this video:\n${rules.map(r => `- ${s(r?.label)}: ${s(r?.value)}`).filter(x => x.length > 4).join("\n") || "- [no house rules saved yet]"}\n\nSounds I can use, never the same one twice in a row:\n${soundsOn(pool).map(([n, use]) => `- ${n}: ${use}`).join("\n") || "- none"}\n\nWrite edit notes with times for this script, using only these rules and sounds:\n[paste the script]`,
};
export const clientOfVideo = (v: Any) => clientCard(v as never) as { id: string; name: string } | null;
