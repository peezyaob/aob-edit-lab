import { ago as agoRaw } from "./inbox";
import type { Script } from "./scripts";
import { KIND, PILLARS, scriptText } from "./scripts";

// "Everything about this video" for one script: a port of the classic records() / recOf("s") / recordBox.
// Reads only. Rows with an empty value are left out, the same as the classic kv().
type AnyDoc = Record<string, any> & { id: string };
export type RecData = { videos: AnyDoc[]; cars: AnyDoc[]; ideas: AnyDoc[]; cal: Record<string, any> | null; styles: AnyDoc[] };
export type RecGroup = { title: string; rows: [string, string][]; script?: string[]; note?: string };

const TZ = "America/Los_Angeles";
const BASE_LAYOUTS: [string, string][] = [["full", "Full frame"], ["split", "Split explainer"], ["raw", "Raw style"]];
const JOBS: Record<string, string> = { reach: "Reach new people", trust: "Build trust", lead: "Get leads with a comment keyword", offer: "Sell Standard Access" };
const norm = (s: unknown) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const okId = (x: unknown) => typeof x === "string" && /^[A-Za-z0-9_-]{6,200}$/.test(x);
const fmtDay = (d: Date) => { try { return new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric" }).format(d); } catch { return d.toDateString(); } };
const fmtTime = (d: Date) => { try { return new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }).format(d); } catch { return ""; } };
const mmss = (t: unknown) => { const n = Math.max(0, Math.round(Number(t) || 0)); return Math.floor(n / 60) + ":" + ("0" + n % 60).slice(-2); };
const hoursSince = (t: unknown) => { const d = new Date(String(t)); return isNaN(+d) ? 1e9 : (Date.now() - d.getTime()) / 3600000; };
const ago = (t: unknown) => agoRaw(String(t));
const mb = (n: unknown) => { const x = Number(n) || 0; return (x / 1048576).toFixed(x > 10485760 ? 0 : 1) + " MB"; };

function needsDirectorRetry(v: AnyDoc) {
  if (!v || v.source === "personal" || !v.upload || !v.upload.done) return false;
  return !v.directorStatus || v.directorStatus === "needs_retry" || v.directorStatus === "analyzing" || (!v.directorPlan && v.directorStatus === "ready");
}
const needsYou = (v: AnyDoc) => (v.turn === "you" && v.stage !== "posted" && v.stage !== "dropped") || needsDirectorRetry(v);

function upInfo(v: AnyDoc): string | null {
  if (v.engineId) return "Received by the Editor.";
  if (!(v.stage === "dropped" && v.code)) return null;
  if (v.upload && v.upload.done) return hoursSince(v.upload.at) > 20
    ? "Uploaded " + ago(v.upload.at) + ", but the Editor has not started on it. Tell Claude so it can check the Editor's last run."
    : "Uploaded " + ago(v.upload.at) + ". " + mb(v.upload.bytes) + " arrived and was checked. The Editor starts on it at its next run, 10:17am or 5:17pm.";
  if (!v.sentAt) return "Waiting for your clip.";
  return hoursSince(v.sentAt) > 20
    ? "You opened the Drop Box " + ago(v.sentAt) + ", but the Editor has not found this clip. Upload it again and paste the code in the note box."
    : "You opened the Drop Box " + ago(v.sentAt) + ". Not confirmed yet. The Editor confirms it on its next run, 10:17am or 5:17pm.";
}

function usualViews(videos: AnyDoc[]) {
  const now = Date.now();
  const a = videos.filter(x => { const d = x.debrief; return x.source !== "personal" && d && typeof d === "object" && d.views != null && isFinite(Number(d.views)) && (!d.at || now - new Date(d.at).getTime() < 90 * 86400000); })
    .map(x => Number(x.debrief.views)).sort((p, q) => p - q);
  if (a.length < 3) return null;
  const m = a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2;
  return m > 0 ? m : null;
}
function multText(v: AnyDoc, videos: AnyDoc[]) {
  const d = v.debrief, mid = usualViews(videos);
  if (!mid || !d || d.views == null || !isFinite(Number(d.views))) return "";
  const x = Number(d.views) / mid; return (x >= 10 ? Math.round(x) : Math.round(x * 10) / 10) + "x your usual";
}

/** Classic recOf("s", id): the first (by id) non-personal video made from this script, its idea and its carousel. */
export function recordFor(s: Script, d: RecData) {
  const video = [...d.videos].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0).find(v => v.source !== "personal" && String(v.scriptId || "") === String(s.id)) || null;
  if (!video && s.status === "skipped") return null;
  const idea = d.ideas.find(i => String(i.scriptId || "") === String(s.id)) || null;
  const t = norm(s.title);
  const car = d.cars.find(c => String(c.scriptId || "") === String(s.id) || (t && norm(c.from) === t)) || null;
  const title = String((video && video.title) || s.title || (idea && idea.text) || "Untitled").slice(0, 90);
  return { video, script: s, idea, car, title };
}

const rows = (r: [string, unknown][]): [string, string][] => r.filter(x => x[1] != null && x[1] !== "").map(x => [x[0], String(x[1])]);

