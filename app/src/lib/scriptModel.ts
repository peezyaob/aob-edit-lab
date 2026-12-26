// The pure half of scripts.ts: no network, so `npm test` can load it.
// Don's scripts (collection `scripts`), with the same fields and writes as the classic page's
// Scripts tab (index.html scriptCard / scriptActions / hookField).
/** What is planned for one line of the script. `says` is that line's words, so the note can follow it (lib/scenes.ts). */
export type SceneNote = { says: string; at: number; angle?: string; place?: string; graphic?: string; interrupt?: string; [k: string]: unknown };
export type Hook = { text?: string; type?: string };
export type Script = {
  id: string; title?: string; topic?: string; pillar?: string; kind?: string; status?: string; approved?: boolean;
  createdAt?: string; hook?: string; hooks?: Hook[]; hookPick?: string | null; body?: unknown[]; cta?: string;
  onScreenHook?: string; hookType?: string; cover?: string; filming?: string; angle?: string;
  shots?: { what?: string; where?: string }[]; gate?: { verdict?: string; fixes?: unknown[] };
  grade?: { score?: number; strong?: string; weak?: string; rewrite?: string }; check?: { item?: string; ok?: boolean; note?: string }[];
  hook3?: { see?: string; read?: string; hear?: string }; closer?: { opinion?: string; part2?: string };
  prevText?: { hook?: string; hooks?: Hook[]; body?: unknown[]; cta?: string; onScreenHook?: string; cover?: string } | null;
  recheck?: boolean;
  // Script Studio (optional, additive). `setup` and `filming` are the classic location and filming plan.
  setup?: string; favorite?: boolean; keyFacts?: string; /** Sometimes a code from the script agent. Readable notes are in `deliveryNotes`. */ delivery?: string; deliveryNotes?: string; stressWords?: string[]; targetSec?: number | null;
  cameraAngles?: string; props?: string; wardrobe?: string; lighting?: string; graphics?: string; interrupts?: string; editNotes?: string; caption?: string;
  sceneNotes?: SceneNote[];
  /** Section names and what he does on camera, by line (lib/scriptDoc.ts). Never spoken. */
  beats?: unknown[];
  /** What the Lab filled in by itself, by field (lib/scriptAuto.ts). */
  autoFilled?: Record<string, string>;
  [k: string]: unknown;
};

export const KIND: Record<string, string> = { straight: "Straight talk", yap: "Yap", storytime: "Storytime" };
export const PILLARS: Record<string, string> = { report: "Read Your Report", approved: "Get Approved", business: "Business Credit From Zero", realtalk: "Real Talk" };

/** The classic snapPrev: the old value of every patched field (null when it was missing), for Undo. */
export function snapPrev(s: Script, patch: Record<string, unknown>) {
  const p: Record<string, unknown> = {};
  for (const k of Object.keys(patch)) if (k !== "updatedAt") p[k] = s[k] === undefined ? null : s[k];
  return p;
}

export const hookList = (s: Script) => (Array.isArray(s.hooks) ? s.hooks : []).filter(x => x && x.text);
export function closerLines(s: Script) {
  const c = s.closer, out: string[] = [];
  if (!c || typeof c !== "object") return out;
  if (c.opinion) out.push("[End on your opinion, in your own words] " + String(c.opinion));
  if (c.part2) out.push("[Name part 2] " + String(c.part2));
  return out;
}
/** What he says, in order: the picked hook (or all of them), the body, the call to action, the closer. */
export function scriptText(s: Script) {
  const out: string[] = [], hs = hookList(s);
  if (hs.length && s.hookPick === "all") hs.forEach((x, i) => out.push("Hook " + (i + 1) + ": " + String(x.text)));
  else if (hs.length && hs[Number(s.hookPick)]) out.push(String(hs[Number(s.hookPick)].text));
  else if (s.hook) out.push(String(s.hook));
  (Array.isArray(s.body) ? s.body : []).forEach(p => out.push(String(p)));
  if (s.cta) out.push(String(s.cta));
  return out.concat(closerLines(s));
}

export const okDate = (x: unknown): x is string => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x);

