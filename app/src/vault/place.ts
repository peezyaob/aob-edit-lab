import type { Where } from "../lib/assistant.ts";

// The five places and every screen inside them (Creator Vault, 2026-12-30). The address after # says where you are, so
// Back works and old links, home-screen shortcuts and phone alerts still open the right screen.
export type Place = "home" | "create" | "calendar" | "library" | "brain";
export const PARTS = {
  create: [["projects", "Projects"], ["talk", "Director"], ["scripts", "Scripts"], ["hooks", "Hook bank"], ["postkit", "Post kit"], ["carousels", "Carousels"], ["designs", "Designs"], ["templates", "Templates"]],
  calendar: [["month", "Calendar"], ["film", "Film day"], ["plan", "Posting plan"]],
  library: [["footage", "Footage"], ["effects", "Effects"], ["sounds", "Sounds"], ["favorites", "Favorites"], ["presets", "Presets"], ["fonts", "Fonts"], ["phone", "This device"]],
  brain: [["mine", "My brain"], ["growth", "Growth"], ["ads", "Ads"], ["works", "What works"], ["niche", "Niche research"], ["prefs", "Voice and preferences"], ["decide", "Decisions"], ["color", "Color"], ["team", "Team"], ["spend", "AI clips"], ["health", "Health"]],
} as const;
export type Part = typeof PARTS[keyof typeof PARTS][number][0];
/** `id`: the video, talk or shelf that is open inside the part. */
export type Spot = { place: Place; part: Part | ""; id: string };
export const DOCK: [Place, string, string][] = [["home", "Home", "home"], ["create", "Create", "create"], ["calendar", "Calendar", "calendar"], ["library", "Library", "film"], ["brain", "Brain", "brain"]];
export const partsOf = (p: Place): readonly (readonly [Part, string])[] => p === "home" ? [] : PARTS[p];
export const placeName = (p: Place) => DOCK.find(d => d[0] === p)![1];

export const at = (place: Place, part: Part | "" = partsOf(place)[0]?.[0] || "", id = ""): Spot => ({ place, part, id });
/** The place a part belongs to. */
export const spotOf = (part: Part, id = ""): Spot => at((Object.keys(PARTS) as (keyof typeof PARTS)[]).find(p => PARTS[p].some(x => x[0] === part))!, part, id);

/** Addresses from before the five places. */
const OLD: Record<string, Part> = { videos: "projects", projects: "projects", scripts: "scripts", plan: "plan", inbox: "decide", studio: "prefs", results: "growth" };
/** The Cinematic screens keep the short addresses they had, because saved links use them. */
export function readHash(hash: string): Spot {
  const [head = "", next = "", id = ""] = hash.replace(/^#/, "").split("/").map(x => { try { return decodeURIComponent(x); } catch { return x; } });
  if (head === "edit") return at("create", "projects", next);
  if (head === "talk") return at("create", "talk", next);
  if (head in PARTS) {
    const place = head as keyof typeof PARTS, part = PARTS[place].find(x => x[0] === next)?.[0];
    if (part) return at(place, part, id);
    return place === "brain" && next ? at("brain", "mine", next) : at(place);
  }
  return OLD[head] ? spotOf(OLD[head]) : at("home");
}
export function hashOf(s: Spot): string {
  if (s.place === "home") return "#home";
  const id = s.id ? "/" + encodeURIComponent(s.id) : "";
  if (s.part === "projects" && s.id) return "#edit" + id;
  if (s.part === "talk") return "#talk" + id;
  if (s.part === "mine") return "#brain" + id;
  if (s.part === "month") return "#calendar";
  return `#${s.place}/${s.part}${id}`;
}
/** A project from the uploaded videos has its own address: "#video/ID". */
export const videoIn = (hash: string) => /^#video\/(.+)$/.exec(hash)?.[1] || "";

/** Where the search and the Director's answers point. */
const WHERE: Partial<Record<Where, Part>> = { videos: "projects", calendar: "plan", brand: "prefs", library: "footage", results: "growth" };
export function spotFor(to: Where): Spot | null {
  if (to === "home") return at("home");
  const part = WHERE[to] || to; const known = (Object.values(PARTS) as readonly (readonly (readonly [Part, string])[])[]).some(l => l.some(x => x[0] === part));
  return known ? spotOf(part as Part) : null;
}
