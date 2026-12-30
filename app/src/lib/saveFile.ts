// Saving a finished video. A plain link to the file only plays it: `download` is ignored for a file on another host, and an
// iPhone opens it in its own player (2026-12-24). So a phone gets the file first and hands it to the share sheet, which has
// "Save Video". Anything else downloads it.
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
export const videoName = (title: string, version: string, url: string) => {
  const ext = /\.(mp4|mov|m4v|webm)(?:$|[?#])/i.exec(url)?.[1].toLowerCase() || "mp4";
  return `${[slug(title), slug(version)].filter(Boolean).join("-") || "video"}.${ext}`;
};
/** A Story's file: a picture or a video, whichever its link or its kind says. */
export function storyName(title: string, n: number, url: string, kind?: string): string {
  const ext = /\.(mp4|mov|m4v|webm|jpe?g|png|webp|heic)(?:$|[?#])/i.exec(url)?.[1].toLowerCase() || (kind === "video" ? "mp4" : "jpg");
  return `${[slug(title), "story", n].filter(Boolean).join("-")}.${ext}`;
}
/** The same link, asking the storage to send the file as a download instead of something to play. */
export function downloadLink(url: string, name: string): string {
  try { const u = new URL(url); u.searchParams.set("download", name); return u.href; } catch { return url; }
}
const TYPE: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic", mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm", wav: "audio/wav" };
export const typeOf = (name: string) => TYPE[name.split(".").pop()!] || "video/mp4";
/** Gets the whole file. `onPart` hears 0 to 1, or nothing when the size isn't sent. A file that arrives short is refused. */
export async function getFile(url: string, name: string, onPart: (p: number) => void, signal: AbortSignal): Promise<File> {
  const res = await fetch(url, { signal }); if (!res.ok || !res.body) throw new Error("status " + res.status);
  const size = Number(res.headers.get("content-length")) || 0, parts: BlobPart[] = [], read = res.body.getReader(); let got = 0;
  for (;;) { const { done, value } = await read.read(); if (done) break; parts.push(value as BlobPart); got += value.length; if (size) onPart(Math.min(1, got / size)); }
  if (!got || got < size) throw new Error("cut short");
  return new File(parts, name, { type: typeOf(name) });
}
/** True on a phone or tablet that can hand a video to its share sheet. */
export function canHandOver(name: string): boolean {
  try { return matchMedia("(pointer:coarse)").matches && !!navigator.canShare?.({ files: [new File(["x"], name, { type: typeOf(name) })] }); } catch { return false; }
}
