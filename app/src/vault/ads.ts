// The rules behind Brain, Ads. Plain math on his own numbers: no AI, no outside benchmarks, nothing guessed.
// The record is `ads/current`. Whoever reads Ads Manager writes everything except `fixes[].done`, which is his tap.

export type Campaign = { name: string; on: boolean | null; kind: "leads" | "messages" | null; started: string; budget: number | null; spent: number | null; shown: number | null; taps: number | null; results: number | null };
export type Ad = { id: string; name: string; set: string; on: boolean | null; spent: number | null; shown: number | null; leads: number | null };
/** Money and leads between two days, both counted. A daily read has the same day twice. */
export type Span = { from: string; to: string; spent: number | null; leads: number | null };
export type Fix = { id: string; title: string; why: string; by: string; done: string };
/** Leads and sales counted by the AOB app for the campaign that is on now. */
export type Sales = { count: number | null; money: number | null; allTime: number | null; allTimeMoney: number | null };
/** Null means unknown. Zero means it was read and it is zero. These are parsed types, not changes to the saved record. */
export type Ads = { at: string; through: string; campaigns: Campaign[] | null; ads: Ad[] | null; spans: Span[]; sales: Sales; fixes: Fix[] | null };

const maybe = (x: unknown) => typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : null;
const count = (x: unknown) => typeof x === "number" && Number.isSafeInteger(x) && x >= 0 ? x : null;
const flag = (x: unknown) => typeof x === "boolean" ? x : null;
const str = (x: unknown) => typeof x === "string" ? x : "";
const row = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const list = (x: unknown) => Array.isArray(x) && x.every(row) ? x : null;
const day = (x: unknown) => {
  const d = str(x);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return "";
  const t = Date.parse(d + "T00:00:00Z");
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === d ? d : "";
};
const instant = (x: unknown) => {
  const s = str(x);
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(s) && day(s.slice(0, 10)) ? Date.parse(s) : NaN;
};
/** The record once Ads Manager was read. Without a real time and last day there was no successful read. */
export const readAds = (d: Record<string, unknown> | null): Ads | null => d && day(d.through) && Number.isFinite(instant(d.at)) ? readParts(d) : null;
/** A half-written or older record still opens: anything missing is null, never made up. */
export function readParts(d: Record<string, unknown>): Ads {
  const some = <T,>(x: unknown, f: (r: Record<string, unknown>, i: number) => T) => list(x)?.map(f) ?? null;
  const s = row(d.sales) ? d.sales : {};
  const spans = some(d.spans, x => ({ from: day(x.from), to: day(x.to), spent: maybe(x.spent), leads: count(x.leads) }));
  return { at: str(d.at), through: day(d.through),
    campaigns: some(d.campaigns, c => ({ name: str(c.name) || "Unnamed campaign", on: flag(c.on), kind: c.kind === "leads" || c.kind === "messages" ? c.kind : null, started: day(c.started), budget: maybe(c.budget), spent: maybe(c.spent), shown: count(c.shown), taps: count(c.taps), results: count(c.results) })),
    ads: some(d.ads, a => ({ id: str(a.id), name: str(a.name) || "Unnamed ad", set: str(a.set), on: flag(a.on), spent: maybe(a.spent), shown: count(a.shown), leads: count(a.leads) })),
    spans: spans?.every(x => x.from && x.to && x.from <= x.to) ? spans.sort((a, b) => a.from.localeCompare(b.from)) : [],
    sales: { count: count(s.count), money: maybe(s.money), allTime: count(s.allTime), allTimeMoney: maybe(s.allTimeMoney) },
    fixes: (Array.isArray(d.fixes) ? d.fixes.filter(row).map(f => ({ id: str(f.id), title: str(f.title), why: str(f.why), by: day(f.by), done: str(f.done) })).filter(f => f.title) : null) };
}

