import { PROMISE } from "../lib/campaign.ts";
import { day, monday, plus } from "./dates.ts";
import type { Kit } from "./modes.ts";

// What still stands between a finished video and posting it. Plain rules, no network.
export type Tab = "caption" | "cover" | "freebie" | "post";
export type Need = { tab: Tab; text: string; /** Worth a look, but it can be posted as it is. */ soft?: boolean };
export const MOST_TEXT = 2200, A_WEEK = 5;
export const fullText = (k: Kit) => [k.caption, k.tags.map(t => "#" + t).join(" ")].filter(Boolean).join("\n\n");
/** "Your dates" is not an ask: the word counts in capitals, or right after "comment". */
const says = (text: string, word: string) => new RegExp(`(^|[^A-Za-z0-9])${word}([^A-Za-z0-9]|$)`).test(text) || new RegExp(`\\bcomment\\b[^.!?\\n]{0,20}\\b${word}\\b`, "i").test(text);
export const askLine = (k: Kit) => `Comment ${k.keyword} and I'll send you ${k.freebie?.title || "it"}.`;
/** The caption doesn't tell people which word to comment. */
export const wordMissing = (k: Kit) => !!k.freebie && !!k.keyword && !says(k.caption, k.keyword);

export function needs(k: Kit | undefined, postDate: string): Need[] {
  if (!k?.caption) return [{ tab: "caption", text: "It has no caption yet." }];
  const l: Need[] = [], asks = /\b[Cc]omment\s+(?:the word\s+)?["“”']?([A-Z][A-Z0-9]{2,})\b/.exec(k.caption)?.[1];
  if (fullText(k).length > MOST_TEXT) l.push({ tab: "caption", text: "The caption is too long for Instagram." });
  if (k.freebie && !k.keyword) l.push({ tab: "freebie", text: "The freebie has no word to comment." });
  if (wordMissing(k)) l.push({ tab: "caption", text: `The caption doesn't say to comment ${k.keyword}.` });
  if (asks && !wordMissing(k) && !(k.freebie && asks === k.keyword)) l.push({ tab: "freebie", text: `The caption says to comment ${asks}, but nothing is sent for it.` });
  if (k.freebie && k.keyword && !k.set) l.push({ tab: "freebie", text: `Set up ${k.keyword} so the freebie gets sent.` });
  if (!postDate) l.push({ tab: "post", text: "It has no day yet." });
  if (PROMISE.test(k.caption)) l.push({ tab: "caption", soft: true, text: "The caption may read as a promise. Check it." });
  if (PROMISE.test(k.cover)) l.push({ tab: "cover", soft: true, text: "The cover may read as a promise. Check it." });
  if (k.freebie && PROMISE.test([k.freebie.title, k.freebie.intro, ...k.freebie.items].join("\n"))) l.push({ tab: "freebie", soft: true, text: "The freebie may read as a promise. Check it." });
  return l;
}
export const allSet = (k: Kit | undefined, postDate: string) => !needs(k, postDate).some(n => !n.soft);

/** The next free day after today, in a week that doesn't already have five videos. */
export function openDay(dates: string[], today: string): string {
  const taken = new Set(dates), week = new Map<string, number>(); for (const d of dates) week.set(monday(d), (week.get(monday(d)) || 0) + 1);
  for (let d = plus(today, 1); ; d = plus(d, 1)) if (!taken.has(d) && (week.get(monday(d)) || 0) < A_WEEK) return d;
}
export const dayName = (d: string) => day(d).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });

/** A PDF with one JPEG on each page. Small enough to write by hand, so the Lab loads nothing for it. */
export function pdfOf(pages: { jpeg: Uint8Array; w: number; h: number }[]): Uint8Array {
  const enc = new TextEncoder(), out: Uint8Array[] = [], at: number[] = []; let size = 0;
  const put = (x: string | Uint8Array) => { const b = typeof x === "string" ? enc.encode(x) : x; out.push(b); size += b.length; }, obj = (n: number, ...body: (string | Uint8Array)[]) => { at[n] = size; put(`${n} 0 obj\n`); body.forEach(put); put("\nendobj\n"); };
  put("%PDF-1.4\n"); obj(1, "<</Type/Catalog/Pages 2 0 R>>"); obj(2, `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}]>>`);
  pages.forEach((p, i) => {
    const n = 3 + i * 3, H = Math.round(612 * p.h / p.w), draw = `612 0 0 ${H} 0 0 cm /P Do`;
    obj(n, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 ${H}]/Contents ${n + 1} 0 R/Resources<</XObject<</P ${n + 2} 0 R>>>>>>`); obj(n + 1, `<</Length ${draw.length}>>\nstream\n${draw}\nendstream`);
    obj(n + 2, `<</Type/XObject/Subtype/Image/Width ${p.w}/Height ${p.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${p.jpeg.length}>>\nstream\n`, p.jpeg, "\nendstream");
  });
  const start = size, count = 3 + pages.length * 3; put(`xref\n0 ${count}\n0000000000 65535 f \n${Array.from({ length: count - 1 }, (_, i) => String(at[i + 1]).padStart(10, "0") + " 00000 n \n").join("")}trailer\n<</Size ${count}/Root 1 0 R>>\nstartxref\n${start}\n%%EOF\n`);
  const all = new Uint8Array(size); let o = 0; for (const b of out) { all.set(b, o); o += b.length; } return all;
}
