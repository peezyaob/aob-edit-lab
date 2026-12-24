import { FILMHOW, hookList, setupOf, type Script, type SceneNote } from "./scriptModel.ts";
import { alike, allLines, attach, follow, norm, NOTE_KEYS, placeShots, scenesOf, settle, stressParts, totalSecs, type NoteKey, type Scene, type Shot } from "./scenes.ts";

// The filming and posting plan the Lab writes by itself, from what the script already says. No network and no AI call.
// It only fills blanks. What it wrote is kept in `autoFilled: {field: text}`; a field in there is never filled again,
// so clearing one keeps it clear. A mark of "" means the owner emptied a field the Lab had not written.
// When the spoken words change, text that still reads the way the Lab wrote it is written again for the new words.
// Text from the AI button was paid for, so it is never written again or removed here, whatever the words do.
// More marks live beside the fields: `words` is which words the text was written for, `ai:<field>` is text the AI button wrote,
// `aiWords` is which words the AI wrote for, and a mark of " " means the Lab itself had nothing to say there.
// Nothing here may state a fact or number that is not in the script, and a sentence that claims a result is never quoted.

export type AutoKey = "setup" | "filming" | "shots" | "cameraAngles" | "props" | "wardrobe" | "lighting" | "deliveryNotes" | "stressWords" | "targetSec"
  | "keyFacts" | "onScreenHook" | "cover" | "caption" | "graphics" | "interrupts" | "editNotes" | "sceneNotes";
export const AUTO: AutoKey[] = ["setup", "filming", "shots", "cameraAngles", "props", "wardrobe", "lighting", "deliveryNotes", "stressWords", "targetSec",
  "keyFacts", "onScreenHook", "cover", "caption", "graphics", "interrupts", "editNotes", "sceneNotes"];
export type Marks = Record<string, string>;
export type Plan = Record<string, unknown> & { autoFilled?: Marks };

// ---- What was filled, and by whom ----
export const marksOf = (s: Script): Marks => s.autoFilled && typeof s.autoFilled === "object" && !Array.isArray(s.autoFilled) ? s.autoFilled as Marks : {};
export const blank = (v: unknown): boolean => v == null || (Array.isArray(v) ? v.every(blank) : typeof v === "string" ? !v.trim() : typeof v === "number" ? !Number.isFinite(v) : false);
export const noteText = (n: SceneNote) => NOTE_KEYS.map(k => String(n?.[k] || "").trim()).filter(Boolean).join(" / ");
const shotText = (x: Shot) => [x?.what, x?.where].map(t => String(t || "").trim()).filter(Boolean).join(" | ");
/** A field as one text, to tell whether it still reads the way the Lab wrote it. */
export function asText(k: string, v: unknown): string {
  if (Array.isArray(v)) return k === "shots" ? v.map(shotText).join("\n") : k === "sceneNotes" ? v.map(noteText).join("\n") : v.map(String).join(k === "stressWords" ? ", " : "\n");
  return v == null || typeof v === "object" ? "" : String(v);
}
export const isAuto = (s: Script, k: string, v: unknown = s[k]) => { const m = marksOf(s)[k]; return !!m && asText(k, v) === m; };
export const autoShot = (s: Script, x: Shot) => String(marksOf(s).shots || "").split("\n").includes(shotText(x));
export const autoNote = (s: Script, n: SceneNote) => String(marksOf(s).sceneNotes || "").split("\n").includes(noteText(n));
export const isAi = (s: Script, k: string) => isAuto(s, k) && marksOf(s)["ai:" + k] === marksOf(s)[k];
/** The words are not the ones the AI wrote for, and some of its text is still here. */
export const aiIsOlder = (s: Script) => !!marksOf(s).aiWords && marksOf(s).aiWords !== wordsKey(s) && AUTO.some(k => isAi(s, k));
const leftBlank = (s: Script, k: string) => marksOf(s)[k] === " " && blank(s[k]);
/** The script with the Lab's own "Say:" shots left out. Beside the spoken lines they would only repeat them. */
export const forBoard = (s: Script): Script => Array.isArray(s.shots) ? { ...s, shots: s.shots.filter(x => !(x && /^Say: /.test(String(x.what || "")) && autoShot(s, x))) } : s;

// `delivery` often holds a code from the script agent, not notes. The code stays there and readable notes go in `deliveryNotes`.
const CODES = new Set(["broll", "walk", "greenscreen", "voiceover", "vo", "pov", "skit", "selfie", "talkinghead", "facecam", "handheld", "interview", "duet", "stitch"]);
export const isCode = (v: unknown) => { const t = String(v ?? "").trim(); return !/\s/.test(t) && t === t.toLowerCase() && (CODES.has(t) || /^[a-z0-9]+([_-][a-z0-9]+)+$/.test(t) || /^[a-z]+\d[a-z0-9]*$/.test(t)); };
/** Where the Delivery notes box reads and saves: older notes someone typed stay in `delivery`. */
export const notesKey = (s: Script): "delivery" | "deliveryNotes" => blank(s.deliveryNotes) && !blank(s.delivery) && !isCode(s.delivery) ? "delivery" : "deliveryNotes";

// ---- Reading the script ----
type Kind = "desk" | "car" | "outside" | "home" | "spot";
const kindOf = (t: string): Kind => /\b(car|truck|parked)\b/i.test(t) ? "car" : /\b(outside|outdoors?|street|sidewalk|walk(ing)?|parking|porch)\b/i.test(t) ? "outside"
  : /\b(desk|office|laptop|computer|studio)\b/i.test(t) ? "desk" : /\b(home|house|kitchen|couch|sofa|living|bed(room)?|bathroom|stairs|door|table)\b/i.test(t) ? "home" : "spot";