export const each = (spent: number | null, n: number | null) => spent !== null && n !== null && Number.isFinite(spent) && Number.isFinite(n) && spent >= 0 && n > 0 ? maybe(spent / n) : null;
/** A positive result on zero reported spend is inconsistent in this snapshot, not a free lead. */
export const leadCost = (spent: number | null, leads: number | null) => spent === 0 && leads !== null && leads > 0 ? null : each(spent, leads);
/** Adds a column up. One number nobody read makes the total unknown. */
export const total = <T,>(l: T[], f: (x: T) => number | null) => l.reduce<number | null>((n, x) => { const v = f(x); return n === null || v === null ? null : maybe(n + v); }, 0);
/** What the page shows for a number nobody read, or one that can't be worked out. */
export const NONE = "—";
export const usd = (x: number | null) => { if (x === null) return NONE; const cents = Number.isInteger(x) ? 0 : 2; return x.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: cents, maximumFractionDigits: cents }); };
/** A cost per lead always shows its cents. */
export const perLead = (x: number | null) => x === null ? NONE : x.toLocaleString("en-US", { style: "currency", currency: "USD" });
export const shift = (d: string, by: number) => new Date(Date.parse(d + "T00:00:00Z") + by * 864e5).toISOString().slice(0, 10);
/** The last N days must be covered exactly once. Never sum a gap, overlap, duplicate or partial boundary. */
export function lastDays(a: Ads, days: number): Span | null {
  if (!day(a.through) || !Number.isSafeInteger(days) || days < 1) return null;
  const from = shift(a.through, 1 - days), l = a.spans.filter(s => s.to >= from && s.from <= a.through).sort((x, y) => x.from.localeCompare(y.from));
  let next = from;
  for (const s of l) {
    if (s.from !== next || s.to > a.through || s.to < s.from) return null;
    next = shift(s.to, 1);
  }
  return next === shift(a.through, 1) ? { from, to: a.through, spent: total(l, s => s.spent), leads: countTotal(l, s => s.leads) } : null;
}
/** What a lead has cost him over every lead campaign. Needs five leads and every lead campaign's numbers. */
const distinctCampaigns = (c: Campaign[]) => new Set(c.map(x => JSON.stringify(x))).size === c.length;
export function usual(a: Ads): number | null {
  if (!a.campaigns || !distinctCampaigns(a.campaigns) || a.campaigns.some(c => c.kind === null)) return null;
  const l = a.campaigns.filter(c => c.kind === "leads"), leads = countTotal(l, c => c.results), spent = total(l, c => c.spent);
  return leads !== null && leads >= 5 && spent !== null && spent > 0 ? each(spent, leads) : null;
}

export type Say = "winner" | "keep" | "watch" | "off" | "early" | "paused";
export const SAYS: Record<Say, string> = { winner: "Strong ad", keep: "Keep", watch: "Watch", off: "Turn off", early: "Too early", paused: "No advice" };
/** One ad against what a lead usually costs him. Caller must pass the snapshot gate before using this rule. */
export function judge(ad: Ad, usualCost: number | null): Say {
  if (usualCost === null || usualCost <= 0 || ad.spent === null || ad.leads === null || (ad.spent === 0 && ad.leads > 0)) return "early";
  const cost = leadCost(ad.spent, ad.leads);
  if (cost === null) return ad.spent >= usualCost * 2 ? "off" : ad.spent >= usualCost ? "watch" : "early";
  if (ad.leads >= 3 && cost <= usualCost * .7) return "winner";
  if (cost > usualCost * 1.5) return ad.spent >= usualCost * 2 ? "off" : "watch";
  return cost <= usualCost ? "keep" : "watch";
}