/** The classic FILMHOOKS / FILMHOW: a move he does on camera in the first second (field `filmHook`). */
export const FILMHOOKS: [string, string][] = [["", "None"], ["walk", "Walk into frame"], ["hold", "Hold up the letter or card"], ["sit", "Sit down mid-sentence"],
  ["door", "Open a door and start talking"], ["point", "Point at the lens on the first word"], ["drop", "Drop the paper on the table"],
  ["mirror", "Talk to the mirror, then turn"], ["snap", "Snap and appear"], ["clone", "Two of you at the table"]];
export const FILMHOW: Record<string, string> = {
  walk: "Start off camera. Walk in and say the first word as you stop.",
  hold: "Start with the paper covering the lens, then pull it down to show your face.",
  sit: "Start standing. Say the first line as you drop into the seat.",
  door: "Camera faces a closed door. Open it and talk right away.",
  point: "Hand already up. Point at the lens on your first word, then drop it.",
  drop: "Hold a paper at chest height and drop it on the table on your key word.",
  mirror: "Film yourself in a mirror saying the first line to your reflection, then turn and say the next line to the lens.",
  snap: "Film the empty spot for 2 seconds. Then step in, snap your fingers and start talking. The Editor cuts it so you appear on the snap.",
  clone: "Tripod, don't move the phone. Film yourself on the left asking the question, then on the right answering it. The Editor puts both of you in one shot.",
};

/** The hook index the edit box writes back to (classic scriptEdit: 0 when nothing or "all" is picked). */
export const editHookIndex = (s: Script) => (s.hookPick == null || s.hookPick === "all") ? 0 : Number(s.hookPick) || 0;
export function editStart(s: Script) {
  const hs = hookList(s), cur = editHookIndex(s);
  return {
    hook: String((hs[cur] && hs[cur].text) || s.hook || ""),
    body: (Array.isArray(s.body) ? s.body : []).map(String).join("\n\n") + (s.cta ? "\n\n" + String(s.cta) : ""),
  };
}
/** Same patch as the classic scriptEdit, or null when the hook or the lines are empty. */
export function editPatch(s: Script, hookIn: string, bodyIn: string): Record<string, unknown> | null {
  const hook = hookIn.trim(), body = bodyIn.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
  if (!hook || !body.length) return null;
  const now = new Date().toISOString(), hs = hookList(s), cur = editHookIndex(s);
  const patch: Record<string, unknown> = { hook, body, cta: "", editedAt: now, recheck: true, updatedAt: now };
  if (hs.length) patch.hooks = hs.map((x, i) => i === cur ? { ...x, text: hook } : { ...x });
  return patch;
}

/** Classic setupOf: where he films it ("Desk", "Car"...), from `setup` or "<WORD> SETUP" at the start of `filming`. */
export function setupOf(s: Script) {
  if (s.setup) return String(s.setup);
  const m = /^\s*([A-Za-z][A-Za-z ]{1,18}?)\s+SETUP/i.exec(String(s.filming || ""));
  if (!m) return "Any spot";
  const w = m[1].trim().toLowerCase();
  return w.charAt(0).toUpperCase() + w.slice(1);
}

/** Classic scriptFormats: the script as a post caption and a carousel outline (one pair per hook when filming all). */
export function scriptFormats(s: Script): [string, string][] {
  const hooks = hookList(s), selected = hooks[Number(s.hookPick || 0)];
  const openings = s.hookPick === "all" && hooks.length ? hooks.map(h => String(h.text)) : [selected ? String(selected.text) : String(s.hook || "")];
  const body = (Array.isArray(s.body) ? s.body : []).filter((l): l is string => typeof l === "string" && !!l.trim());
  const out: [string, string][] = [];
  openings.forEach((opening, i) => {
    const lines = [opening, ...body, String(s.cta || "")].filter(Boolean);
    if (!lines.length) return;
    const suffix = openings.length > 1 ? " · hook " + (i + 1) : "";
    out.push(["Post caption" + suffix, lines.join("\n\n")]);
    out.push(["Carousel outline" + suffix, lines.map((l, j) => "Slide " + (j + 1) + "\n" + l).join("\n\n")]);
  });
  return out;
}
