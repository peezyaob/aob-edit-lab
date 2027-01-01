import { captionAt } from "./captionProtection.ts";
// One picture for one moment of the edit. The viewer and the export both call `compose`, so what
// he sees while editing is what lands in the file.
import {
  CANVASES, COLOR_KEYS, DIP, clipLen, crossing, locate, srcAt, srcFree,
  type Clip, type ClipFx, type ColorSet, type EditDoc, type Layer, type SeqCue, type Ticks,
} from "./editModel.ts";
import { dipLevel, frameAt, wrapLines } from "./renderDraft.ts";
import { fitLayers, placeAt } from "./layers.ts";
import { drawReelFx, overCaptions, placed, reelFx } from "./reelfx.ts";
import { curveTable, hasColor, hasCurve, hasLut, hasTone, toneShift, type Cube } from "./color.ts";

export type Pic = HTMLVideoElement | HTMLImageElement | ImageBitmap | HTMLCanvasElement;
export type Box = { id: string; x: number; y: number; w: number; h: number };
export type Scene = { main: HTMLVideoElement | null; side?: HTMLVideoElement | null; media: (l: Layer) => Pic | null; grader: Grader | null; original?: boolean; quality?: number; flat?: boolean; lut?: (id: string) => Cube | undefined }; // flat: every edit but the color. side: the second clip of a dissolve

export function frameSize(d: EditDoc, vw: number, vh: number): [number, number] {
  const c = CANVASES[d.canvas || (vw > vh ? "16:9" : "9:16")];
  return [c[0], c[1]];
}
export const picSize = (p: Pic): [number, number] => p instanceof HTMLVideoElement ? [p.videoWidth, p.videoHeight] : p instanceof HTMLImageElement ? [p.naturalWidth, p.naturalHeight] : [p.width, p.height];

// --- effects active at a moment (pure, tested) ---------------------------------------------
export type Mix = { zoom: number; dx: number; dy: number; flash: number; mono: number; vignette: number; grain: number; glitch: number; leak: number; bars: number };
export function mixAt(d: EditDoc, t: Ticks): Mix {
  const m: Mix = { zoom: 1, dx: 0, dy: 0, flash: 0, mono: 0, vignette: 0, grain: 0, glitch: 0, leak: 0, bars: 0 };
  for (const l of d.layers || []) {
    if (l.kind !== "effect" || l.hidden || t < l.start || t >= l.end) continue;
    const a = l.amount ?? 0.6, len = l.end - l.start, p = (t - l.start) / len, edge = Math.min(1, Math.min(t - l.start, l.end - t) / Math.min(len / 2, 24000));
    const soft = edge * edge * (3 - 2 * edge), s = t / 120000;
    switch (l.effect) {
      case "zoom": m.zoom *= 1 + 0.5 * a * soft; break;
      case "shake": m.dx += 0.03 * a * (1 - p) * Math.sin(s * 71); m.dy += 0.03 * a * (1 - p) * Math.sin(s * 93 + 1); m.zoom *= 1 + 0.05 * a; break;
      case "flash": m.flash = Math.max(m.flash, a * (1 - p)); break;
      case "mono": m.mono = Math.max(m.mono, a); break;
      case "vignette": case "grain": case "leak": case "bars": m[l.effect] = Math.max(m[l.effect], a * soft); break;
      case "glitch": m.glitch = Math.max(m.glitch, a * (Math.sin(s * 47) * Math.sin(s * 23) > -0.2 ? 1 : 0.15)); break;
    }
  }
  // Transitions around cuts. None of them changes how long the edit is.
  const l = locate(d, t);
  if (l) {
    const half = DIP / 2, next = d.clips[l.index + 1], left = clipLen(l.clip) - l.offset;
    const near = (kind: string) => Math.max(l.index > 0 && l.clip.into === kind ? 1 - l.offset / half : 0, next?.into === kind ? 1 - left / half : 0);
    m.flash = Math.max(m.flash, near("flash"));
    const z = near("zoom"); if (z > 0) m.zoom *= 1 + 0.35 * z * z;
  }
  return m;
}

