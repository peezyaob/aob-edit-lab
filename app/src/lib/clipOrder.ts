// Clip order for Studio uploads, kept free of browser and network code so it can be tested on its own.
// Filming order: oldest file first, then by name with numbers compared as numbers (IMG_2 before IMG_10).
// A hand-arranged list keeps its order, except for music videos, which always use filming order
// because the song is lined up against takes in the order they were filmed.
export const MAX_CLIPS = 10;

type ClipLike = { name?: string; lastModified?: number };

export function clipOrder<T extends ClipLike>(list: ArrayLike<T> | Iterable<T>, most = MAX_CLIPS): T[] {
  return Array.from(list as ArrayLike<T>).sort((a, b) =>
    (a.lastModified || 0) - (b.lastModified || 0) ||
    String(a.name || "").localeCompare(String(b.name || ""), undefined, { numeric: true })).slice(0, most);
}

export function uploadOrder<T extends ClipLike>(files: T[], opts: { manualOrder?: boolean; song?: unknown }): T[] {
  return opts.manualOrder && !opts.song ? files.slice(0, MAX_CLIPS) : clipOrder(files);
}
