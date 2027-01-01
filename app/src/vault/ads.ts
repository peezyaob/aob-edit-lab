// The rules behind Brain, Ads. Plain math on his own numbers: no AI, no outside benchmarks, nothing guessed.
// The record is `ads/current`. Whoever reads Ads Manager writes everything except `fixes[].done`, which is his tap.

export type Campaign = { name: string; on: boolean; kind: "leads" | "messages"; started: string; budget: number | null; spent: number | null; shown: number | null; taps: number | null; results: number | null };
export type Ad = { id: string; name: string; set: string; on: boolean; spent: number | null; shown: number | null; leads: number | null };
/** Money and leads between two days, both counted. A daily read has the same day twice. */
export type Span = { from: string; to: string; spent: number | null; leads: number | null };
export type Fix = { id: string; title: string; why: string; by: string; done: string };
/** Leads and sales counted by the AOB app for the campaign that is on now. */
export type Sales = { count: number | null; money: number | null; allTime: number | null; allTimeMoney: number | null };
/** A number or a list that is null was never read. Zero means it was read and it is zero. */
export type Ads = { at: string; through: string; campaigns: Campaign[] | null; ads: Ad[] | null; spans: Span[]; sales: Sales; fixes: Fix[] | null };

const maybe = (x: unknown) => typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : null;
const str = (x: unknown) => typeof x === "string" ? x : "", list = (x: unknown) => Array.isArray(x) ? x.filter((r): r is Record<string, unknown> => !!r && typeof r === "object") : [];
const day = (x: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(str(x)) ? str(x) : "";
/** The record once Ads Manager was read. Without a real time and last day there was no successful read. */
export const readAds = (d: Record<string, unknown> | null): Ads | null => d && day(d.through) && Number.isFinite(Date.parse(str(d.at))) ? readParts(d) : null;
/** A half-written or older record still opens: anything missing is null, never made up. */
export function readParts(d: Record<string, unknown>): Ads {
  const some = <T,>(x: unknown, f: (r: Record<string, unknown>, i: number) => T) => Array.isArray(x) ? list(x).map(f) : null;
  const s = (d.sales && typeof d.sales === "object" ? d.sales : {}) as Record<string, unknown>;
  return { at: str(d.at), through: day(d.through),
    campaigns: some(d.campaigns, c => ({ name: str(c.name) || "Unnamed campaign", on: c.on === true, kind: c.kind === "messages" ? "messages" : "leads", started: day(c.started), budget: maybe(c.budget), spent: maybe(c.spent), shown: maybe(c.shown), taps: maybe(c.taps), results: maybe(c.results) })),
    ads: some(d.ads, (a, i) => ({ id: str(a.id) || String(i), name: str(a.name) || "Unnamed ad", set: str(a.set), on: a.on === true, spent: maybe(a.spent), shown: maybe(a.shown), leads: maybe(a.leads) })),
    spans: list(d.spans).map(x => ({ from: day(x.from), to: day(x.to), spent: maybe(x.spent), leads: maybe(x.leads) })).filter(x => x.from && x.to && x.from <= x.to).sort((a, b) => a.from.localeCompare(b.from)),
    sales: { count: maybe(s.count), money: maybe(s.money), allTime: maybe(s.allTime), allTimeMoney: maybe(s.allTimeMoney) },
    fixes: some(d.fixes, (f, i) => ({ id: str(f.id) || String(i), title: str(f.title), why: str(f.why), by: day(f.by), done: str(f.done) }))?.filter(f => f.title) ?? null };
}

export const each = (spent: number | null, n: number | null) => spent !== null && n !== null && n > 0 ? spent / n : null;
/** Adds a column up. One number nobody read makes the total unknown. */
export const total = <T,>(l: T[], f: (x: T) => number | null) => l.reduce<number | null>((n, x) => { const v = f(x); return n === null || v === null ? null : n + v; }, 0);
/** What the page shows for a number nobody read, or one that can't be worked out. */
export const NONE = "—";
export const usd = (x: number | null) => { if (x === null) return NONE; const cents = x >= 100 || Number.isInteger(x) ? 0 : 2; return x.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: cents, maximumFractionDigits: cents }); };
/** A cost per lead always shows its cents. */
export const perLead = (x: number | null) => x === null ? NONE : x.toLocaleString("en-US", { style: "currency", currency: "USD" });
export const shift = (d: string, by: number) => new Date(Date.parse(d + "T00:00:00Z") + by * 864e5).toISOString().slice(0, 10);
/** The days that end with the last day read. Only spans that fall fully inside are counted. */
export function lastDays(a: Ads, days: number): Span | null {
  const from = shift(a.through, 1 - days), l = a.spans.filter(s => s.from >= from && s.to <= a.through);
  return l.length ? { from: l[0].from, to: l[l.length - 1].to, spent: total(l, s => s.spent), leads: total(l, s => s.leads) } : null;
}
/** What a lead has cost him over every lead campaign. Needs five leads. */
export function usual(a: Ads): number | null {
  const l = (a.campaigns || []).filter(c => c.kind === "leads" && c.spent !== null && c.results !== null), leads = total(l, c => c.results) || 0;
  return leads >= 5 ? each(total(l, c => c.spent), leads) : null;
}