function modeOf(s: Script): "walk" | "green" | "voice" | "" {
  const t = String(s.shoot || (isCode(s.delivery) ? s.delivery : "")).toLowerCase();
  return /walk/.test(t) ? "walk" : /green/.test(t) ? "green" : /b-?roll|voice|^vo$/.test(t) ? "voice" : "";
}
const flat = (t: unknown) => String(t ?? "").replace(/^\[[^\]]*\]\s*/, "").replace(/^\s*\d{1,2}[.)]\s+/, "").replace(/\s+/g, " ").trim();
const handle = (t: string) => /(^|[\s(])@\w/.test(t);
const split = (t: string) => flat(t).replace(/([.!?…]["'”’)]*)\s+/g, "$1\u0001").split("\u0001").filter(Boolean);
const sentences = (t: string) => split(t).filter(x => !handle(x) && !/^\d+[.)]$/.test(x));
const wordsIn = (t: string) => t.split(/\s+/).filter(Boolean).length;

// ---- What may be quoted ----
const straight = (t: string) => t.replace(/[‘’]/g, "'");
/** A sentence about a result: points, a score, something removed or approved, money, or how fast it happens. On a cover or in a caption
 *  it reads as Peezy's own promise, whatever the script says around it, so it is never quoted. Harmless lines are left out too. */
const CLAIM = new RegExp([
  "\\b(points|scores?|guarant\\w*|\\w*approv\\w*|qualif\\w*|delet\\w*|remov\\w*|eras(e|ed|es|ing)|disappear\\w*|vanish\\w*|gone|wip(e|ed|es|ing)|jump\\w*|boost\\w*|skyrocket\\w*|doubl\\w*|clean slate)\\b", "\\d[\\s-]point\\b",
  "\\b(com|came|fall|fell|drop|stay|tak|took|get|got)\\w* ((it|them|that|this|these|those) )?off\\b", "\\b[3-8]\\d\\d\\b", // three digits in this range read as a score
  "[$€£]\\s?\\d", "\\d\\s?(k|grand)\\b", "\\b(hundreds?|thousands?|millions?|dollars?|bucks|clients?)\\b",
  "\\b(fix\\w*|clear\\w*|clean\\w*|cancel\\w*|rais(e|ed|es|ing)|increas\\w*|improv\\w*|win|wins|won|repair(ed|s)|restor\\w*|forgiv\\w*|settled|sue|sued|suing)\\b", "\\b(go|goes|going|went) (up|away)\\b", "\\boff (your|my|their|the) (credit|reports?|file|record)\\b", "\\d\\s?(%|percent)", "\\b(debt|credit)[ -]free\\b",
  "\\b(in|within|after|under|inside|takes?|just|only)\\s([\\w.,-]+[\\s-]){0,3}(minute|hour|day|week|month|year)s?\\b", "\\b(minute|hour|day|week|month|year)s? (later|from now)\\b", "\\b(overnight|instantly|tomorrow)\\b"].join("|"), "i");
export const claims = (t: string) => CLAIM.test(straight(t));
// Lines with no result in them can still be someone else's words, or be taken back or limited by the next one.
const SAYS = /\b(myths?|lies?|lied|rumou?rs?|scam\w*|supposedly|allegedly|heard|hear that|bad advice|tells? you|told you|(they|people|everyone|everybody|someone|some|companies|gurus?|influencers?|collectors?|tiktok|instagram|facebook|youtube|google|the internet)\s+(\w+\s+){0,2}(says?|said|tells?|told|thinks?|believes?|claims?|swears?|promises?))\b/i;
const NOT = /\b(not|no|never|none|cannot|only|unless|until|if|except|without|depends?|rarely|sometimes|hardly|\w+n't|lies?|myths?|false|fake|untrue|wrong|nonsense|scams?|fraud|crime|illegal)\b/i;
const TURNS = /^\W*(but|except|unless|until|only|however|not|no|nope|nah|though|although|as long as|provided|actually|well)\b/i;
const PART = /^\W*((but|and|or)\s+)?(only|except|unless|if|as long as|provided)\b[^,]*$/i;
/** Sentence i of a script can't stand alone. */
function shaky(all: string[], i: number): boolean {
  const at = (n: number) => straight(all[n] || "").replace(/\b(nobody|no one)( ever)? (tells?|told|says?)\b/gi, ""), x = at(i);
  const back = (y: string) => NOT.test(y) && (wordsIn(y) <= 4 || /^\W*(that|this|it|which|those|these|none of|all of)\b/i.test(y));
  return SAYS.test(x) || SAYS.test(at(i - 1)) || PART.test(x) || /^\W*(wrong|false|lies|no|nope)\W*$/i.test(x) || /^["“]/.test(x) || /(\.\.\.|…|[,;–—-])["'”)]*$/.test(x) || TURNS.test(at(i + 1)) || PART.test(at(i + 1)) || back(at(i + 1)) || back(at(i + 2));
}
/** The sentences of a script that must not be quoted alone. Each hook is read with the body that follows it. */
function shakyIn(hooks: string[], rest: string[]): Set<string> {
  const out = new Set<string>();
  for (const h of hooks.length ? hooks : [""]) {
    const all = [h, ...rest].flatMap(split);
    all.forEach((x, i) => { if (shaky(all, i)) out.add(norm(x)); });
  }
  return out;
}
/** A number shown big loses the words around it, so it needs a plain statement. */
const SOFT = /\b(up to|under|over|around|about|almost|nearly|at least|at most|less|more|as much as|maybe|might|may|could|can|would|should|stop|nobody|nothing|instead)\b/i;
const plainly = (t: string) => { const x = straight(t); return !NOT.test(x) && !SOFT.test(x) && !/\?["'”)]*$/.test(x); };
export function numbersIn(t: string): string[] {
  const out: string[] = [], re = /\$?\d+(?:,\d{3})*(?:\.\d+)?(?:\s?%|\s(?:percent|points?|days?|weeks?|months?|years?|hours?|minutes?|dollars|letters|accounts|cards|times)\b|[kKmM]\b)?/g, x = flat(t).replace(/(^|[.!?]\s)\d{1,2}[.)]\s/g, "$1"); let m;
  while ((m = re.exec(x))) if (!/[\p{L}\d]/u.test(x[m.index - 1] || "") && !/\p{L}/u.test(x[m.index + m[0].length] || "") && !out.includes(m[0])) out.push(m[0]);
  return out;
}
const THINGS: [RegExp, string, RegExp][] = [ // in a plan any mention counts; in the spoken words only the thing itself does
  [/\bletters?\b/i, "letter", /\bletters?\b/i], [/\breports?\b/i, "credit report", /\bcredit reports?\b|\b(your|the) report\b/i], [/\bcards?\b/i, "credit card", /\bcredit cards?\b|\b(your|the|that|a) card\b/i],
  [/\benvelopes?\b/i, "envelope", /\benvelopes?\b/i], [/\bstatements?\b(?! date)/i, "statement", /\b(bank|card|your) statements?\b(?! date)/i], [/\bbills?\b/i, "bill", /\b(your|the|a) bills?\b/i], [/\bpapers?\b/i, "paper", /$^/], [/\blaptop\b/i, "laptop", /\blaptop\b/i],
  [/\bcalculator\b/i, "calculator", /\bcalculator\b/i], [/\bwhiteboard\b/i, "whiteboard", /\bwhiteboard\b/i], [/\b(notebook|notepad)\b/i, "notebook", /\bnotebook\b/i], [/\bcalendar\b/i, "calendar", /\bcalendar\b/i],
  [/\b(mug|coffee)\b/i, "mug", /$^/], [/\bkeys\b/i, "keys", /\b(car|house) keys\b/i], [/\bmirror\b/i, "mirror", /$^/], [/\bmarker\b/i, "marker", /$^/], [/\bpens?\b/i, "pen", /$^/]];
const thingsIn = (t: string, spoken = false) => { const x = t.replace(/\b(no|without)( an?| the| any)? [\w-]+/gi, ""); return THINGS.filter(([a, , b]) => (spoken ? b : a).test(x)).map(x => x[1]); };
const PRIVATE = ["letter", "credit report", "credit card", "statement", "bill", "envelope", "paper"], PAGE = ["letter", "credit report", "statement", "bill", "envelope", "paper"];
const list = (l: string[], and = "and") => l.length < 2 ? l.join("") : l.slice(0, -1).join(", ") + " " + and + " " + l[l.length - 1];
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1), low = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
const COUNT = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"], many = (n: number) => COUNT[n] || "all the";
const uniq = <T,>(l: T[]) => [...new Set(l)];
const tidy = (t: string) => t.replace(/[.,;:]+$/, "").trim();
const SKIP = /^(below|down|your|you|me|the|and|for|if|on|what|this|that|with|yes|with|when|how|so|to|it|or)$/i;
const keyword = (t: string) => { const m = /\b(?:comment|dm me|dm|text me|text)\s+(?:the word\s+)?["“'‘]?([A-Za-z]{3,16})\b/i.exec(t); return m && !SKIP.test(m[1]) ? m[1].toUpperCase() : ""; };
const STRONG = /\b(never|always|nobody|nothing|stop|don['’]t|won['’]t|can['’]t|wrong|myth|lie|lied|truth|secret|free|denied|approved|approval|before|only|every|first|worst|biggest|mistake|stuck|broke|hurts?|kills?|drops?|today|now|must|illegal|right|rights|law|remove|removed|deleted|trap|guarantee|pull|send|dispute|twice|zero)\b/gi;

// ---- Writing the plan ----
const ANGLES: Record<Kind | "walk" | "green" | "voice", string[]> = {
  desk: ["Eye level, chest up", "Turn the phone a little to one side", "Lean in toward the lens", "Pull back so the desk shows"],
  car: ["Phone on the dash at eye level", "Phone on the passenger side, turned to you", "Hold it closer, face only"],
  outside: ["Stand still, chest up", "Phone low, looking up a little", "Step toward the camera as you talk"],
  home: ["Phone on a shelf at eye level", "Sit down, chest up", "Lean in toward the lens"],
  spot: ["Eye level, chest up", "Turn the phone a little to one side", "Lean in toward the lens"],
  walk: ["Walk with the phone at arm's length", "Slow down and look right in the lens", "Stop walking for this line"],
  green: ["Stand to one side so the picture behind you shows", "Point at what is behind you", "Step closer to the lens"],
  voice: ["Hands only, from above", "Close shot, slow push in", "Wide shot, no talking on camera"] };
const CHANGES = ["Cut in closer", "Switch to the other side of the frame", "Look away, then back to the lens", "Cut to a wider shot"];
const LIGHT: Record<Kind, string[]> = {
  desk: ["Face a window, or put a lamp behind the phone. Turn off the light right above you.", "Put your light just off to one side of the phone so your face has some shape. Keep the window out of the shot behind you."],
  car: ["Park in the shade with the front of the car facing open sky.", "Park so daylight comes through the windshield onto your face, not from behind you."],
  outside: ["Stand in open shade and face the bright side. Skip the hard midday sun.", "Keep the sun behind the phone, or step into shade if you are squinting."],
  home: ["Face the biggest window in the room and turn off the ceiling light.", "Use window light on your face. If it is dark out, one lamp behind the phone is enough."],
  spot: ["Face the brightest light in the room and keep it behind the phone.", "Turn until the light is on your face, not behind your head."] };
const WEAR: Record<Kind, string[]> = {
  desk: ["Plain dark top, no small stripes", "Solid color hoodie or tee"], car: ["Whatever you wear on a normal day, in a solid color", "Plain tee or hoodie the seat belt sits flat on"],
  outside: ["Solid color layer that stands out from the street", "Plain jacket or hoodie that fits the weather"], home: ["Clean tee or hoodie in a solid color", "Relaxed plain top, nothing dressed up"], spot: ["Plain top in a solid color", "Solid color tee or hoodie, no small stripes"] };
const PLACE: Record<Kind, string> = { desk: "at your desk", car: "in the parked car", outside: "outside", home: "at home", spot: "in one spot" };
/** How a shot someone planned is framed, in their words where they said it. */
const framed = (t: string) => ([[/walk/i, "walking toward the camera"], [/over (the|your) shoulder/i, "over the shoulder"], [/from above|top ?down|overhead/i, "from above"], [/close/i, "close up"], [/\bwide\b/i, "wide"], [/\bpan\b/i, "slow pan"], [/\bside\b/i, "from the side"], [/\bhands?\b/i, "close on your hands"], [/b-?roll/i, "cutaway, no talking"]] as [RegExp, string][]).filter(([r]) => r.test(t)).map(x => x[1]);

const digitsIn = (t: string) => (t.match(/\d+(?:[.,]\d+)*/g) || []).map(x => x.replace(/,/g, ""));
/** Every field the Lab can write for this script, blank or not. A field with nothing real to say is left out. */
export function writePlan(s: Script): Plan {
  const all = scenesOf(s).filter(x => norm(x.text) && x.kind !== "closer"), hooks = all.filter(x => x.kind === "hook"), parts = all.filter(x => x.kind === "part"), ask = all.find(x => x.kind === "cta");
  const hook = hooks[0]?.text || "", said = [...hooks, ...parts].map(x => x.text); if (!said.length) return {};
  const bad = shakyIn(hooks.map(x => x.text), [...parts, ...(ask ? [ask] : [])].map(x => x.text)), fair = (t: string) => !claims(t) && !bad.has(norm(t));
  /** The first sentence, whole or not at all: half of one can drop the "only if". */
  const headline = (t: string, max: number) => { const x = sentences(t)[0] || ""; return x && x === split(t)[0] && fair(x) && tidy(x).length <= max ? tidy(x) : ""; };
  const labelOf = (x: Scene) => x.kind === "cta" ? "the ask" : x.kind === "hook" && !/\d/.test(x.label) ? "the hook" : low(x.label);
  /** The line in quotes when its first sentence can stand alone, or nothing. */
  const quote = (x: Scene) => { const t = sentences(x.text)[0] || ""; return t && t === split(x.text)[0] && fair(t) && wordsIn(t) <= 16 ? `"${t.replace(/["“”]/g, "'")}"` : ""; };
  const cue = (x: Scene) => quote(x) || labelOf(x), safeNums = (t: string) => uniq(sentences(t).filter(y => fair(y) && plainly(y)).flatMap(numbersIn));
  // From the id, so editing the hook does not swap the clothes and the light he already planned for.
  let seed = 0; for (const c of String(s.id || s.title || "")) seed = (seed * 31 + c.charCodeAt(0)) >>> 0;
  const one = <T,>(l: T[], n = 0) => l[(seed + n) % l.length], mode = modeOf(s), out: Plan = {};
  const given = (Array.isArray(s.shots) ? s.shots : []).filter(x => x && typeof x === "object" && !blank(String(x.what || "") + String(x.where || ""))) as Shot[], own = given.length > 0;
  const filmText = String(s.filming || ""), plan = (s.plan && typeof s.plan === "object" ? s.plan : {}) as { gather?: unknown }, gather = (Array.isArray(plan.gather) ? plan.gather : []).map(flat).filter(Boolean);

  // Where
  const wheres = uniq(given.map(x => flat(x.where)).filter(Boolean)), named = setupOf(s);
  const setup = named !== "Any spot" ? named : wheres[0] || (mode === "walk" ? "Outside" : kindOf(filmText) !== "spot" ? cap(kindOf(filmText)) : "Desk");
  const kind = kindOf(setup), places = uniq([setup, ...wheres]).filter((p, i, l) => l.findIndex(q => norm(q) === norm(p)) === i); out.setup = setup.slice(0, 60);

  // What the script and the plan name
  const move = String(s.filmHook || ""), planned = uniq([...given.flatMap(x => thingsIn(String(x.what || ""))), ...thingsIn(filmText), ...gather.flatMap(g => thingsIn(g))]), spoken = uniq(said.flatMap(t => thingsIn(t, true)));
  const things = planned.length ? planned : spoken.slice(0, 2), thingAt = (t: string) => things.find(x => thingsIn(t, true).includes(x));
  const numAt = (t: string) => safeNums(t)[0], big = [...parts, ...hooks].find(x => numAt(x.text)), num = big && numAt(big.text);
  const word = ask && !handle(ask.text) ? keyword(ask.text) : "", short = parts.filter(x => wordsIn(x.text) <= 9 && x !== big).sort((a, b) => wordsIn(a.text) - wordsIn(b.text))[0];
  const placed = placeShots(s, all).by, allHooks = hooks.length > 1;

  // Line by line
  const set = mode ? ANGLES[mode] : null;
  const angle = (x: Scene, i: number) => { const sh = placed.get(i)?.[0], seen = sh ? framed(String(sh.what || "")) : [], l = set || ANGLES[kindOf(flat(sh?.where) || setup)], t = thingAt(x.text);
    return seen.length ? cap(list(seen)) : x.kind === "hook" ? l[0] : x.kind === "cta" ? (mode === "voice" ? "Hold on the last shot" : "Eye level, right in the lens") : t && mode !== "voice" ? `Show the ${t}, then back to your face` : x === big && mode !== "voice" ? "Close, so your face fills the frame" : l[(seed + i) % l.length]; };
  const change = (x: Scene, i: number) => { const n = numAt(x.text), t = thingAt(x.text);
    return n ? `Punch in as ${n} lands` : t ? `Cut to the ${t} for a beat` : /\?["'”’]?\s*$/.test(x.text) ? "Hold still for a beat after the question" : /^(but|now|stop|so|then|instead)\b/i.test(flat(x.text)) ? `Hard cut into "${flat(x.text).split(" ")[0].replace(/[^\p{L}'’]/gu, "")}"` : CHANGES[(seed + i) % CHANGES.length]; };
  // What viewers read comes from the title, the hook and the ask only. A line lifted from the middle of a script loses what the lines around it say about it.
  const shows = (x: Scene) => x.kind === "cta" && word ? `The word ${word}` : "";
  out.sceneNotes = all.map((x, i) => { const where = flat(placed.get(i)?.[0]?.where), n: Partial<Record<NoteKey, string>> = { angle: angle(x, i) };
    if (where && norm(where) !== norm(setup)) n.place = where; const g = shows(x); if (g) n.graphic = g; if (x.kind === "part") n.interrupt = change(x, i);
    return { ...n, says: x.text, at: x.li }; }) as SceneNote[];

  // The shoot
  const line = (x: Scene) => { const f = flat(x.text); return handle(f) ? x.label : f.length <= 200 ? f : quote(x) ? sentences(f)[0] : x.label; };
  const talk = all.slice(0, 9).concat(ask && all.length > 9 ? [ask] : []).filter((x, i, l) => l.indexOf(x) === i);
  const how = (x: Scene) => low(x.kind === "hook" && FILMHOW[move] ? FILMHOW[move].replace(/\.$/, "") : angle(x, all.indexOf(x)));
  out.shots = talk.map(x => ({ what: `Say: ${line(x)} (${how(x)})`, where: setup })).concat(things.slice(0, 2).map(t => ({ what: `B-roll: the ${t} on its own, close up`, where: setup })));
  const spot = (w: string): string => { const here = given.filter(x => (norm(x.where) || norm(setup)) === norm(w)), cues = uniq(here.flatMap(x => framed(String(x.what || "")))); return `${cap(w)}: ${cues.length ? list(cues) : low((set || ANGLES[kindOf(w)])[0])}.`; };
  out.cameraAngles = [...places.filter(p => !own || !wheres.length || norm(p) !== norm(setup) || wheres.some(w => norm(w) === norm(p))).slice(0, 4).map(spot), big && mode !== "voice" ? `Move in close for ${cue(big)}.` : parts.length > 1 && mode !== "voice" ? `Change the angle at ${cue(parts[Math.floor(parts.length / 2)])}.` : "",
    things[0] ? `Get one close shot of the ${things[0]}.` : ""].filter(Boolean).join("\n");
  const extra = gather.filter(g => !thingsIn(g).length), hold = move === "hold" ? ["the letter or card you hold up first"] : move === "drop" ? ["the paper you drop on the table"] : [], carry = uniq([...things.filter(t => !hold.length || !["letter", "credit card", "paper"].includes(t)), ...hold, ...extra]);
  const hide = things.some(t => PRIVATE.includes(t)) || hold.length > 0;
  out.props = carry.length ? `${cap(list(carry))}.${!planned.length && !hold.length && spoken[0] ? ` You talk about the ${things[0]} at ${cue([...hooks, ...parts].find(x => thingAt(x.text)) || all[0])}, so have it in reach.` : ""}${hide ? " Cover names and account numbers." : ""}`
    : mode === "green" ? `The picture you want behind you for ${cue(all[0])}. Nothing in your hands.` : one(["Nothing to hold. Just the phone and something steady to stand it on.", "No props. Keep your hands free to talk."]);
  out.wardrobe = [String(s.pillar) === "business" ? one(["Clean button-up or plain jacket", "Plain polo or a jacket over a tee"]) + "." : one(WEAR[mode === "walk" ? "outside" : kind]) + ".", mode === "green" ? "Nothing green." : "",
    things.some(t => PAGE.includes(t)) ? `Go dark so the ${things.find(t => PAGE.includes(t))} shows up.` : "", places.length > 1 && own ? `Same top for ${list(places.slice(0, 4).map((p, i) => i ? low(p) : p))} so the cuts match.` : allHooks ? `Keep it on for all ${many(hooks.length)} hooks so they match the rest.` : ""].filter(Boolean).join(" ");
  const has = /window/i.test(filmText) ? "window" : /ring light/i.test(filmText) ? "ring light" : /\blamp/i.test(filmText) ? "lamp" : "";
  out.lighting = [has ? `Use the ${has}${has === "window" ? " light" : ""} from your filming plan. ${has === "window" ? "Face it, never sit with it behind you." : "Keep it behind the phone, a little above your eyes."}` : mode === "green" ? "Light the screen evenly first, then yourself. Stand a few steps in front so there is no shadow on it." : one(LIGHT[mode === "walk" ? "outside" : kind], 1),
    ...uniq(places.slice(1).map(kindOf)).filter(k => k !== kind && k !== "spot" && own).slice(0, 1).map(k => `${cap(places.find(p => kindOf(p) === k)!)}: ${low(LIGHT[k][seed % 2])}`), things.includes("credit card") ? "Tilt the card until the glare is gone." : ""].filter(Boolean).join(" ");
  const order = own && wheres.length > 1 ? `Film ${list(wheres.slice(0, 4).map(low), "then")}, so you only move once per spot.` : kind === "spot" && !mode ? `Film it in one go. Spot: ${setup}.` : `Film it ${mode === "walk" ? "on a walk" : mode === "green" ? "in front of the screen" : PLACE[kind]} in one go.`;
  out.filming = [mode === "voice" ? `Record the words first, then film shots to go over them. Start with one for ${cue(all[0])}.` : order,
    mode === "voice" ? "" : allHooks ? `Do the ${many(hooks.length)} hooks first, a few takes each, then ${parts.length > 1 ? `the ${many(parts.length)} parts` : "the rest"} in order.` : hook ? `Get ${cue(hooks[0])} right first, a few takes, then ${parts.length > 1 ? `the ${many(parts.length)} parts` : "the rest"} in order.` : "Go part by part, in order.",
    FILMHOW[move] ? `Opening: ${low(FILMHOW[move])}` : "", ask ? `Film the ask on its own at the end.` : "", things[0] && mode !== "voice" ? `Then a few seconds of the ${things[0]} by itself.` : ""].filter(Boolean).join(" ");

  // How to say it
  const first = hook ? /\?/.test(sentences(hook)[0] || hook) ? `Ask ${cue(hooks[0])} like you want an answer, then wait a beat.` : /\b(stop|never|nobody|don['’]?t|won['’]?t|wrong|lie|myth|stuck|denied)\b/i.test(hook) ? `Say ${cue(hooks[0])} flat and serious.` : `Start right on ${cue(hooks[0])}, no warm-up.` : "";
  out.deliveryNotes = [first, s.kind === "storytime" ? "Tell it like you are talking to one friend." : s.kind === "yap" ? "Keep it loose and keep going, like a voice note." : one(["Short sentences, full stops.", "Talk to one person, not a crowd.", "Steady pace, no rush."]),
    num ? `Slow down on ${num}.` : "", short ? `Pause after ${cue(short)}.` : "", ask ? one(["Ease up for the ask.", "Say the ask like a favor, not a pitch."], 1) : ""].filter(Boolean).join(" ");
  const strong = uniq(said.flatMap(t => t.match(STRONG) || []).map(x => x.toLowerCase())), stress = uniq([...uniq(said.flatMap(safeNums)).slice(0, 4), ...(word ? [word.toLowerCase()] : []), ...strong]).slice(0, 8)
    .filter(w => all.some(x => stressParts(x.text, [w]).some(p => p.on))); if (stress.length) out.stressWords = stress;
  const secs = totalSecs(all); if (secs) out.targetSec = Math.min(600, Math.max(5, Math.round(secs / 5) * 5));
  // Key facts stay blank here: which lines are true is not something to guess.

  // The post
  const read = s.hook3 && typeof s.hook3 === "object" ? flat(s.hook3.read) : "", title = flat(s.title).replace(/ \(copy\)$/, "");
  // Don's own screen line and the title were written before any edit, so each has to match what the script says now.
  const heard = " " + norm([...said, ask?.text || "", title].join(" ")) + " ", digits = new Set([...said, ask?.text || ""].flatMap(digitsIn));
  const nearBad = (t: string) => [...bad].some(x => alike(t, x) >= .6 || (wordsIn(norm(t)) > 2 && (" " + x + " ").includes(" " + norm(t) + " ")));
  const readOk = !!read && read.length <= 90 && !handle(read) && fair(read) && !nearBad(read) && digitsIn(read).every(n => digits.has(n)) && norm(read).split(" ").every(w => w.length < 4 || heard.includes(" " + w.slice(0, Math.max(4, w.length - 2))));
  // A script line that contains the whole screen line, with a condition the screen line leaves out.
  const dropsLimit = (t: string) => said.flatMap(split).some(x => { const y = norm(x), z = norm(t); return y !== z && (" " + y + " ").includes(" " + z + " ") && NOT.test(straight(x)) && !NOT.test(straight(t)); });
  const titleOk = !!title && !handle(title) && !claims(title) && !nearBad(title) && !dropsLimit(title) && numbersIn(title).filter(n => /[$%]|\s/.test(n)).flatMap(digitsIn).every(n => digits.has(n));
  const onScreen = (readOk && !dropsLimit(read) && read) || headline(hook, 90) || (titleOk && title.length <= 90 ? title : ""); if (onScreen) out.onScreenHook = onScreen;
  const cover = (titleOk && wordsIn(title) > 1 && title.length <= 60 && title) || headline(hook, 60); if (cover) out.cover = cover;
  const opens = hook && split(hook).every(t => fair(t) && !handle(t)) ? flat(hook) : titleOk ? title : "";
  out.caption = [opens, ask ? sentences(ask.text).filter(t => !claims(t)).join(" ") : ""].filter(Boolean).reduce((a, x) => a.length + x.length + 2 > 2200 ? a : a ? a + "\n\n" + x : x, "");
  out.graphics = [onScreen ? `Open with "${onScreen.replace(/["“”]/g, "'")}" on screen.` : "", word ? `The word ${word} on screen for the ask.` : ""].filter(Boolean).join("\n");
  const at = parts.length > 4 ? parts.filter(x => numAt(x.text) || thingAt(x.text) || parts.indexOf(x) % 2).slice(0, 4) : parts;
  if (at.length) out.interrupts = at.map(x => `${x.label}: ${low(change(x, all.indexOf(x)))}.`).join("\n");
  out.editNotes = ["Start on the first word, no intro.", allHooks ? "Make one version per hook with the same body." : "", num ? `Leave ${num} up long enough to read.` : "", short ? `Keep the pause after ${cue(short)} and cut the others short.` : "Cut the long pauses.", ask ? "End right after the ask." : ""].filter(Boolean).join(" ");
  for (const k of AUTO) { const v = out[k]; if (blank(v)) delete out[k]; else if (typeof v === "string" && k !== "caption" && k !== "keyFacts") out[k] = v.replace(/([.!?]")\./g, "$1"); }
  return out;
}

/** Filmed, skipped and trashed scripts are finished, so nothing is added to them. */
export const canFill = (s: Script) => !["filmed", "skipped", "trashed", "deleted"].includes(String(s.status || "")) && !s.trashed && !s.deleted;
const spoken = (s: Script) => scenesOf(s).filter(x => x.kind !== "closer").map(x => flat(x.text)).filter(Boolean);
/** Short stamp of the spoken words, to see later that they changed. */
export function wordsKey(s: Script) { let h = 2166136261; for (const c of spoken(s).join("\n")) h = Math.imul(h ^ c.codePointAt(0)!, 16777619) >>> 0; return h.toString(36); }

const EMPTY = (k: AutoKey): unknown => k === "targetSec" ? null : ["shots", "sceneNotes", "stressWords"].includes(k) ? [] : "";
/** What is still automatic, written again for the new words. `s` is the script before `p`; `was` holds the old words when they are known.
 *  Fields in `p` were typed or cleared just now, so they are left alone. */
function rewrite(s: Script, p: Record<string, unknown>, was: Script | null): Plan {
  const next = { ...s, ...p, autoFilled: marksOf(s) } as Script, marks = marksOf(s), out: Plan = {}, mine: Marks = {};
  const ours = (k: AutoKey) => !(k in p) && (isAuto(s, k) ? !isAi(s, k) : blank(s[k]) && (!(k in marks) || leftBlank(s, k))) && !(k === "deliveryNotes" && notesKey(s) === "delivery");
  const mixed = !ours("shots") && !!marks.shots && marks["ai:shots"] !== marks.shots && !(p.autoFilled as Marks | undefined)?.["ai:shots"] && Array.isArray(next.shots) && next.shots.length > 0; // the Lab's shots beside his own
  const todo = AUTO.filter(k => ours(k) && !(mixed && k === "setup")), bare = { ...next } as Script; for (const k of todo) delete bare[k];
  if (mixed) bare.shots = next.shots!.filter(x => !(x && autoShot(s, x)));
  let all: Plan; try { all = writePlan(bare); } catch { return {}; }
  for (const k of todo) {
    const v = blank(all[k]) ? EMPTY(k) : all[k], text = asText(k, v) || " ";
    if (blank(v) && !(k in marks)) continue;
    if (JSON.stringify(v) !== JSON.stringify(s[k]) && !(blank(v) && blank(s[k]))) out[k] = v;
    if (marks[k] !== text) mine[k] = text;
  }
  // Notes he added to or changed: only the Lab's own notes among them follow, each with its line.
  if (!todo.includes("sceneNotes") && !blank(p.sceneNotes ?? s.sceneNotes) && marks.sceneNotes) {
    const own = new Set(marks.sceneNotes.split("\n")), lines = allLines(next), from = p.sceneNotes ?? settle(s.sceneNotes, was ? allLines(was) : [], lines), { loose } = attach(from, lines);
    const fresh = (Array.isArray(all.sceneNotes) ? all.sceneNotes : []) as SceneNote[], before = new Set((was ? allLines(was) : []).map(l => norm(l.text))), auto: string[] = [];
    const l = (from as SceneNote[]).flatMap(n => { if (!n || !own.has(noteText(n))) return [n]; if (loose.includes(n)) return [];
      const f = before.has(norm(n.says)) ? n : fresh.find(x => norm(x.says) === norm(n.says)) || n; auto.push(noteText(f)); return [f]; });
    if (JSON.stringify(l) !== JSON.stringify(s.sceneNotes)) out.sceneNotes = l;
    if (auto.join("\n") !== marks.sceneNotes) mine.sceneNotes = auto.join("\n");
  }
  // The same for a shot list he added to or changed.
  if (mixed) {
    const list = next.shots as Shot[], olds = list.filter(x => x && autoShot(s, x)), fresh = (Array.isArray(all.shots) ? all.shots : []) as Shot[], auto: string[] = [];
    const says = (x: Shot) => String(x.what || "").replace(/^Say: ([^]*) \([^()]*\)$/, "$1"), to = follow(olds.map((x, at) => ({ text: says(x), at })), fresh.map(says));
    const l = list.flatMap(x => { const i = olds.indexOf(x), f = fresh[to[i]]; if (i < 0) return [x]; if (!f) return [];
      const n = norm(says(f)) === norm(says(x)) ? x : { ...x, ...f }; auto.push(shotText(n)); return [n]; });
    if (JSON.stringify(l) !== JSON.stringify(s.shots)) out.shots = l;
    if (auto.join("\n") !== marks.shots) mine.shots = auto.join("\n") || (l.length ? "" : " ");
  }
  return { ...out, autoFilled: { ...mine, words: wordsKey(next) } };
}
/** Goes in the same save as a change to the spoken words. Nothing when the words stay the same or the Lab wrote nothing here. */
export function followWords(s: Script, p: Record<string, unknown>): Plan {
  if (!canFill(s) || !Object.keys(marksOf(s)).length || wordsKey(s) === wordsKey({ ...s, ...p } as Script)) return {};
  return rewrite(s, p, s);
}
/** One patch with both in it. */
export function withFollow(s: Script, p: Record<string, unknown>): Record<string, unknown> {
  const f = followWords(s, p); return f.autoFilled ? { ...p, ...f, autoFilled: { ...(p.autoFilled as Marks || {}), ...f.autoFilled } } : p;
}
/** The blanks to save: the fields and the marks for them. Empty when there is nothing to fill.
 *  When the words were changed somewhere else since the last fill, the Lab's own text is written again too. */
export function autoFill(s: Script): Plan {
  if (!canFill(s)) return {};
  const marks = marksOf(s); if (marks.words && marks.words !== wordsKey(s)) return rewrite(s, {}, null);
  const want = AUTO.filter(k => !(k in marks) && blank(s[k]) && !(k === "deliveryNotes" && notesKey(s) === "delivery"));
  if (!want.length) return {};
  let all: Plan; try { all = writePlan(s); } catch { return {}; } // an odd saved field is no reason to stop the script from opening
  const out: Plan = {}, mine: Marks = {};
  for (const k of want) if (!blank(all[k])) { out[k] = all[k]; mine[k] = asText(k, all[k]); }
  return Object.keys(out).length ? { ...out, autoFilled: { ...mine, words: wordsKey(s) } } : {};
}
/** The script as it reads with its blanks filled, saved or not. */
export function withFill(s: Script): Script { const p = autoFill(s); return p.autoFilled ? { ...s, ...p, autoFilled: { ...marksOf(s), ...p.autoFilled } } as Script : s; }

/** Fields the AI may write: blank, or still the way the Lab or the AI wrote them. `keep` are fields being typed in right now. */
export const aiCan = (s: Script, k: AutoKey, keep: string[] = []) => k !== "sceneNotes" && !keep.includes(k) && (blank(s[k]) || isAuto(s, k)) && !(k === "deliveryNotes" && notesKey(s) === "delivery");
/** The AI's version of those fields. `words` is the wordsKey of the script it was asked about. */
export function applyPlan(s: Script, fields: Record<string, unknown>, keep: string[] = [], words = wordsKey(s)): Plan {
  const out: Plan = {}, mine: Marks = {};
  for (const k of AUTO) {
    const raw = fields?.[k] ?? (k === "deliveryNotes" ? fields?.delivery : undefined), t = Array.isArray(raw) ? raw.every(x => typeof x === "string") ? raw.join(k === "stressWords" ? ", " : "\n").trim() : "" : typeof raw === "string" || typeof raw === "number" ? String(raw).trim() : "";
    if (!t || !aiCan(s, k, keep) || (k === "deliveryNotes" && isCode(t))) continue;
    const n = Math.round(Number(t)), v = k === "stressWords" ? stressList(t) : k === "targetSec" ? (n >= 5 && n <= 600 ? n : null)
      : k === "shots" ? t.split("\n").map(x => x.replace(/^\s*(?:[-*]|\d+[.)])\s*/, "").trim()).filter(Boolean).map(x => { const i = x.lastIndexOf(" | "); return i > 0 && !/^Text: /.test(x.slice(i + 3)) ? { what: x.slice(0, i).trim(), where: x.slice(i + 3).trim() } : { what: x, where: "" }; }) : t;
    if (blank(v)) continue; out[k] = v; mine[k] = mine["ai:" + k] = asText(k, v);
  }
  return Object.keys(out).length ? { ...out, autoFilled: { ...mine, aiWords: words } } : {};
}
/** "a, b" as a list. The comma inside 1,000 is part of the number. */
export const stressList = (t: string) => t.replace(/(\d),(?=\d{3}(?!\d))/g, "$1\u0001").split(/[,\n]/).map(x => x.replace(/\u0001/g, ",").trim()).filter(Boolean);