// --- color (WebGL, so it also works in Safari, whose canvas has no filter support) ----------
const VERT = "attribute vec2 p;varying vec2 v;void main(){v=vec2(p.x,1.-p.y);gl_Position=vec4(p*2.-1.,0.,1.);}";
const FRAG = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v;uniform sampler2D t,curve,lut;uniform float c[7];uniform float mono,grade,glitch,time,more,curved,ln,lcols,lamt;uniform vec3 ts,tm,th,lmin,lmax;uniform vec2 lpx;
float lum(vec3 k){return dot(k,vec3(.2126,.7152,.0722));}
float rnd(float n){return fract(sin(n*91.7)*4375.5);}
vec3 tile(vec3 p,float z){return texture2D(lut,(vec2(mod(z,lcols),floor(z/lcols))*ln+p.xy+.5)/lpx).rgb;}
void main(){vec2 u=v;float g=0.;
if(glitch>0.){float band=floor(u.y*24.);float r=rnd(band+floor(time*14.));u.x+=(r>.72?(r-.86)*.45:0.)*glitch;g=.012*glitch;}
vec3 k=vec3(texture2D(t,u+vec2(g,0.)).r,texture2D(t,u).g,texture2D(t,u-vec2(g,0.)).b);
k*=pow(2.,c[0]);
float y=lum(k);k+=c[5]*.35*smoothstep(.45,1.,y)*(c[5]>0.?1.-k:k);k+=c[6]*.35*(1.-smoothstep(0.,.55,y))*(c[6]>0.?1.-k:k);
k+=vec3(.12,.015,-.12)*c[3]+vec3(.06,-.07,.06)*c[4];
float con=1.+c[1]*.8+grade*.12;k=(k-.5)*con+.5;
k=mix(vec3(lum(k)),k,(1.+c[2])*(1.+grade*.18));
vec3 sep=vec3(dot(k,vec3(.393,.769,.189)),dot(k,vec3(.349,.686,.168)),dot(k,vec3(.272,.534,.131)));k=mix(k,sep,grade*.08);
if(more>0.){k=clamp(k,0.,1.);float q=lum(k),ws=1.-smoothstep(0.,.5,q),wh=smoothstep(.5,1.,q);k=clamp(k+ts*ws+tm*(1.-ws-wh)+th*wh,0.,1.);
if(curved>0.){vec3 i=(k*255.+.5)/256.;k=vec3(texture2D(curve,vec2(i.r,.5)).r,texture2D(curve,vec2(i.g,.5)).g,texture2D(curve,vec2(i.b,.5)).b);}
if(lamt>0.){vec3 p=clamp((k-lmin)/(lmax-lmin),0.,1.)*(ln-1.);float z=min(floor(p.z),ln-2.);k=mix(k,mix(tile(p,z),tile(p,z+1.),p.z-z),lamt);}}
k=mix(k,vec3(lum(k)),mono);gl_FragColor=vec4(clamp(k,0.,1.),1.);}`;
export class Grader {
  canvas = document.createElement("canvas");
  private gl: WebGLRenderingContext;
  private u: Record<string, WebGLUniformLocation | null> = {};
  constructor() {
    const gl = this.canvas.getContext("webgl", { premultipliedAlpha: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error("no webgl");
    this.gl = gl;
    const prog = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
      const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error("shader: " + gl.getShaderInfoLog(s));
      gl.attachShader(prog, s);
    }
    gl.linkProgram(prog); gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    const p = gl.getAttribLocation(prog, "p"); gl.enableVertexAttribArray(p); gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
    this.tex(0); this.curves = this.tex(1);
    for (const n of ["c", "mono", "grade", "glitch", "time", "t", "curve", "lut", "more", "curved", "ts", "tm", "th", "ln", "lcols", "lpx", "lamt", "lmin", "lmax"]) this.u[n] = gl.getUniformLocation(prog, n);
    gl.uniform1i(this.u.t, 0); gl.uniform1i(this.u.curve, 1); gl.uniform1i(this.u.lut, 2);
  }
  private curves: WebGLTexture | null = null; private bend = ""; private cubes = new Map<Cube, { tex: WebGLTexture | null; cols: number; w: number; h: number }>();
  private tex(unit: number) {
    const gl = this.gl, t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]] as const) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  }
  /** WebGL 1 has no 3D textures, so the cube's blue slices lie side by side in one flat one. */
  private cube(c: Cube) {
    const gl = this.gl, had = this.cubes.get(c); if (had) { gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, had.tex); return had; }
    const n = c.size, cols = Math.ceil(Math.sqrt(n)), w = cols * n, h = Math.ceil(n / cols) * n, flat = new Uint8Array(w * h * 4);
    for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) flat.set(c.data.subarray((z * n + y) * n * 4, (z * n + y + 1) * n * 4), ((Math.floor(z / cols) * n + y) * w + (z % cols) * n) * 4);
    const tex = this.tex(2); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, flat);
    const made = { tex, cols, w, h }; this.cubes.set(c, made); return made;
  }
  /** Phones allow only a few of these at once, so one is handed back as soon as it is done with. */
  close() { this.gl.getExtension("WEBGL_lose_context")?.loseContext(); this.canvas.width = this.canvas.height = 0; }
  /** Phones can take the graphics context back. Drawing then gives black, with no error. */
  get lost() { return this.gl.isContextLost(); }
  /** Throws when the file's server doesn't allow reading its pixels, or the context is gone; the caller says so. */
  run(p: Pic, set: { fx?: ClipFx; lut?: Cube; mono: number; grade: number; glitch: number }, t: Ticks, max: number): HTMLCanvasElement {
    const gl = this.gl, [w, h] = picSize(p), k = Math.min(1, max / Math.max(w, h));
    const W = Math.max(2, Math.round(w * k)), H = Math.max(2, Math.round(h * k));
    if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
    gl.viewport(0, 0, W, H);
    gl.activeTexture(gl.TEXTURE0); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, p as TexImageSource);
    const { color = {}, curve, tone, lutAmount } = set.fx || {}, curved = hasCurve(curve), cube = set.lut;
    gl.uniform1fv(this.u.c, new Float32Array(COLOR_KEYS.map(n => (color as ColorSet)[n] || 0)));
    gl.uniform3fv(this.u.ts, toneShift(tone?.s)); gl.uniform3fv(this.u.tm, toneShift(tone?.m)); gl.uniform3fv(this.u.th, toneShift(tone?.h));
    gl.uniform1f(this.u.more, curved || cube || hasTone(tone) ? 1 : 0); gl.uniform1f(this.u.curved, curved ? 1 : 0);
    if (curved) { const k = JSON.stringify(curve); if (k !== this.bend) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.curves); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, curveTable(curve!)); this.bend = k; } }
    gl.uniform1f(this.u.lamt, cube ? lutAmount ?? 1 : 0);
    if (cube) { const f = this.cube(cube); gl.uniform1f(this.u.ln, cube.size); gl.uniform1f(this.u.lcols, f.cols); gl.uniform2f(this.u.lpx, f.w, f.h); gl.uniform3fv(this.u.lmin, cube.min); gl.uniform3fv(this.u.lmax, cube.max); }
    gl.uniform1f(this.u.mono, set.mono); gl.uniform1f(this.u.grade, set.grade); gl.uniform1f(this.u.glitch, set.glitch); gl.uniform1f(this.u.time, (t / 120000) % 100);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (this.lost) throw new Error("graphics context lost");
    return this.canvas;
  }
}
export const needsGrade = (fx: ClipFx | undefined, m: Mix) => m.mono > 0 || m.glitch > 0 || hasColor(fx);

// --- drawing -------------------------------------------------------------------------------
const FONT = { display: '800 $px "Barlow Condensed", Impact, sans-serif', body: '700 $px "DM Sans", system-ui, sans-serif', mono: '600 $px "JetBrains Mono", ui-monospace, monospace' };
export const FONTS_USED = ['800 40px "Barlow Condensed"', '700 40px "DM Sans"', '600 40px "JetBrains Mono"'];
let noise: HTMLCanvasElement | null = null;
function grainTile() {
  if (noise) return noise;
  noise = document.createElement("canvas"); noise.width = noise.height = 256;
  const c = noise.getContext("2d")!, img = c.createImageData(256, 256);
  for (let i = 0; i < img.data.length; i += 4) { const v = Math.random() * 255; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255; }
  c.putImageData(img, 0, 0); return noise;
}
function cover(ctx: CanvasRenderingContext2D, p: Pic, W: number, H: number, src: [number, number]) {
  const k = Math.max(W / src[0], H / src[1]); ctx.drawImage(p, (W - src[0] * k) / 2, (H - src[1] * k) / 2, src[0] * k, src[1] * k);
}

/** Draws the frame at sequence time t and returns where each touchable layer landed (0..1 of the frame). */
export function compose(ctx: CanvasRenderingContext2D, doc: EditDoc, t: Ticks, sc: Scene): { boxes: Box[]; graded: boolean } {
  const d = fitLayers(doc);
  const W = ctx.canvas.width, H = ctx.canvas.height, boxes: Box[] = [];
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
  ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H);
  const at = locate(d, t), v = sc.main;
  let graded = true;
  const m = mixAt(d, t);
  if (at && v && v.videoWidth) {
    if (sc.original) {
      const k = Math.min(W / v.videoWidth, H / v.videoHeight), w = v.videoWidth * k, h = v.videoHeight * k;
      ctx.drawImage(v, (W - w) / 2, (H - h) / 2, w, h); return { boxes, graded };
    }
    const x = sc.side?.videoWidth ? crossing(d, at) : null, one = (c: CanvasRenderingContext2D) => drawMain(c, v, at.clip, srcAt(at.clip, at.offset), dipLevel(d, at.index, at.offset), m, sc, t);
    if (!x) graded = one(ctx);
    else { // each clip is drawn whole, with its own frame and color, then the arriving one is laid over the leaving one
      const two = (c: CanvasRenderingContext2D) => drawMain(c, sc.side!, x.clip, srcFree(x.clip, x.off), dipLevel(d, x.index, x.off), m, sc, t), over = sheet(W, H);
      graded = (x.leaving ? two : one)(ctx); graded = (x.leaving ? one : two)(over) && graded;
      ctx.save(); ctx.globalAlpha = Math.max(0, Math.min(1, x.p)); ctx.drawImage(over.canvas, 0, 0); ctx.restore();
    }
  }
  if (sc.original) return { boxes, graded };
  const live = (d.layers || []).filter(l => !l.hidden && t >= l.start && t < l.end);
  let covered = false;
  for (const l of live) if (l.kind === "broll") {
    const b = drawPicture(ctx, l, t, sc.media(l), true);
    if (b) {
      boxes.push(b);
      const p = placeAt(l,t), e = entrance(l,t), scale=p.s*e.s;
      if (!(l.rot || 0) && p.o*e.o >= 1 && scale/2 >= Math.max(p.x,1-p.x,p.y+e.dy,1-p.y-e.dy)) covered=true;
    }
  }
  drawMix(ctx, m, t);
  // The Reel effects (reelfx.ts): camera, cuts, light and frames change the picture; words and graphics go over the captions.
  const reel = (over: boolean) => { for (const l of live) if (l.kind === "effect" && reelFx(l.effect) && overCaptions(l.effect) === over) { const b = drawReelFx(ctx, l, t, d, placed(l.effect) ? placeAt(l, t) : undefined); if (b) boxes.push({ id: l.id, ...b }); } };
  reel(false);
  for (const l of live) if (l.kind === "graphic") { const b = drawGraphic(ctx, l, t, sc); if (b) boxes.push(b); }
  drawCaption(ctx, d, t, covered);
  reel(true);
  for (const l of live) if (l.kind === "text") { const b = drawText(ctx, l, t); if (b) boxes.push(b); }
  return { boxes, graded };
}
let spare: HTMLCanvasElement | null = null;
function sheet(w: number, h: number) {
  spare ??= document.createElement("canvas"); if (spare.width !== w || spare.height !== h) { spare.width = w; spare.height = h; }
  const c = spare.getContext("2d")!; c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = "source-over"; c.fillStyle = "#000"; c.fillRect(0, 0, w, h); return c;
}
function drawMain(ctx: CanvasRenderingContext2D, v: HTMLVideoElement, c: Clip, src: Ticks, dim: number, m: Mix, sc: Scene, t: Ticks): boolean {
  const W = ctx.canvas.width, H = ctx.canvas.height, f = frameAt(c, src), vw = v.videoWidth, vh = v.videoHeight;
  const base = f.fill ? Math.max(W / vw, H / vh) : Math.min(W / vw, H / vh), z = f.s * m.zoom, dw = vw * base * z, dh = vh * base * z;
  const dx = (W - dw) * (f.fill ? f.fx : 0.5) + (f.x + m.dx) * W, dy = (H - dh) * (f.fill ? f.fy : 0.5) + (f.y + m.dy) * H;
  let pic: Pic = v, ok = true; const fx = sc.flat ? undefined : c.fx;
  if (needsGrade(fx, m)) {
    const a = fx?.amount ?? 1;
    try { if (!sc.grader) throw 0; pic = sc.grader.run(v, { fx, lut: hasLut(fx) ? sc.lut?.(fx!.lut!.id) : undefined, mono: Math.max(m.mono, fx?.look === "mono" ? a : 0), grade: fx?.look === "grade" ? a : 0, glitch: m.glitch }, t, sc.quality || 1920); }
    catch { ok = false; }
  }
  ctx.save(); ctx.globalAlpha = f.o * dim; ctx.drawImage(pic, dx, dy, dw, dh); ctx.restore();
  return ok;
}
function drawMix(ctx: CanvasRenderingContext2D, m: Mix, t: Ticks) {
  const W = ctx.canvas.width, H = ctx.canvas.height;
  ctx.save();
  if (m.vignette) { const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) / 2); g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, `rgba(0,0,0,${0.9 * m.vignette})`); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); }
  if (m.leak) {
    const s = t / 120000, x = W * (0.5 + 0.5 * Math.sin(s * 0.9)), g = ctx.createRadialGradient(x, H * 0.15, 0, x, H * 0.15, Math.max(W, H) * 0.7);
    g.addColorStop(0, `rgba(255,150,70,${0.75 * m.leak})`); g.addColorStop(0.45, `rgba(227,38,97,${0.35 * m.leak})`); g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.globalCompositeOperation = "screen"; ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); ctx.globalCompositeOperation = "source-over";
  }
  if (m.grain) {
    const n = Math.floor(t / 5000), k = W / 720, off = (a: number) => -(((n * a) % 97) / 97) * 256;
    ctx.globalCompositeOperation = "overlay"; ctx.globalAlpha = 0.45 * m.grain; ctx.scale(k, k);
    for (let x = off(37); x < W / k; x += 256) for (let y = off(61); y < H / k; y += 256) ctx.drawImage(grainTile(), x, y);
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
  }
  if (m.bars) { const h = H * 0.12 * m.bars; ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, h); ctx.fillRect(0, H - h, W, h); }
  if (m.flash) { ctx.globalAlpha = Math.min(1, m.flash); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, H); }
  ctx.restore();
}
/** Entrance and exit: how far in (0..1) and the pop, slide and fade that follow from it. */
export function entrance(l: Layer, t: Ticks): { o: number; s: number; dy: number; p: number } {
  const dur = Math.min(36000, (l.end - l.start) / 2), a = Math.min(1, (t - l.start) / dur), b = Math.min(1, (l.end - t) / dur);
  let o = 1, s = 1, dy = 0;
  const run = (kind: Layer["animIn"], p: number, out: boolean) => {
    if (!kind || kind === "none" || p >= 1) return;
    const e = 1 - Math.pow(1 - p, 3);
    if (kind !== "type") o *= Math.min(1, p * 2.2);
    if (kind === "pop") s *= p < 0.7 ? 0.5 + (0.58 * p) / 0.7 : 1.08 - (0.08 * (p - 0.7)) / 0.3;
    if (kind === "slide") dy += (1 - e) * (out ? -0.08 : 0.08);
  };
  run(l.animIn, a, false); run(l.animOut === "type" ? "fade" : l.animOut, b, true);
  return { o, s, dy, p: l.animIn === "type" ? Math.min(1, (t - l.start) / Math.max(1, (l.end - l.start) * 0.5)) : 1 };
}
function place(ctx: CanvasRenderingContext2D, l: Layer, t: Ticks) {
  const W = ctx.canvas.width, H = ctx.canvas.height, p = placeAt(l, t), e = entrance(l, t);
  ctx.translate(p.x * W, (p.y + e.dy) * H); ctx.rotate(((l.rot || 0) * Math.PI) / 180); ctx.scale(p.s * e.s, p.s * e.s);
  ctx.globalAlpha = Math.max(0, Math.min(1, p.o * e.o));
  return { box: (w: number, h: number): Box => ({ id: l.id, x: p.x - (w * p.s) / W / 2, y: p.y - (h * p.s) / H / 2, w: (w * p.s) / W, h: (h * p.s) / H }), typed: e.p };
}
function drawPicture(ctx: CanvasRenderingContext2D, l: Layer, t: Ticks, pic: Pic | null, full: boolean): Box | null {
  if (!pic) return null;
  const W = ctx.canvas.width, H = ctx.canvas.height, src = picSize(pic); if (!src[0]) return null;
  ctx.save();
  const pl = place(ctx, l, t);
  // B-roll fills the frame at 100%; images sit at 40% of the width.
  const w = full ? W : W * 0.4, h = full ? H : (w * src[1]) / src[0];
  ctx.translate(-w / 2, -h / 2);
  if (full) { ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip(); cover(ctx, pic, w, h, src); } else ctx.drawImage(pic, 0, 0, w, h);
  ctx.restore();
  return pl.box(w, h);
}
function drawGraphic(ctx: CanvasRenderingContext2D, l: Layer, t: Ticks, sc: Scene): Box | null {
  if (l.shape === "image") return drawPicture(ctx, l, t, sc.media(l), false);
  const W = ctx.canvas.width, k = W / 1080, color = l.color || "#E32661", p = (t - l.start) / (l.end - l.start);
  ctx.save();
  const pl = place(ctx, l, t);
  let w = W * 0.5, h = W * 0.5;
  ctx.strokeStyle = ctx.fillStyle = color; ctx.lineWidth = 12 * k; ctx.lineJoin = ctx.lineCap = "round";
  if (l.shape === "box") ctx.strokeRect(-w / 2, -h / 2, w, h);
  else if (l.shape === "ring") { ctx.beginPath(); ctx.arc(0, 0, w / 2, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, p * 4)); ctx.stroke(); }
  else if (l.shape === "arrow") { h = W * 0.22; ctx.lineWidth = 22 * k; ctx.beginPath(); ctx.moveTo(-w / 2, 0); ctx.lineTo(w / 2 - 12 * k, 0); ctx.moveTo(w / 2 - h / 2, -h / 2 + 12 * k); ctx.lineTo(w / 2 - 12 * k, 0); ctx.lineTo(w / 2 - h / 2, h / 2 - 12 * k); ctx.stroke(); }
  else if (l.shape === "bar") { w = W * 0.6; h = 14 * k; ctx.fillRect(-w / 2, -h / 2, w, h); }
  else { w = W * 0.86; h = 14 * k; ctx.globalAlpha *= 0.35; ctx.fillRect(-w / 2, -h / 2, w, h); ctx.globalAlpha /= 0.35; ctx.fillRect(-w / 2, -h / 2, w * p, h); }
  ctx.restore();
  return pl.box(w, Math.max(h, 60 * k));
}
function drawText(ctx: CanvasRenderingContext2D, l: Layer, t: Ticks): Box | null {
  const W = ctx.canvas.width, size = Math.round(W * (l.size || 0.1)), words = (l.text || "").trim();
  if (!words) return null;
  ctx.save();
  const pl = place(ctx, l, t);
  ctx.font = FONT[l.font || "display"].replace("$", String(size)); ctx.textAlign = "center"; ctx.textBaseline = "middle";
  const lines = words.split("\n").flatMap(x => wrapLines(ctx, x, W * 0.88, 99)), lh = size * (l.font === "display" || !l.font ? 1.0 : 1.2);
  const w = Math.max(...lines.map(x => ctx.measureText(x).width)) + size * 0.6, h = lines.length * lh + size * 0.3;
  let left = Math.ceil(words.length * pl.typed);
  if (l.bg === "box") { ctx.fillStyle = "rgba(9,9,13,.82)"; ctx.fillRect(-w / 2, -h / 2, w, h); }
  lines.forEach((full, i) => {
    const x = full.slice(0, Math.max(0, left)); left -= full.length + 1;
    const y = -((lines.length - 1) * lh) / 2 + i * lh;
    if (l.bg === "outline") { ctx.lineJoin = "round"; ctx.lineWidth = size * 0.16; ctx.strokeStyle = "#09090D"; ctx.strokeText(x, 0, y); }
    else if (l.bg !== "box") { ctx.shadowColor = "rgba(0,0,0,.65)"; ctx.shadowBlur = size * 0.18; ctx.shadowOffsetY = size * 0.04; }
    ctx.fillStyle = l.color || "#FFF8ED"; ctx.fillText(x, 0, y); ctx.shadowColor = "transparent";
  });
  ctx.restore();
  return pl.box(w, h);
}
/** The word being said, from each word's length: phrases are timed, single words are estimated. */
export function wordAt(text: string, p: number): number {
  const words = text.split(/\s+/).filter(Boolean), sum = words.reduce((n, w) => n + w.length + 2, 0);
  let k = 0;
  for (let i = 0; i < words.length; i++) { k += (words[i].length + 2) / sum; if (p < k) return i; }
  return words.length - 1;
}
/** How much of a phrase has been said at t. On a speed curve it follows the footage, so words light up with the voice. */
export function saidAt(d: EditDoc, q: SeqCue, t: Ticks): number {
  const l = locate(d, t), cue = l?.clip.ramp && !l.clip.media ? d.captions.find(c => c.id === q.id) : undefined;
  return cue ? Math.max(q.p0, Math.min(q.p1, (srcAt(l!.clip, l!.offset) - cue.start) / (cue.end - cue.start))) : q.p0 + ((q.p1 - q.p0) * (t - q.start)) / (q.end - q.start);
}
/** Draw creator-styled captions, or restore render captions when fully covered by B-roll. */
function drawCaption(ctx: CanvasRenderingContext2D, d: EditDoc, t: Ticks, covered: boolean) {
  const q=captionAt(d,t,covered);
  if (!q) return;
  const st=q.style;
  const W = ctx.canvas.width, H = ctx.canvas.height, size = Math.round(W * 0.058 * st.size);
  ctx.save();
  ctx.font = FONT.body.replace("$", String(size)); ctx.textBaseline = "middle";
  const lines = wrapLines(ctx, q.text, W * 0.82, q.cue ? st.lines : 4), lh = size * 1.2, top = H * st.anchor - (lines.length * lh) / 2;
  // Scale a restored long line to the safe width without dropping spoken words.
  if(!q.cue){
    const widest=Math.max(...lines.map(l=>ctx.measureText(l).width));
    if(widest>W*.82){const k=W*.82/widest;ctx.translate(W/2,0);ctx.scale(k,1);ctx.translate(-W/2,0);}
  }
  if (st.bg) {
    const w = Math.max(...lines.map(l => ctx.measureText(l).width)) + size;
    ctx.fillStyle = "rgba(14,14,14,.78)"; ctx.fillRect(W / 2 - w / 2, top - size * 0.3, w, lines.length * lh + size * 0.6);
    if (!st.words) { ctx.fillStyle = st.emphasis; ctx.fillRect(W / 2 - w / 2, top - size * 0.3, size * 0.18, lines.length * lh + size * 0.6); }
  }
  const hot = st.words && q.cue ? wordAt(q.text, saidAt(d, q.cue, t)) : -1;
  let n = 0;
  lines.forEach((l, i) => {
    const y = top + lh * (i + 0.5); let x = (W - ctx.measureText(l).width) / 2;
    for (const w of l.split(" ")) {
      if (!st.bg) { ctx.lineJoin = "round"; ctx.lineWidth = size * 0.14; ctx.strokeStyle = "#000"; ctx.strokeText(w, x, y); }
      ctx.fillStyle = n === hot ? st.emphasis : "#fff"; ctx.fillText(w, x, y);
      x += ctx.measureText(w + " ").width; n++;
    }
  });
  ctx.restore();
}