export type Say = "winner" | "keep" | "watch" | "off" | "early";
export const SAYS: Record<Say, string> = { winner: "Best one", keep: "Keep", watch: "Watch", off: "Turn off", early: "Too early" };
/** One ad against what a lead usually costs him. Nothing is called good or bad before it spent about one lead's worth. */
export function judge(ad: Ad, usualCost: number | null): Say {
  if (usualCost === null || ad.spent === null || ad.leads === null) return "early";
  const cost = each(ad.spent, ad.leads);
  if (cost === null) return ad.spent >= usualCost * 2 ? "off" : ad.spent >= usualCost ? "watch" : "early";
  if (ad.leads >= 3 && cost <= usualCost * .7) return "winner";
  if (cost > usualCost * 1.5) return ad.spent >= usualCost * 2 ? "off" : "watch";
  return cost <= usualCost ? "keep" : "watch";
}

export type CallNow = { head: string; next: string; why: string };
/** Today's one instruction. */
export function callNow(a: Ads): CallNow {
  if (!a.campaigns) return { head: "Leave it alone.", next: "", why: "The campaigns haven't been read yet." };
  const live = a.campaigns.filter(c => c.on), u = usual(a), r = lastDays(a, 3), off = (a.ads || []).filter(x => x.on && judge(x, u) === "off").length, turn = off ? `Turn off ${off} ${off === 1 ? "ad" : "ads"}.` : "";
  if (!live.length) return { head: "No ads are running.", next: "", why: "Nothing is being spent." };
  if (u === null || !r || r.spent === null || r.leads === null) return { head: "Leave it alone.", next: turn, why: u === null ? "There aren't enough leads yet to know what one usually costs you." : "The last 3 days haven't been read yet." };
  const cost = each(r.spent, r.leads), said = `${usd(r.spent)} and ${r.leads} ${r.leads === 1 ? "lead" : "leads"} in the last ${days(r)}. A lead usually costs you ${usd(u)}.`;
  if (cost === null) return r.spent >= u * 1.5 ? { head: "Hold the budget.", next: turn || "Swap in new images.", why: said } : { head: "Leave it alone.", next: turn, why: said + " Too early to judge." };
  if (cost > u * 1.5) return { head: "Hold the budget.", next: turn || "Swap in new images.", why: said };
  if (r.leads >= 3 && cost <= u * .7) return { head: "Raise the budget a little.", next: turn || "No more than 20 percent.", why: said };
  return { head: "Keep it running.", next: turn, why: said };
}
const days = (s: Span) => { const n = Math.round((Date.parse(s.to) - Date.parse(s.from)) / 864e5) + 1; return n === 1 ? "day" : `${n} days`; };

/** The call the page shows. No read comes first, then old numbers, then no ads: none of those may pass as advice on today's
 *  money. With a fresh read and ads on, it is `callNow`, word for word. */
export function brief(a: Ads | null, now: number): CallNow {
  if (!a) return { head: "Waiting for data.", next: "Check back after the first successful read.", why: "There are no numbers to assess yet." };
  if (stale(a, now)) { const d = Math.max(1, daysAgo(a.at, now)); return { head: "Wait for current data.", next: "Do not change budgets based on this snapshot.", why: `The numbers were last read ${d} ${d === 1 ? "day" : "days"} ago.` }; }
  if (a.ads && !a.ads.some(x => x.on)) return { head: "Check your campaigns.", next: "Confirm whether your ads should be paused.", why: "No ads are running in the latest read." };
  return callNow(a);
}

export type Step = { name: string; n: number | null; of: number | null };
/** Shown, tapped, lead, sale for the lead campaigns that are on. All four steps always show. One nobody counted is null,
 *  and so is the share of the step after it. */
export function funnel(a: Ads | null): Step[] {
  const l = (a?.campaigns || []).filter(c => c.on && c.kind === "leads"), sum = (f: (c: Campaign) => number | null) => l.length ? total(l, f) : null;
  const n = [sum(c => c.shown), sum(c => c.taps), sum(c => c.results), a && l.length ? a.sales.count : null];
  return ["Saw it", "Tapped", "Became a lead", "Bought"].map((name, i) => ({ name, n: n[i], of: i ? each(n[i], n[i - 1]) : null }));
}
export const share = (x: number | null) => x === null ? NONE : (x * 100).toFixed(1) + "%";
/** Older than a day and a half: the page says so before it says anything else. */
export const stale = (a: Ads, now: number) => now - Date.parse(a.at) > 36 * 36e5;
/** Calendar days on this device, so it always agrees with the date beside it. */
export const daysAgo = (iso: string, now: number) => { const d = new Date(iso), t = new Date(now); return Math.round((Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) - Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5); };
