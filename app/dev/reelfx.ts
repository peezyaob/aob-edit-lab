// Test page for the 100 Reel effects (tests/browser/reelfx.mjs). Never ships: Vite builds only app/index.html.
import { REEL_FX, reelFx } from "../src/lib/reelfx";
import { paintFx, place } from "../src/screens/ReelFx";
import { FONTS_USED } from "../src/lib/compose";
import "../src/styles.css";
import "../src/theme.css";
await Promise.all(FONTS_USED.map(f => document.fonts.load(f)));
/** How different the picture is from the same picture with no effect: the average change per color, 0 to 255. */
function changed(id: string, p: number, W = 270, H = 480) {
  const f = reelFx(id)!, a = document.createElement("canvas"), b = document.createElement("canvas"); a.width = b.width = W; a.height = b.height = H;
  paintFx(a, f, p); const c = b.getContext("2d")!; c.drawImage(place(f.group === "cut" && p >= 0.5), 0, 0, W, H);
  const x = a.getContext("2d")!.getImageData(0, 0, W, H).data, y = c.getImageData(0, 0, W, H).data; let n = 0, blank = 0;
  for (let i = 0; i < x.length; i += 4) { n += Math.abs(x[i] - y[i]) + Math.abs(x[i + 1] - y[i + 1]) + Math.abs(x[i + 2] - y[i + 2]); if (x[i] + x[i + 1] + x[i + 2] < 6) blank++; }
  return { diff: n / (x.length * 0.75), blank: blank / (x.length / 4) };
}
function same(id: string, p: number) { const f = reelFx(id)!, a = document.createElement("canvas"), b = document.createElement("canvas"); a.width = b.width = 135; a.height = b.height = 240; paintFx(a, f, p); paintFx(b, reelFx("negative")!, 0.2); paintFx(b, f, p); return a.toDataURL() === b.toDataURL(); }
Object.assign(window, { fx: { list: REEL_FX.map(({ draw: _, ...f }) => f), changed, same, paintFx, reelFx } });
document.title = "ready";
