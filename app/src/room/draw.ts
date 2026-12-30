import type { Freebie } from "./modes";
import { pdfOf } from "./ready";

// The cover and the freebie, drawn in the browser. Nothing is uploaded.
const GOLD = "#e3c37e", INK = "#191919", BLACK = "#0d090a", TITLE = '"Barlow Condensed"', TEXT = '"DM Sans"';
const fonts = () => Promise.all([document.fonts.load(`800 100px ${TITLE}`), document.fonts.load(`400 30px ${TEXT}`), document.fonts.load(`600 30px ${TEXT}`)]).catch(() => undefined);
const jpeg = (c: HTMLCanvasElement) => new Promise<Blob>((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error("no picture")), "image/jpeg", 0.92));
function canvas(w: number, h: number) { const c = document.createElement("canvas"); c.width = w; c.height = h; return [c, c.getContext("2d")!] as const; }
function wrap(x: CanvasRenderingContext2D, text: string, width: number): string[] {
  const out: string[] = []; let line = "";
  for (const w of text.split(/\s+/).filter(Boolean)) { const t = line ? line + " " + w : w; if (line && x.measureText(t).width > width) { out.push(line); line = w; } else line = t; }
  return line ? [...out, line] : out;
}

/** 1080 by 1920, with the title inside the part Instagram keeps on the profile grid. */
export async function drawCover(still: Blob, title: string): Promise<Blob> {
  await fonts(); const W = 1080, H = 1920, [c, x] = canvas(W, H), pic = await createImageBitmap(still), k = Math.max(W / pic.width, H / pic.height);
  x.fillStyle = BLACK; x.fillRect(0, 0, W, H); x.drawImage(pic, (W - pic.width * k) / 2, (H - pic.height * k) / 2, pic.width * k, pic.height * k); pic.close();
  if (title.trim()) {
    const words = title.trim().toUpperCase(); let size = 240, lines: string[] = [];
    for (; size > 90; size -= 10) { x.font = `800 ${size}px ${TITLE}`; lines = wrap(x, words, 900); if (lines.length <= 3 && lines.every(l => x.measureText(l).width <= 900)) break; }
    const step = size * .94, top = 1590 - step * lines.length, fade = x.createLinearGradient(0, top - 330, 0, top + 60);
    fade.addColorStop(0, "rgba(13,9,10,0)"); fade.addColorStop(1, "rgba(13,9,10,.84)"); x.fillStyle = fade; x.fillRect(0, top - 330, W, H);
    x.fillStyle = GOLD; x.textAlign = "center"; x.textBaseline = "top"; lines.forEach((l, i) => x.fillText(l, W / 2, top + i * step));
  }
  return jpeg(c);
}

/** The freebie as a PDF, on as many pages as it needs. */
export async function drawFreebie(f: Freebie): Promise<Blob> {
  await fonts(); const W = 1275, H = 1650, M = 110, done: HTMLCanvasElement[] = []; let c!: HTMLCanvasElement, x!: CanvasRenderingContext2D, y = 0;
  const page = () => { [c, x] = canvas(W, H); done.push(c); x.fillStyle = "#FFFBF3"; x.fillRect(0, 0, W, H); x.fillStyle = "#6b2438"; x.fillRect(0, 0, W, 26); x.textBaseline = "top"; y = M; x.fillStyle = "#5C5247"; x.font = `400 23px ${TEXT}`; x.fillText("General information, not legal or financial advice. Results are different for everyone.", M, H - 74); };
  page(); x.fillStyle = "#6b2438"; x.font = `800 130px ${TITLE}`; for (const l of wrap(x, f.title.toUpperCase(), W - M * 2)) { x.fillText(l, M, y); y += 126; }
  y += 14; x.fillStyle = INK; x.font = `400 34px ${TEXT}`; for (const l of wrap(x, f.intro, W - M * 2)) { x.fillText(l, M, y); y += 48; } y += 38;
  for (const item of f.items) {
    x.font = `400 36px ${TEXT}`; const lines = wrap(x, item, W - M * 2 - 80), tall = lines.length * 50 + 38; if (y + tall > H - 110) page();
    x.strokeStyle = "#6b2438"; x.lineWidth = 4; x.strokeRect(M + 2, y + 4, 38, 38); x.fillStyle = INK; x.font = `400 36px ${TEXT}`; for (const l of lines) { x.fillText(l, M + 80, y); y += 50; } y += 38;
  }
  const pages = await Promise.all(done.map(async p => ({ jpeg: new Uint8Array(await (await jpeg(p)).arrayBuffer()), w: W, h: H })));
  return new Blob([pdfOf(pages) as BlobPart], { type: "application/pdf" });
}

/** Hands a finished file to the phone's share sheet, or downloads it. Call it right from a tap. */
export async function handOver(b: Blob, name: string): Promise<void> {
  const file = new File([b], name, { type: b.type });
  if (matchMedia("(pointer:coarse)").matches && navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); return; } catch (e) { if ((e as Error).name === "AbortError") return; } }
  const a = document.createElement("a"), url = URL.createObjectURL(b); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 60000);
}
export const fileName = (title: string, what: string) => `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "video"}-${what}`;
