// The search box that also answers. Plain word rules, no AI: the screen says so. This file only reads what it is given and
// says what could be done; Assistant.tsx does it, on a tap. Tested in tests/unit/assistant.test.ts.
import { decisionsOf, visible } from "./decide.ts";
import { candidates, checkIns, readClip, readPlan, readRender, type Row } from "./health.ts";

type Card = Parameters<typeof readPlan>[0];
type AnyDoc = Record<string, any> & { id: string };
export type Where = "home" | "videos" | "scripts" | "postkit" | "carousels" | "designs" | "calendar" | "brand" | "library" | "effects" | "sounds" | "favorites" | "templates" | "presets" | "fonts" | "phone" | "decide" | "results" | "ads" | "team" | "spend" | "health"
  | "upload" | "music" | "script" | "design" | "start" | "scenes" | "thumbnail" | "create";
export type Act = { go: "place"; to: Where } | { go: "video"; id: string } | { go: "change"; id: string; words: string } | { go: "script"; id: string; filmed: boolean }
  | { go: "carousel"; id: string } | { go: "design"; id: string } | { go: "idea"; text: string } | { go: "note"; to: string; text: string };
export type Option = { key: string; icon: string; title: string; detail: string; act: Act };
/** `live`: the renders have to be asked for before this can be answered in full. */
export type Answer = { say: string; options: Option[]; live?: "making" | "failed" };
export type Status = (v: AnyDoc) => { label: string; group: string };
export type LabData = { videos: AnyDoc[]; scripts: AnyDoc[]; cars: AnyDoc[]; designs?: { id: string; name: string }[]; inbox?: AnyDoc[] | null; later?: Record<string, number>; status: Status };

const mmss = (t: unknown) => { const n = Math.max(0, Math.round(Number(t) || 0)); return Math.floor(n / 60) + ":" + ("0" + n % 60).slice(-2); };
const count = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const titleOf = (d: AnyDoc, none = "Untitled video") => String(d.title || none);

// The classic "Search clips, scripts and notes" (index.html renderGlobalSearch / searchText), same matching and order:
// videos by title, topic, stage, source, kind, their script's title and note text; each matching note; scripts (not skipped)
// by title, topic, hook, body and questions; carousels by title, topic, from. Designs on this device were added in the Studio.
export type Hit = Option & { kind: "Clip" | "Note" | "Script" | "Carousel" | "Design" };
function searchWith(match: (hay: string) => boolean, d: Pick<LabData, "videos" | "scripts" | "cars" | "designs">): Hit[] {
  const hits: Hit[] = [], has = (...x: unknown[]) => match(x.join(" ").toLowerCase());
  d.videos.forEach(v => {
    const sc = d.scripts.find(x => String(x.id) === String(v.scriptId)), notes: AnyDoc[] = Array.isArray(v.notes) ? v.notes : [], title = titleOf(v, "Untitled clip");
    if (has(v.title, v.topic, v.stage, v.source, v.kind, sc && sc.title, notes.map(n => String(n && n.text || "")).join(" ")))
      hits.push({ key: "v" + v.id, kind: "Clip", icon: "video", title, detail: ["Clip", sc ? String(sc.title) : "", String(v.stage || "")].filter(Boolean).join(" · "), act: { go: "video", id: v.id } });
    notes.forEach((n, i) => { if (has(n && n.text || "")) hits.push({ key: `n${i}-${v.id}`, kind: "Note", icon: "marker", title, detail: `Note · ${mmss(n.t)} · ${String(n.text || "")}`, act: { go: "video", id: v.id } }); });
  });
  d.scripts.filter(s => s.status !== "skipped" && has(s.title, s.topic, s.hook, [s.body || ""].flat().join(" "), [s.questions || ""].flat().join(" ")))
    .forEach(s => hits.push({ key: "s" + s.id, kind: "Script", icon: "script", title: titleOf(s, "Untitled script"), detail: ["Script", String(s.topic || s.status || "")].filter(Boolean).join(" · "), act: { go: "script", id: s.id, filmed: s.status === "filmed" } }));
  d.cars.filter(c => has(c.title, c.topic, c.from))
    .forEach(c => hits.push({ key: "c" + c.id, kind: "Carousel", icon: "carousel", title: titleOf(c, "Untitled carousel"), detail: `Carousel · ${String(c.topic || "Publishing")}`, act: { go: "carousel", id: c.id } }));
  (d.designs || []).filter(x => has(x.name))
    .forEach(x => hits.push({ key: "d" + x.id, kind: "Design", icon: "image", title: x.name || "Untitled design", detail: "Design on this device", act: { go: "design", id: x.id } }));
  return hits;
}
export function searchLab(text: string, d: Pick<LabData, "videos" | "scripts" | "cars" | "designs">): Hit[] {
  const q = text.trim().toLowerCase(); return q ? searchWith(hay => hay.indexOf(q) >= 0, d) : [];
}

