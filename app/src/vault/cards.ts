import type { Card, Slide } from "../room/modes";

// Cards and carousel slides drawn in the browser, in the Creator Vault look. Nothing is uploaded and no AI is used.
const INK = "#191919", WINE = "#6B2438", GOLD = "#B89A55", CREAM = "#F3EBDD", TITLE = '"Barlow Condensed"', TEXT = '"DM Sans"';
const fonts = () => Promise.all([document.fonts.load(`800 100px ${TITLE}`), document.fonts.load(`500 40px ${TEXT}`)]).catch(() => undefined);
function wrap(x: CanvasRenderingContext2D, text: string, width: number): string[] {
  const out: string[] = []; let line = "";
  for (const w of text.split(/\s+/).filter(Boolean)) { const t = line ? line + " " + w : w; if (line && x.measureText(t).width > width) { out.push(line); line = w; } else line = t; }
  return line ? [...out, line] : out;
}
/** The biggest size at which the words fit. */
function fit(x: CanvasRenderingContext2D, text: string, face: string, weight: number, from: number, min: number, width: number, height: number, gap = 1.04) {
  for (let size = from; ; size -= 4) { x.font = `${weight} ${size}px ${face}`; const lines = text.split("\n").flatMap(l => wrap(x, l, width)); if (size <= min || (lines.length * size * gap <= height && lines.every(l => x.measureText(l).width <= width))) return { size, lines, step: size * gap }; }
}
function page(w: number, h: number) {
  const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d")!, g = x.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, "#FFFBF3"); g.addColorStop(1, CREAM); x.fillStyle = g; x.fillRect(0, 0, w, h); x.fillStyle = GOLD; x.fillRect(0, 0, 14, h); x.textBaseline = "top"; return [c, x] as const;
}
const png = (c: HTMLCanvasElement) => new Promise<Blob>((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error("no picture")), "image/png"));

/** 1080 by 1920. Everything stays clear of the top seventh, the bottom fifth and the buttons on the right. */
export async function drawCard(card: Card): Promise<Blob> {
  await fonts(); const [c, x] = page(1080, 1920), L = 90, W = 820, T = 330, H = 1130, rows = card.text.split("\n").map(r => r.trim()).filter(Boolean);
  const big = (text: string, color: string, from = 260) => { const f = fit(x, text.toUpperCase(), TITLE, 800, from, 70, W, H, .98), y = T + (H - f.lines.length * f.step) / 2; x.fillStyle = color; f.lines.forEach((l, i) => x.fillText(l, L, y + i * f.step)); };
  if (card.kind === "title") big(card.text, WINE);
  else if (card.kind === "quote") big(`“${rows.join(" ")}”`, INK, 170);
  else if (card.kind === "number") {
    const f = fit(x, rows[0], TITLE, 800, 520, 120, W, 560, 1), s = fit(x, rows.slice(1).join(" "), TEXT, 500, 84, 44, W, 460, 1.25); x.font = `800 ${f.size}px ${TITLE}`; x.fillStyle = WINE; x.fillText(f.lines[0], L, T + 60); x.fillStyle = INK; x.font = `500 ${s.size}px ${TEXT}`; s.lines.forEach((l, i) => x.fillText(l, L, T + 90 + f.size + i * s.step));
  } else if (card.kind === "compare") rows.slice(0, 2).forEach((r, i) => { const y = T + i * (H / 2 + 20), h = H / 2 - 20, f = fit(x, r, TITLE, 800, 150, 54, W - 100, h - 80); x.fillStyle = i ? WINE : "#FFFFFF"; x.fillRect(L, y, W, h); x.fillStyle = i ? "#FFF9EF" : INK; f.lines.forEach((l, j) => x.fillText(l, L + 50, y + (h - f.lines.length * f.step) / 2 + j * f.step)); });
  else {
    const list = rows.slice(0, 7), tall = Math.min(230, H / Math.max(1, list.length));
    list.forEach((r, i) => { const y = T + (H - tall * list.length) / 2 + i * tall, f = fit(x, r, TEXT, 500, 62, 34, W - 120, tall - 24, 1.2);
      if (card.kind === "steps") { x.fillStyle = WINE; x.beginPath(); x.arc(L + 38, y + tall / 2, 38, 0, 7); x.fill(); if (i + 1 < list.length) { x.fillStyle = GOLD; x.fillRect(L + 35, y + tall / 2 + 44, 6, tall - 88); } x.fillStyle = "#FFF9EF"; x.font = `800 50px ${TITLE}`; x.textAlign = "center"; x.fillText(String(i + 1), L + 38, y + tall / 2 - 24); x.textAlign = "left"; }
      else { x.strokeStyle = WINE; x.lineWidth = 7; x.strokeRect(L + 4, y + tall / 2 - 32, 64, 64); x.beginPath(); x.moveTo(L + 18, y + tall / 2); x.lineTo(L + 32, y + tall / 2 + 16); x.lineTo(L + 58, y + tall / 2 - 18); x.stroke(); }
      x.fillStyle = INK; x.font = `500 ${f.size}px ${TEXT}`; f.lines.forEach((l, j) => x.fillText(l, L + 120, y + (tall - f.lines.length * f.step) / 2 + j * f.step)); });
  }
  return png(c);
}
/** 1080 by 1350, the size a carousel post takes. */
export async function drawSlide(s: Slide, n: number, of: number): Promise<Blob> {
  await fonts(); const [c, x] = page(1080, 1350), L = 96, W = 888; let y = 150;
  if (s.title) { const f = fit(x, s.title.toUpperCase(), TITLE, 800, s.text ? 150 : 230, 60, W, s.text ? 420 : 960, .98); if (!s.text) y = (1350 - f.lines.length * f.step) / 2; x.fillStyle = WINE; f.lines.forEach((l, i) => x.fillText(l, L, y + i * f.step)); y += f.lines.length * f.step + 50; }
  if (s.text) { const f = fit(x, s.text, TEXT, 500, 74, 36, W, 1190 - y, 1.28); if (!s.title) y = (1350 - f.lines.length * f.step) / 2; x.fillStyle = INK; f.lines.forEach((l, i) => x.fillText(l, L, y + i * f.step)); }
  x.fillStyle = "#5C5247"; x.font = `500 30px ${TEXT}`; x.textAlign = "right"; x.fillText(`${n} / ${of}`, 984, 1262); return png(c);
}