/** Classic recordBox groups: Content, Production, Editing, Distribution, Performance. */
export function recordGroups(s: Script, data: RecData): RecGroup[] | null {
  const r = recordFor(s, data); if (!r) return null;
  const v: AnyDoc = r.video || ({ id: "" } as AnyDoc), c = r.car;
  const db = v.debrief && typeof v.debrief === "object" ? v.debrief : {};
  const vs: AnyDoc[] = Array.isArray(v.variants) ? v.variants : [], nts: AnyDoc[] = Array.isArray(v.notes) ? v.notes : [];
  const pick = vs.find(x => v.pickedVariant && String(x.name || x.label || "") === String(v.pickedVariant)) || vs.find(x => x && x.rec === true) || vs[0] || null;
  const up = r.video ? upInfo(v) : null;
  const lay: Record<string, string> = {}; BASE_LAYOUTS.concat(data.styles.map(x => [x.id, String(x.name || "Saved style")] as [string, string])).forEach(l => { lay[l[0]] = l[1]; });
  const hit = (data.cal && Array.isArray(data.cal.upcoming) ? data.cal.upcoming as AnyDoc[] : [])
    .filter(x => norm(x.title) === norm(r.title) && new Date(x.at).getTime() > Date.now()).sort((a, b) => String(a.at).localeCompare(String(b.at)))[0];
  const personal = v.source === "personal", posted = v.stage === "posted";
  const status = posted ? "Posted" : hit ? "Scheduled for " + fmtDay(new Date(hit.at)) + " " + fmtTime(new Date(hit.at)) : v.pickedVariant ? "Approved. Goes out at the next slot." : r.video ? "Not approved yet" : "No video yet";
  const done = nts.filter(n => n.done).length, g = v.gate || s.gate;
  const sAny = s as Script & Record<string, any>;
  const groups: RecGroup[] = [
    { title: "Content", rows: rows([["Idea", r.idea && String(r.idea.text || "").slice(0, 160)], ["Pillar", PILLARS[String(s.pillar)]], ["Topic", v.topic || s.topic],
      ["Hook", (pick && pick.hook) || s.onScreenHook || s.hook], ["Ask", s.cta], ["Goal", JOBS[v.job || sAny.job]], ["Format", KIND[String(v.kind || s.kind)]]]),
      script: scriptText(s) },
    { title: "Production", rows: rows([["Footage", up ? up : (r.video ? "" : "Not filmed yet")], ["Editor's read", v.suggest && String(v.suggest.seen || "").slice(0, 220)],
      ["Style", (v.draft && v.draft.styleName) || lay[v.layout]], ["Color", v.color === "grade" ? "Light grade" : v.color === "original" ? "Original phone color" : ""],
      ["Hook effect", v.draft && v.draft.fxName], ["Visuals", Array.isArray(v.visuals) && v.visuals.length ? v.visuals.length + " picked" : ""], ["Length", v.lengthSec ? mmss(v.lengthSec) : ""]]) },
    { title: "Editing", rows: rows([["Draft", v.draft ? "Draft " + (Number(v.draft.n) || 1) + " of up to 3" : ""], ["Versions", vs.length ? vs.map(x => String(x.label || x.name || "")).join(", ") : ""],
      ["Your pick", pick && v.pickedVariant ? String(pick.label || pick.name) : ""],
      ["Approval", v.approved && v.approved.variants ? "Approved " + fmtDay(new Date(v.approved.variants)) : (r.video && needsYou(v) ? "Waiting on you" : "")],
      ["Changes", (nts.length ? done + " of " + nts.length + " notes applied" : "") + (v.retest ? (nts.length ? ". " : "") + "Tighter cut made" : "")],
      ["Safety check", g && g.verdict ? (g.verdict === "FIX" ? "Needs a look" : "Passed") : ""]]) },
    { title: "Distribution", rows: rows([["Status", status], ["Post date", v.postDate || s.postDate],
      ["Goes to", personal ? "Nowhere. Personal video." : (r.video ? "Instagram as a Trial Reel first. TikTok, YouTube, Facebook and Threads at the same slot." : "")],
      ["Promotion", posted && !personal ? "Instagram shares a Trial Reel with your followers on its own if it does well." : ""],
      ["Caption", pick && pick.caption ? String(pick.caption).slice(0, 160) + (String(pick.caption).length > 160 ? "..." : "") : ""],
      ["Cover", pick && okId(pick.cover) ? "Ready" : ""], ["Stories", Array.isArray(v.stories) && v.stories.length ? v.stories.length + " frames ready" : ""],
      ["Carousel", c ? String(c.title || "Carousel") + " · " + (c.status === "posted" ? "posted" : c.pickedVersion ? "picked" : "waiting on your pick") : ""], ["Winner so far", v.winner]]) },
    { title: "Performance", rows: rows([["Views", db.views != null ? Number(db.views).toLocaleString() : ""], ["Against your usual", r.video ? multText(v, data.videos) : ""],
      ["Watch time", db.avgWatch], ["Skip rate", db.skipRate], ["Saves", db.saves], ["Shares", db.shares], ["Comments", db.comments], ["Follows", db.follows],
      ["Leads", posted ? "Not tracked per video yet" : ""], ["The read", db.read]]),
      note: db.views == null ? (posted ? "Numbers land here about 48 hours after it posts." : "No numbers until it posts.") : undefined },
  ];
  return groups.filter(gp => gp.rows.length || gp.script?.length || gp.note);
}
