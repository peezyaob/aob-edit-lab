import type { Line, Shot } from "./modes";

/** Presentation-only alignment. The shot plan carries words, not a part ID. Never attach uncertain notes to a beat. */
const words = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export function scriptDirection(lines: readonly Line[], shots: readonly Shot[]) {
  const byPart = new Map<string, Shot[]>(lines.map(l => [l.part, []]));
  const phrases = lines.map(l => ({ part: l.part, text: words(l.text) }));
  const unlinked: Shot[] = [];
  for (const shot of shots) {
    const excerpt = words(shot.line);
    if (!excerpt) { unlinked.push(shot); continue; }
    // A short excerpt is too easy to match accidentally. Whole-word, unique matches only.
    const longEnough = excerpt.split(" ").length >= 3;
    const candidates = phrases.filter(l => l.text === excerpt || (longEnough && (" " + l.text + " ").includes(" " + excerpt + " ")));
    if (candidates.length === 1) byPart.get(candidates[0].part)?.push(shot);
    else unlinked.push(shot);
  }
  return { byPart, unlinked };
}