// ---- words ----
const SMALL = new Set("a an the my our your this that it its is are was be of on in for to with about called named and one video videos clip reel edit version script carousel design please".split(" "));
const words = (s: string) => s.toLowerCase().replace(/['"]/g, "").split(/[^a-z0-9%$]+/).filter(Boolean);
const telling = (s: string) => words(s).filter(w => !SMALL.has(w));
/** iPhones type curly quotes. Same length, so positions still line up. */
const plain = (s: string) => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
const start = (s: string) => s.trim().replace(/\s+/g, " ").replace(/^(hey|ok|please|can you|could you|i want to|i need to|i'd like to|let's|lets|let me)[ ,]+/i, "");
const tidy = (s: string) => start(s).replace(/[\s?!.]+$/, "");

/** Every telling word has to be in the title, whole or as the start of a word ("util" finds "utilization"). */
export function videosNamed(name: string, videos: AnyDoc[]): AnyDoc[] {
  const want = telling(name); if (!want.length) return [];
  return videos.filter(v => { const t = words(titleOf(v, "")); return want.every(w => t.some(x => x === w || (w.length > 3 && x.startsWith(w)))); });
}

// ---- places ----
const PLACES: [Where, string, string, string[]][] = [
  ["home", "Home", "home", ["home", "today"]], ["videos", "Projects", "projects", ["videos", "projects", "video library", "pipeline", "clips", "drafts", "archive", "archived", "archived videos", "archived projects"]], ["scripts", "Scripts", "script", ["scripts", "ideas", "film day", "teleprompter"]],
  ["postkit", "Post kit", "captions", ["post kit", "trial hooks", "trial reels", "trials", "captions", "post captions", "hashtags", "prompts"]], ["sounds", "Sounds", "audio", ["sounds", "sound pool", "sound effects"]],
  ["carousels", "Carousels", "carousel", ["carousels"]], ["calendar", "Calendar", "calendar", ["calendar", "content calendar", "posting calendar", "schedule"]],
  ["brand", "Voice and preferences", "assets", ["voice and preferences", "brand", "brands", "brand profile", "brand profiles", "brand color", "brand colors", "brand colours", "logo", "house style", "style rotation", "creator profile", "story bank", "playbook", "guides"]], ["library", "Footage", "assets", ["library", "b-roll", "broll", "b roll", "keywords", "freebies", "vault", "old videos"]],
  ["effects", "Effects", "effects", ["effects"]], ["phone", "This device", "video", ["this device", "this phone", "phone videos"]], ["decide", "Decisions", "check", ["decisions", "decide", "inbox", "messages", "intelligence"]],
  ["results", "Growth", "chart", ["growth", "results", "scoreboard", "analytics", "stats", "numbers"]], ["ads", "Ads", "chart", ["ads", "my ads", "facebook ads", "meta ads", "ad spend", "ads dashboard", "funnel"]], ["team", "Team", "team", ["team", "check-ins", "weekly report", "learn from this"]], ["spend", "AI clips", "video", ["ai clips", "ai clip", "cinematic effect", "cinematic effects", "higgsfield", "runway"]],
  ["health", "Health", "chart", ["health", "render health"]], ["design", "Design studio", "image", ["design studio"]], ["designs", "Designs", "image", ["designs", "my designs", "saved designs"]],
  ["favorites", "Favorites", "marker", ["favorites", "favourites", "saved"]], ["templates", "Templates", "effects", ["templates", "video styles"]], ["presets", "Presets", "effects", ["presets", "looks"]], ["fonts", "Fonts", "assets", ["fonts", "type"]],
];
const MAKES: [Where, string, string, string[]][] = [
  ["script", "Write a script", "script", ["script"]], ["music", "Start a music video", "music", ["music video"]], ["upload", "Upload a video", "upload", ["video", "edit", "reel", "clip", "clips", "footage"]],
  ["start", "Start a project", "plus", ["project", "podcast", "podcast episode", "commercial", "ad"]], ["design", "Open the design studio", "image", ["design", "cover", "quote", "carousel"]], ["spend", "Ask for an AI clip", "video", ["ai clip"]], ["create", "Catch an idea", "idea", ["idea"]],
  ["scenes", "Plan scenes for a video", "image", ["storyboard", "scenes", "shot list"]], ["thumbnail", "Design a thumbnail", "image", ["thumbnail"]],
];
const place = ([to, label, icon]: [Where, string, string, string[]], title = "Open " + label): Option => ({ key: "p-" + to + title, icon, title, detail: "Go there", act: { go: "place", to } });
function placeFor(low: string): Option | null {
  const make = /^(?:new|start|make|create|write|begin|add|upload)(?: me)?(?: an?| my| the| some)?(?: new)? (.+)$/.exec(low);
  if (make) for (const m of MAKES) if (m[3].some(a => make[1] === a || new RegExp(`^${a} (?:about|for|on|from|with)\\b`).test(make[1]))) return place(m, m[1]);
  const alone = !make && MAKES.find(m => ["start", "scenes", "thumbnail"].includes(m[0]) && m[3].includes(low.replace(/^(?:my|the|an?) /, "")) && low !== "project"); if (alone) return place(alone, alone[1]);
  if (low === "upload" || low === "create") return low === "upload" ? place(MAKES[2], MAKES[2][1]) : { ...place(MAKES[6], "Open Create") };
  const open = low.replace(/^(?:open|go to|go|show me|show|take me to|take me|see|view|check|bring up) /, "").replace(/^(?:my|the|your) /, "");
  const hit = PLACES.find(p => p[3].includes(open)); return hit ? place(hit) : null;
}

// ---- a change to a video ----
const VERB = /^(make|change|use|add|remove|take out|cut|drop|turn|put|swap|replace|shorten|trim|speed up|slow down|fix|lower|raise|tighten|redo|less|more|fewer|no|bigger|smaller|louder|quieter|brighter|darker)\b/i;
const NEW_THING = /^(make|add|start|create)( me)?( an?)?( new)? (carousel|campaign|script|cover|thumbnail|design|video|project|music video|idea|to-?do|quote|post|reel|podcast|commercial|ad|storyboard|shot list)\b/i;
const EDITS = /caption|text|hook|zoom|\bcuts?\b|pace|pacing|fast|slow|music|sound|colou?r|grade|effect|intro|opening|ending|b-?roll|font|transition|loud|volume|bigger|smaller|shorter|longer|brighter|darker/i;
export const canChange = (v: AnyDoc) => !!v.upload?.id && !!v.directorPlan?.versions?.length;
/** Splits "make the captions bigger on street rep" into what to change and which video. */
export function changeAsk(text: string, videos: AnyDoc[]): { words: string; videos: AnyDoc[] } | null {
  const t = text.replace(/^(ask|tell|have|get) the (ai )?director (to )?/i, ""), directed = t !== text;
  const colon = /^(.{3,90}?)\s*:\s+(.{3,})$/.exec(t), named = colon ? videosNamed(colon[1], videos) : [];
  if (colon && named.length && EDITS.test(colon[2])) return { words: colon[2], videos: named };
  if ((!directed && !VERB.test(t)) || NEW_THING.test(t)) return null;
  let best: { words: string; videos: AnyDoc[] } | null = null, most = 0;
  for (const m of t.matchAll(/ (?:on|in|for|to|of) /gi)) {
    const tail = t.slice(m.index! + m[0].length), found = videosNamed(tail, videos), n = telling(tail).length;
    if (found.length && n > most) { most = n; best = { words: t.slice(0, m.index).trim(), videos: found }; }
  }
  return best || (directed || (words(t).length > 1 && EDITS.test(t)) ? { words: t, videos: [] } : null);
}

// ---- answers ----
export const TEAM: Record<string, string> = { don: "Don", editor: "the Editor", stan: "Stan", joan: "Joan", all: "everyone" };
const guess = (t: string) => /carousel|slide/i.test(t) ? "stan" : /script|hook|story|topic|write/i.test(t) ? "don" : /week|report|plan|schedule|calendar|posting/i.test(t) ? "joan" : /video|edit|caption|cut|clip|cover|render|reel/i.test(t) ? "editor" : "all";
const noteTo = (to: string, text: string, title = `Send this to ${TEAM[to]} as a note`): Option => ({ key: "note-" + to, icon: "team", title, detail: "You check it first. Nothing goes out yet.", act: { go: "note", to, text } });
const ideaOf = (text: string): Option => ({ key: "idea", icon: "idea", title: "Save this idea", detail: `“${text}” goes to Don, who turns ideas into scripts`, act: { go: "idea", text } });

function needs(d: LabData, now: number): Answer {
  const all = decisionsOf(d.videos as never, d.cars, d.scripts), shown = visible(all, d.later || {}, now), off = all.length - shown.length, unread = (d.inbox || []).filter(m => !m.read).length;
  const options: Option[] = shown.map(x => ({ key: x.key, icon: "check", title: x.what, detail: `${x.title} · ${x.blocks}`,
    act: x.videoId ? { go: "video", id: x.videoId } : x.kind === "carousel" ? { go: "carousel", id: x.carouselId! } : { go: "place", to: "scripts" } }));
  if (unread) options.push({ key: "inbox", icon: "team", title: `Read ${count(unread, "new message")}`, detail: "From your team", act: { go: "place", to: "decide" } });
  return { options, say: [options.length ? `${count(shown.length, "decision")} waiting on you${unread ? ` and ${count(unread, "new message")}` : ""}.` : d.inbox === null ? "No decisions are waiting on you." : "Nothing is waiting on you.", d.inbox === null ? "Your messages didn't load." : "", off ? `${off} put off until tomorrow.` : ""].filter(Boolean).join(" ") };
}
function which(d: LabData, words: string): Answer {
  const can = d.videos.filter(canChange).slice(0, 5);
  return can.length ? { say: "Which video is that for?", options: can.map(v => change(v, words)) } : { say: "No video has versions to change yet.", options: [noteTo("editor", words)] };
}
const change = (v: AnyDoc, words: string): Option => canChange(v)
  ? { key: "ch" + v.id, icon: "edit", title: `Ask for a change on “${titleOf(v)}”`, detail: `Opens it with “${words}” filled in. You send it.`, act: { go: "change", id: v.id, words } }
  : { key: "v" + v.id, icon: "video", title: `Open “${titleOf(v)}”`, detail: "It has no versions yet, so there is nothing to change", act: { go: "video", id: v.id } };

/** An answer, then anything the plain search finds for the same words, so a title that sounds like a question is never hidden. */
export const withFound = (a: Answer, found: Option[]): Answer => { const extra = found.filter(f => !a.options.some(o => o.key === f.key)); return extra.length ? { ...a, options: [...a.options, ...extra] } : a; };

/** What the words mean, from fixed rules. The options are never carried out here. */
export function understand(input: string, d: LabData, now = Date.now()): Answer {
  const found = searchLab(plain(input), d); return withFound(read(input, d, now, found), found.slice(0, 14));
}
function read(input: string, d: LabData, now: number, exact: Hit[]): Answer {
  const raw = plain(input).trim(), full = start(raw), t = tidy(raw), low = t.toLowerCase(); if (!t) return { say: "", options: [] };
  // Two words on their own ("credit problems") are a search when something has them; only then a question.
  const asks = /^(what|whats|which|anything|any|did|is|are|has|have|show|why|where)\b/.test(low) || (words(low).length < 3 && !exact.length);

  const idea = /^(?:(?:new|save|catch|capture|add)(?: an?| this| my)? idea|idea)(?:\s*[:,-]\s*|\s+)(.{3,})$/i.exec(full);
  if (idea) return { say: "", options: [ideaOf(idea[1])] };
  const note = /^(?:tell|ask|message|remind|note to|send (?:a )?note to)\s+(?:my |the )?(don|editor|stan|joan|team|everyone|everybody)\b[\s,:]*(?:that |to )?(.*)$/i.exec(full);
  if (note) {
    const who = note[1].toLowerCase(), to = who in TEAM ? who : "all", ch = note[2] ? changeAsk(tidy(note[2]), d.videos) : null;
    return { say: "", options: [noteTo(to, note[2], note[2] ? undefined : `Write a note to ${TEAM[to]}`), ...(ch?.videos.slice(0, 3).map(v => change(v, ch.words)) || [])] };
  }
  if (/\bneeds? me\b|waiting (on|for) me|(need|have|got|should i|supposed) to do\b|should i do\b|^what('s| is|s)? next$|\bneeds? my\b/.test(low)) return needs(d, now);
  if (asks && /\brender(ing|s)?\b|being (edited|made)|in production|in progress/.test(low) && !/fail|broke|stuck/.test(low)) return { say: "", options: [], live: "making" };
  if (asks && /\bfail(ed|ing|s)?\b|\bbroke(n)?\b|\bstuck\b|went wrong|\berrors?\b|didn't (render|work)|\bproblems?\b/.test(low)) return { say: "", options: [], live: "failed" };
  if (asks && /\bfilm\b/.test(low)) {
    const l = d.scripts.filter(s => s.status === "new" && s.approved);
    return { say: l.length ? `${count(l.length, "approved script")} ready to film.` : "No approved script is waiting to be filmed.", options: l.slice(0, 14).map(s => ({ key: "s" + s.id, icon: "script", title: titleOf(s, "Untitled script"), detail: "Script approved to film", act: { go: "script", id: s.id, filmed: false } })) };
  }
  if ((asks && /ready to post|can i post/.test(low)) || (!exact.length && /^(?:videos? |clips? )?ready to post$/.test(low))) {
    const l = d.videos.filter(v => d.status(v).label === "Ready to post");
    return { say: l.length ? `${count(l.length, "video")} ready to post.` : "No video is ready to post.", options: l.slice(0, 14).map(v => ({ key: "v" + v.id, icon: "video", title: titleOf(v), detail: "Pick the version to post", act: { go: "video", id: v.id } })) };
  }

  const out: Option[] = [], go = placeFor(low), ch = go ? null : changeAsk(t, d.videos);
  if (go) out.push(go);
  if (go && /^(write|make|start|new|create)\b.*\bscript (about|on|for) ./.test(low)) out.push(ideaOf(t));
  if (ch && !ch.videos.length && !exact.length) return which(d, ch.words);
  if (ch?.videos.length) return { say: ch.videos.length > 1 ? `${ch.videos.length} videos match that name.` : "", options: ch.videos.slice(0, 5).map(v => change(v, ch.words)) };

  // Exactly what the search always found, then the same words in any order.
  let hits = exact;
  if (!hits.length) {
    const look = low.replace(/^(?:find|search(?: for)?|look for|show me|show|open|where(?:'s| is| are)?|pull up|how(?:'s| is)|status of|get)\s+/, ""), want = telling(look), kind = (["Script", "Carousel", "Design"] as const).find(k => new RegExp(`\\b${k}s?\\b`, "i").test(look)) || (/\b(video|clip|reel)s?\b/.test(look) ? "Clip" : "");
    if (want.length) { hits = searchWith(hay => { const l = words(hay); return want.every(w => l.some(x => x === w || (w.length > 3 && x.startsWith(w)))); }, d); const only = kind ? hits.filter(h => h.kind === kind) : []; if (only.length) hits = only; }
  }
  out.push(...hits.slice(0, 14));
  if (!go && low.length > 2) out.push(...PLACES.filter(p => p[1].toLowerCase().startsWith(low)).map(p => place(p)));
  const more = hits.length > 14 ? "Showing the first 14 matches." : "";
  if (out.length) return { say: more || count(out.length, "match", "matches"), options: out };
  if (words(low).length < 2) return { say: `No clips, scripts, or notes match “${low}”.`, options: [] };
  // "how is street rep doing", "delete street rep": the thing it is about is in the Lab, even if the ask isn't one of these rules.
  const parts = words(low.replace(/ (?:doing|done|ready|going|finished|yet|now)$/, "")), some = [0, 1, 2].map(k => telling(parts.slice(k).join(" "))).filter(w => w.length > 1)
    .map(w => searchWith(hay => { const l = words(hay); return w.every(x => l.includes(x)); }, d)).find(l => l.length);
  if (some) return { say: "These rules don't know that one, but some of your words match.", options: [...some.slice(0, 5), noteTo(guess(t), raw), ideaOf(raw)] };
  return { say: "That doesn't match anything in the Lab, and these rules don't know it.", options: [noteTo(guess(t), raw), ideaOf(raw)] };
}

// ---- what is being made, and what failed ----
export type Seen = Record<string, { rows?: Row[]; err?: boolean }>;
export type Live = { seen: Seen; clips: AnyDoc[] | null; team: AnyDoc[] | null; done: boolean };
export const CHECK = 6; // renders are asked about one video at a time, so only the newest uploads, like Health
export const toCheck = (videos: AnyDoc[]) => (candidates(videos as Card[]) as AnyDoc[]).slice(0, CHECK);
/** Reads the same records as Health, with Health's own rules, and says what it could not check. */
export function liveAnswer(kind: "making" | "failed", d: LabData, live: Live, line: (r: Row) => string, now = Date.now()): Answer {
  const want = kind === "making" ? ["rendering", "waiting"] : ["failed", "stuck"], options: Option[] = [], listed = new Set<string>();
  const add = (v: AnyDoc, detail: string) => { listed.add(v.id); options.push({ key: "v" + v.id, icon: "video", title: titleOf(v), detail, act: { go: "video", id: v.id } }); };
  for (const v of d.videos.filter(v => v.stage !== "posted")) {
    const p = v.upload?.done || v.directorStatus === "needs_retry" ? readPlan(v as Card, now) : null, rows = (live.seen[v.id]?.rows || []).map(r => ({ r, x: readRender(r, now, line(r)) })).filter(o => want.includes(o.x.state));
    if (rows.length) add(v, rows.map(o => `${o.r.version_name || "Version " + (o.r.version_index + 1)}: ${o.x.head.toLowerCase()}`).join(" · "));
    else if (p && want.includes(p.state)) add(v, p.head);
  }
  if (kind === "making") d.videos.filter(v => !listed.has(v.id) && v.turn !== "you" && v.directorStatus !== "analyzing" && d.status(v).group === "working" && readPlan(v as Card, now)?.state !== "unsure")
    .forEach(v => add(v, d.status(v).label + (v.turn === "editor" ? ", with the Editor" : ""))); // your turn, or never planned, is not being made
  for (const c of live.clips || []) { const x = readClip(c, now); if (x.tone === (kind === "making" ? "busy" : "bad")) options.push({ key: "h" + x.id, icon: "effects", title: x.title, detail: "AI clip · " + x.word, act: { go: "place", to: "spend" } }); }
  if (kind === "failed") for (const x of checkIns(live.team || [], now)) if (x.tone === "bad") options.push({ key: "t" + x.id, icon: "team", title: x.name, detail: "Team check-in · " + x.word, act: { go: "place", to: "health" } });
  const n = toCheck(d.videos).length, rest = candidates(d.videos as Card[]).length - n, missed = Object.values(live.seen).filter(s => s.err).length;
  const gaps = [live.clips ? "" : "AI clips", live.team || kind === "making" ? "" : "team check-ins"].filter(Boolean);
  return { options, live: kind, say: !live.done ? "Checking the renders…" : [
    options.length ? kind === "making" ? `${count(options.length, "thing")} in the works.` : `${count(options.length, "thing")} failed or got stuck.` : missed || gaps.length || rest > 0 ? "Nothing found in what could be checked." : kind === "making" ? "Nothing is being made right now." : "Nothing has failed.",
    missed ? `The renders of ${count(missed, "video")} couldn't be checked.` : "", gaps.length ? `The ${gaps.join(" and ")} didn't load.` : "", rest > 0 ? `Renders were checked for your ${n} newest uploads. Health has the rest.` : ""].filter(Boolean).join(" ") };
}

/** Things to try, made from what is in the Lab right now. */
export function examples(d: LabData, now = Date.now()): string[] {
  const out: string[] = [], short = (l: AnyDoc[]) => l.filter(x => telling(String(x.title || "")).length > 1).slice(0, 5).sort((a, b) => String(a.title).length - String(b.title).length)[0];
  if (needs(d, now).options.length) out.push("What needs me?");
  if (d.videos.some(v => d.status(v).group === "working")) out.push("What's rendering?");
  const v = short(d.videos.filter(canChange)); if (v) out.push(`Make the captions bigger on ${v.title}`);
  const s = short(d.scripts.filter(x => x.status !== "skipped" && x.status !== "filmed")); if (s) out.push(`Open ${s.title}`);
  return [...out, "Open the calendar", ...(s ? [] : ["New script"]), ...(d.videos.length ? [] : ["Upload a video"])].slice(0, 5);
}