export type CallNow = { head: string; next: string; why: string };
export type Readiness = { state: "waiting" | "old" | "incomplete" | "noads" | "ready"; why: string };
const incomplete = (why: string): Readiness => ({ state: "incomplete", why });
/** Ads Manager dates are treated as Sacramento/Pacific dates; yesterday is allowed for closed daily reads. */
const reportCalendar = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" });
const pacificDay = (now: number) => {
  const parts = reportCalendar.formatToParts(now);
  return ["year", "month", "day"].map(part => parts.find(p => p.type === part)!.value).join("-");
};
/** One gate for ALL current advice, including the individual ad labels and saved checklist. */
export function readiness(a: Ads | null, now: number): Readiness {
  if (!a) return { state: "waiting", why: "There are no numbers to assess yet." };
  if (!Number.isFinite(now) || !Number.isFinite(instant(a.at)) || instant(a.at) > now || !day(a.through) || a.through > pacificDay(instant(a.at))) return incomplete("Check the report dates.");
  if (stale(a, now)) return { state: "old", why: "The report needs a fresh read." };
  if (!a.campaigns || !a.ads || a.campaigns.some(c => c.on === null || c.kind === null) || a.ads.some(ad => ad.on === null || !ad.id.trim()) || new Set(a.ads.map(ad => ad.id)).size !== a.ads.length) return incomplete("Campaign or ad data is missing.");
  if (!distinctCampaigns(a.campaigns)) return incomplete("Campaign rows may be duplicated.");
  const live = a.campaigns.filter(c => c.on === true), ads = a.ads.filter(ad => ad.on === true);
  if (!live.length && !ads.length && a.sales.count !== null && a.sales.count > 0) return incomplete("Campaign and sale counts don’t match.");
  if (!live.length && !ads.length) return { state: "noads", why: "No ads are running in the latest read." };
  if (!live.length || !ads.length) return incomplete("Campaign and ad status don't match.");
  // The ad rows have no objective/attribution key. Don't mix message ads with lead ads.
  if (live.some(c => c.kind !== "leads")) return incomplete("Lead and chat ads need separate reports.");
  if (a.campaigns.some(c => c.kind === "leads" && (c.spent === null || c.results === null || (c.spent === 0 && c.results > 0))) ||
      live.some(c => c.budget === null || c.shown === null || c.taps === null || c.taps > c.shown || c.results! > c.taps) ||
      ads.some(ad => ad.spent === null || ad.leads === null || ad.shown === null || (ad.spent === 0 && ad.leads > 0) || ad.leads > ad.shown)) return incomplete("Some ad numbers are missing or don't match.");
  const r = lastDays(a, 3);
  if (!r || r.spent === null || r.leads === null || (r.spent === 0 && r.leads > 0)) return incomplete("Need all 3 days of spend and leads.");
  const leads = countTotal(live, c => c.results), adLeads = countTotal(ads, ad => ad.leads);
  const shown = countTotal(live, c => c.shown), adShown = countTotal(ads, ad => ad.shown);
  const campaignSpend = total(live, c => c.spent), adSpend = total(ads, ad => ad.spent);
  // Running ads may be a subset of their campaigns (paused ads also contribute to campaign totals).
  // Their reported totals cannot exceed the corresponding campaign totals; don't require equality.
  if (leads === null || adLeads === null || shown === null || adShown === null || campaignSpend === null || adSpend === null ||
      adLeads > leads || adShown > shown || adSpend > campaignSpend + Math.max(.01, .005 * (ads.length + live.length))) return incomplete("Ad and campaign totals don’t match.");
  const allLeads = countTotal(a.campaigns.filter(c => c.kind === "leads"), c => c.results), allSpend = total(a.campaigns, c => c.spent);
  if (allLeads === null || r.leads > allLeads || (allSpend !== null && r.spent > allSpend + .01)) return incomplete("The 3-day totals don’t match the campaign history.");
  if (a.sales.count === null || a.sales.count > leads || !matchingSales(a)) return incomplete("Need matching lead and sale counts.");
  if (usual(a) === null) return incomplete("Need more lead cost data.");
  return { state: "ready", why: "" };
}
/** Today's call; even direct callers cannot bypass freshness/completeness. */
export function callNow(a: Ads, now: number = Date.now()): CallNow {
  const state = readiness(a, now);
  if (state.state !== "ready") return blockedCall(state);
  // The gate above guarantees these values were read and the last three days are complete.
  const u = usual(a)!, r = lastDays(a, 3)!, spent = r.spent!, leads = r.leads!;
  const off = a.ads!.filter(x => x.on && judge(x, u) === "off").length, turn = off ? `Turn off ${off} ${off === 1 ? "ad" : "ads"}.` : "";
  const cost = each(spent, leads), said = `${usd(spent)} and ${leads} ${leads === 1 ? "lead" : "leads"} in 3 days. A lead usually costs you ${perLead(u)}.`;
  if (cost === null) return spent >= u * 1.5 || turn ? { head: "Hold the budget.", next: turn || "Swap in new images.", why: said } : { head: "Leave it alone.", next: turn, why: said + " Too early to judge." };
  if (cost > u * 1.5) return { head: "Hold the budget.", next: turn || "Swap in new images.", why: said };
  if (leads >= 3 && cost <= u * .7) {
    if (a.sales.count === 0) return { head: "Hold the budget.", next: "Check lead follow-up.", why: "No sales recorded from running lead campaigns." };
    if (turn) return { head: "Hold the budget.", next: turn, why: said };
    return { head: "Review a small budget increase.", next: "Check current sales first. No more than 20 percent.", why: `${share(leadToSale(a))} of running campaign leads bought (not just these 3 days). ${usd(spent)} for ${leads} leads in 3 days.` };
  }
  return { head: turn ? "Hold the budget." : "Keep it running.", next: turn, why: said };
}

