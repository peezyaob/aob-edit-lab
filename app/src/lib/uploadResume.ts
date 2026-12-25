// Finding an unfinished upload again. Free of browser code so it can be tested on its own.
export const HOURS_KEPT = 23; // Supabase drops an unfinished upload after 24 hours
export const PREFIX = "labup::";
type FileLike = { name?: string; size: number };
type Saved = { key: string; at: number };

/** What sendAll saves an upload under: how it finishes, the card's code, and the files in the order they are joined. */
export const uploadKey = (finish: string, note: string, files: FileLike[]) => PREFIX + JSON.stringify([finish, note, files.map((f) => [f.name, f.size])]);

/** A phone can hand over the same clips in another order the second time. When an unfinished upload has
 *  exactly these clips, this gives them back in that upload's order, so it continues instead of starting over.
 *  Null when there is none. A clip with another size is another file, so it never matches. */
export function unfinishedOrder<T extends FileLike>(files: T[], finish: string, saved: Saved[], now: number): T[] | null {
  for (const s of saved.filter((x) => now - x.at <= HOURS_KEPT * 3600000).sort((a, b) => b.at - a.at)) {
    let was: [string, number][];
    try { const k = JSON.parse(s.key.slice(PREFIX.length)); if (k[0] !== finish || !Array.isArray(k[2])) continue; was = k[2]; } catch { continue; }
    if (was.length !== files.length) continue;
    const left = files.slice(), out: T[] = [];
    for (const [name, size] of was) { const i = left.findIndex((f) => f.name === name && f.size === size); if (i < 0) break; out.push(...left.splice(i, 1)); }
    if (out.length === files.length) return out;
  }
  return null;
}
