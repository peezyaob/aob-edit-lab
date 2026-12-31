// The rules behind Brain, Ads. Plain math on his own numbers: no AI, no outside benchmarks, nothing guessed.
// The record is `ads/current`. Whoever reads Ads Manager writes everything except `fixes[].done`, which is his tap.

export type Campaign = { name: string; on: boolean; kind: "leads" | "messages"; started: string; budget: number | null; spent: number; shown: number; taps: number | null; results: number };
export type Ad = { id: string; name: string; set: string; on: boolean; spent: number; shown: number; leads: number };
/** Money and leads between two days, both counted. A daily read has the same day twice. */
export type Span = { from: string; to: string; spent: number; leads: number };
export type Fix = { id: string; title: string; why: string; by: string; done: string };
/** Leads and sales counted by the AOB app for the campaign that is on now. */
export type Sales = { count: number; money: number; allTime: number; allTimeMoney: number };
export type Ads = { at: string; through: string; campaigns: Campaign[]; ads: Ad[]; spans: Span[]; sales: Sales; fixes: Fix[] };

const num = (x: unknown) => typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : 0, maybe = (x: unknown) => typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : null;
const str = (x: unknown) => typeof x === "string" ? x : "", list = (x: unknown) => Array.isArray(x) ? x.filter((r): r is Record<string, unknown> => !!r && typeof r === "object") : [];
const day = (x: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(str(x)) ? str(x) : "";
/** A half-written or older record still opens: anything missing is left out, never made up. */
export function readAds(d: Record<string, unknown> | null): Ads | null {
  if (!d || !day(d.through) || !Number.isFinite(Date.parse(str(d.at)))) return null;
  const s = (d.sales && typeof d.sales === "object" ? d.sales : {}) as Record<string, unknown>;
  return { at: str(d.at), through: day(d.through),
    campaigns: list(d.campaigns).map(c => ({ name: str(c.name) || "Unnamed campaign", on: c.on === true, kind: c.kind === "messages" ? "messages" : "leads", started: day(c.started), budget: maybe(c.budget), spent: num(c.spent), shown: num(c.shown), taps: maybe(c.taps), results: num(c.results) })),
    ads: list(d.ads).map((a, i) => ({ id: str(a.id) || String(i), name: str(a.name) || "Unnamed ad", set: str(a.set), on: a.on === true, spent: num(a.spent), shown: num(a.shown), leads: num(a.leads) })),
    spans: list(d.spans).map(x => ({ from: day(x.from), to: day(x.to), spent: num(x.spent), leads: num(x.leads) })).filter(x => x.from && x.to && x.from <= x.to).sort((a, b) => a.from.localeCompare(b.from)),
    sales: { count: num(s.count), money: num(s.money), allTime: num(s.allTime), allTimeMoney: num(s.allTimeMoney) },
    fixes: list(d.fixes).map((f, i) => ({ id: str(f.id) || String(i), title: str(f.title), why: str(f.why), by: day(f.by), done: str(f.done) })).filter(f => f.title) };
}

export const each = (spent: number, n: number) => n > 0 ? spent / n : null;
export const usd = (x: number | null) => { if (x === null) return "None yet"; const cents = x >= 100 || Number.isInteger(x) ? 0 : 2; return x.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: cents, maximumFractionDigits: cents }); };
export const shift = (d: string, by: number) => new Date(Date.parse(d + "T00:00:00Z") + by * 864e5).toISOString().slice(0, 10);
/** The days that end with the last day read. Only spans that fall fully inside are counted. */
export function lastDays(a: Ads, days: number): Span | null {
  const from = shift(a.through, 1 - days), l = a.spans.filter(s => s.from >= from && s.to <= a.through);
  return l.length ? { from: l[0].from, to: l[l.length - 1].to, spent: l.reduce((n, s) => n + s.spent, 0), leads: l.reduce((n, s) => n + s.leads, 0) } : null;
}
/** What a lead has cost him over every lead campaign. Needs five leads. */
export function usual(a: Ads): number | null {
  const l = a.campaigns.filter(c => c.kind === "leads"), leads = l.reduce((n, c) => n + c.results, 0);
  return leads >= 5 ? l.reduce((n, c) => n + c.spent, 0) / leads : null;
}