function blockedCall(s: Readiness): CallNow {
  if (s.state === "waiting") return { head: "Waiting for data.", next: "Check back after the first successful read.", why: s.why };
  if (s.state === "old") return { head: "Wait for current data.", next: "Do not change budgets based on this snapshot.", why: s.why };
  if (s.state === "noads") return { head: "Check your campaigns.", next: "Confirm whether your ads should be paused.", why: s.why };
  return { head: "Wait for complete data.", next: "Keep budgets unchanged.", why: s.why };
}
export function brief(a: Ads | null, now: number): CallNow {
  return a ? callNow(a, now) : blockedCall(readiness(null, now));
}
export function adSuggestion(a: Ads | null, ad: Ad, now: number): Say {
  return a && readiness(a, now).state === "ready" && ad.on === true ? judge(ad, usual(a)) : "paused";
}

export type Step = { name: string; n: number | null; of: number | null };
export const countTotal = <T,>(l: T[], f: (x: T) => number | null) => count(total(l, f));
const matchingSales = (a: Ads) => a.sales.count !== null && (a.sales.allTime === null || a.sales.count <= a.sales.allTime);
const rate = (n: number | null, d: number | null) => n !== null && d !== null && n <= d ? each(n, d) : null;
const runningLeads = (a: Ads | null) => a?.campaigns && distinctCampaigns(a.campaigns) && a.campaigns.every(c => c.on !== null && c.kind !== null) ? a.campaigns.filter(c => c.on && c.kind === "leads") : [];
/** Uses only the documented matching active-campaign cohort, never all-time sales or 3-day leads. */
export function leadToSale(a: Ads | null): number | null {
  const l = runningLeads(a);
  return a && l.length && matchingSales(a) ? rate(a.sales.count, countTotal(l, c => c.results)) : null;
}
/** Shown, tapped, lead, sale for the lead campaigns that are on. All four steps always show. */
export function funnel(a: Ads | null): Step[] {
  const l = runningLeads(a), sum = (f: (c: Campaign) => number | null) => l.length ? countTotal(l, f) : null;
  const n = [sum(c => c.shown), sum(c => c.taps), sum(c => c.results), a && l.length ? a.sales.count : null];
  const validPair = (top: (c: Campaign) => number | null, bottom: (c: Campaign) => number | null) =>
    l.every(c => top(c) !== null && bottom(c) !== null && top(c)! <= bottom(c)!);
  const shares = [null, validPair(c => c.taps, c => c.shown) ? rate(n[1], n[0]) : null,
    validPair(c => c.results, c => c.taps) ? rate(n[2], n[1]) : null, leadToSale(a)];
  return ["Saw it", "Tapped", "Became a lead", "Bought"].map((name, i) => ({ name, n: n[i], of: shares[i] }));
}
export const share = (x: number | null) => x === null ? NONE : (x * 100).toFixed(1) + "%";
/** Old read time OR old reporting day; a newly copied old report is still old. */
export const stale = (a: Ads, now: number) => now - instant(a.at) > 36 * 36e5 || a.through < shift(pacificDay(now), -1);
/** Calendar days on this device, so it always agrees with the date beside it. */
export const daysAgo = (iso: string, now: number) => { const d = new Date(iso), t = new Date(now); return Math.round((Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) - Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5); };

/** Rank measured costs first, then ads with no calculable lead cost. Missing never means zero. */
export function byLeadCost(ads: Ad[]): Ad[] {
  return [...ads].sort((a, b) => {
    const ac = leadCost(a.spent, a.leads), bc = leadCost(b.spent, b.leads);
    if (ac !== null && bc !== null) return ac - bc || (b.leads ?? 0) - (a.leads ?? 0);
    if (ac !== null) return -1;
    if (bc !== null) return 1;
    return (b.spent ?? -1) - (a.spent ?? -1);
  });
}

/** Checklist IDs identify existing rows; never guess an ID or change an ambiguous/malformed row. */
export function canTickFix(doc: Record<string, unknown> | null | undefined, id: string): boolean {
  if (!id.trim() || !Array.isArray(doc?.fixes)) return false;
  const matches = doc.fixes.filter(f => row(f) && f.id === id);
  return matches.length === 1 && !!str(matches[0].title) && (matches[0].done == null || typeof matches[0].done === "string");
}

/** Only a uniquely identified, unchanged task can be marked. Preserve every other raw field/row. */
export function patchFixDone(doc: Record<string, unknown> | null, id: string, expected: string, done: string, displayed?: Fix): { fixes: unknown[] } {
  if (!canTickFix(doc, id)) throw new Error("Task unavailable");
  const fixes = doc!.fixes as unknown[], target = fixes.find(f => row(f) && f.id === id) as Record<string, unknown>;
  if (str(target.done) !== expected || (displayed && (str(target.title) !== displayed.title || str(target.why) !== displayed.why || day(target.by) !== displayed.by))) throw new Error("Task changed");
  return { fixes: fixes.map(f => f === target ? { ...target, done } : f) };
}
