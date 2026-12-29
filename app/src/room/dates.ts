// Post dates are plain days ("2027-01-06") in the viewer's own time zone, so a post never slides to the day before.
export const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const day = (s: string) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
export const isDay = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && ymd(day(s)) === s;
export const plus = (s: string, n: number) => { const d = day(s); d.setDate(d.getDate() + n); return ymd(d); };
/** The Monday on or before a day. */
export const monday = (s: string) => plus(s, -((day(s).getDay() + 6) % 7));
/** Every day the month's calendar shows, Monday to Sunday. */
export function monthDays(year: number, month: number): string[] {
  const last = ymd(new Date(year, month + 1, 0)), out: string[] = [];
  for (let d = monday(ymd(new Date(year, month, 1))); d <= last || out.length % 7; d = plus(d, 1)) out.push(d);
  return out;
}
export const say = (s: string, how: Intl.DateTimeFormatOptions) => day(s).toLocaleDateString("en-US", how);
export const long = (s: string) => say(s, { weekday: "long", month: "long", day: "numeric" });
/** "today", "tomorrow", "Thursday" or "Thu, Jan 14". */
export function near(s: string, today: string): string {
  if (s === today) return "today";
  if (s === plus(today, 1)) return "tomorrow";
  if (s === plus(today, -1)) return "yesterday";
  return s > today && s < plus(today, 7) ? say(s, { weekday: "long" }) : say(s, { weekday: "short", month: "short", day: "numeric" });
}