export type Say = "winner" | "keep" | "watch" | "off" | "early";
export const SAYS: Record<Say, string> = { winner: "Best one", keep: "Keep", watch: "Watch", off: "Turn off", early: "Too early" };
/** One ad against what a lead usually costs him. Nothing is called good or bad before it spent about one lead's worth. */
export function judge(ad: Ad, usualCost: number | null): Say {
  if (usualCost === null) return "early";
  const cost = each(ad.spent, ad.leads);
  if (cost === null) return ad.spent >= usualCost * 2 ? "off" : ad.spent >= usualCost ? "watch" : "early";
  if (ad.leads >= 3 && cost <= usualCost * .7) return "winner";
  if (cost > usualCost * 1.5) return ad.spent >= usualCost * 2 ? "off" : "watch";
  return cost <= usualCost ? "keep" : "watch";
}

export type CallNow = { head: string; next: string; why: string };
/** Today's one instruction. */
export function callNow(a: Ads): CallNow {
  const live = a.campaigns.filter(c => c.on), u = usual(a), r = lastDays(a, 3), off = a.ads.filter(x => x.on && judge(x, u) === "off").length, turn = off ? `Turn off ${off} ${off === 1 ? "ad" : "ads"}.` : "";
  if (!live.length) return { head: "No ads are running.", next: "", why: "Nothing is being spent." };
  if (u === null || !r) return { head: "Leave it alone.", next: turn, why: u === null ? "There aren't enough leads yet to know what one usually costs you." : "The last 3 days haven't been read yet." };
  const cost = each(r.spent, r.leads), said = `${usd(r.spent)} and ${r.leads} ${r.leads === 1 ? "lead" : "leads"} in the last ${days(r)}. A lead usually costs you ${usd(u)}.`;
  if (cost === null) return r.spent >= u * 1.5 ? { head: "Hold the budget.", next: turn || "Swap in new images.", why: said } : { head: "Leave it alone.", next: turn, why: said + " Too early to judge." };
  if (cost > u * 1.5) return { head: "Hold the budget.", next: turn || "Swap in new images.", why: said };
  if (r.leads >= 3 && cost <= u * .7) return { head: "Raise the budget a little.", next: turn || "No more than 20 percent.", why: said };
  return { head: "Keep it running.", next: turn, why: said };
}
const days = (s: Span) => { const n = Math.round((Date.parse(s.to) - Date.parse(s.from)) / 864e5) + 1; return n === 1 ? "day" : `${n} days`; };

export type Step = { name: string; n: number; of: number | null };
/** Shown, tapped, lead, sale for the lead campaigns that are on. A step nobody counted is left out. */
export function funnel(a: Ads): Step[] {
  const l = a.campaigns.filter(c => c.on && c.kind === "leads"); if (!l.length) return [];
  const sum = (f: (c: Campaign) => number) => l.reduce((n, c) => n + f(c), 0), out: Step[] = [], add = (name: string, n: number) => { const p = out[out.length - 1]; out.push({ name, n, of: p && p.n > 0 ? n / p.n : null }); };
  add("Saw it", sum(c => c.shown)); if (l.every(c => c.taps !== null)) add("Tapped", sum(c => c.taps || 0)); add("Became a lead", sum(c => c.results)); add("Bought", a.sales.count);
  return out;
}
export const share = (x: number | null) => x === null ? "" : x >= .1 ? Math.round(x * 100) + "%" : (x * 100).toFixed(1) + "%";
/** Older than a day and a half: the page says so before it says anything else. */
export const stale = (a: Ads, now: number) => now - Date.parse(a.at) > 36 * 36e5;
