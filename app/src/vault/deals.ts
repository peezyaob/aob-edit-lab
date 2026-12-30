import { whole } from "./hookKinds.ts";
// Brand deals he is talking to or working on, one document each in `room_deals`. Typed in by him; the Lab contacts nobody.
export const STAGES = [["talking", "Talking"], ["agreed", "Agreed"], ["making", "Making it"], ["posted", "Posted"], ["paid", "Paid"], ["passed", "Passed"]] as const;
export type DealStage = typeof STAGES[number][0];
export type Deal = { id: string; brand: string; stage: DealStage; /** Whole dollars, or nothing when it isn't settled. */ pay: number | null; due: string; note: string; createdAt: string };
const s = (x: unknown, n: number) => typeof x === "string" ? x.trim().slice(0, n) : "";
export function cleanDeal(d: Record<string, unknown> & { id: string }): Deal | null {
  const brand = s(d.brand, 80); return brand ? { id: d.id, brand, stage: STAGES.some(x => x[0] === d.stage) ? d.stage as DealStage : "talking", pay: whole(d.pay), due: /^\d{4}-\d{2}-\d{2}$/.test(s(d.due, 10)) ? s(d.due, 10) : "", note: s(d.note, 600), createdAt: s(d.createdAt, 30) } : null;
}
/** Agreed money that hasn't been paid yet, and money that has. Deals with no amount are left out, not counted as zero. */
export const money = (l: Deal[]) => { const sum = (on: DealStage[]) => l.filter(d => on.includes(d.stage)).reduce((n, d) => n + (d.pay || 0), 0); return { owed: sum(["agreed", "making", "posted"]), paid: sum(["paid"]) }; };
export const inOrder = (l: Deal[]) => [...l].sort((a, b) => Number(["paid", "passed"].includes(a.stage)) - Number(["paid", "passed"].includes(b.stage)) || (a.due || "9").localeCompare(b.due || "9") || b.createdAt.localeCompare(a.createdAt));
