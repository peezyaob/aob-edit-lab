// Plays an edit: main clips, B-roll, sound layers and every effect, on one clock. The viewer and
// the export use this same class, so the saved file matches what he saw.
// - Two video elements take turns on the main file and three on files added from the phone: the next
//   clips are already rolling when a cut arrives, so cuts don't stall and music never skips.
// - In a dissolve both clips roll at once, each on its own element, and their sound crosses over with the picture.
// - A master song can run on past the footage. The clock keeps going and the picture is black.
// - The sound clock is the master. Video that drifts is nudged back, never the music.
import { TB, adjoins, clipLen, crossing, dissolveAt, fileOf, locate, offAt, sec, speedAt, srcAt, srcFree, totalLen, type Clip, type Crossing, type EditDoc, type Layer, type Ticks } from "./editModel.ts";
import { FONTS_USED, Grader, compose, frameSize, mixAt, needsGrade, type Box, type Pic } from "./compose.ts";
import { crossGain, gainAt, pickMime, rampGain } from "./renderDraft.ts";
import { fitLayers, isAudio, layerGain, speech } from "./layers.ts";
import { CUBE, getAsset } from "./media.ts";
import { hasLut, parseCube, type Cube } from "./color.ts";

const PRE = 0.12, AHEAD = 1.2, FAR = 3, MAIN = [0, 1], ADDED = [2, 3, 4];
export const NO_PICTURE = "This browser can't show the picture of this video, so it can't be edited here. Try Safari, or save the video as an H.264 MP4 first.";
// An iPhone refuses the microphone while the page is set to playback only, so recording switches it for a while.
let mic = false;
function soundMode() { const nav = navigator as Navigator & { audioSession?: { type: string } }; if (nav.audioSession) try { nav.audioSession.type = mic ? "play-and-record" : "playback"; } catch { /* older Safari */ } }
export function micMode(on: boolean) { mic = on; soundMode(); }
const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
const heard = (el: HTMLElement, ev: string, ms: number) => new Promise<boolean>(r => {
  const end = (v: boolean) => { clearTimeout(t); el.removeEventListener(ev, yes); r(v); }, yes = () => end(true), t = setTimeout(() => end(false), ms);
  el.addEventListener(ev, yes);
});
/** Shows a file's picture at `at` seconds. An iPhone loads no picture until a file is moved or played, so it is moved as soon as its length is known. */
async function firstFrame(v: HTMLVideoElement, at: number, ms: number) {
  if (v.readyState < 1 && !await heard(v, "loadedmetadata", ms)) return;
  const there = heard(v, "seeked", ms); v.currentTime = at; await there;
}

/** An added file the edit uses that isn't in this browser any more. */
export type Lost = { id: string; name: string; kind: "sound" | "picture" | "lut" };
export class Player {
  t: Ticks = 0; playing = false; original = false; flat = false; painted = 0; colorOk = true;
  missing: string[] = []; lost: Lost[] = [];
  size: [number, number] = [0, 0];
  onTick: (t: Ticks, boxes: Box[]) => void = () => {};
  onState: (s: "playing" | "paused" | "waiting") => void = () => {};
  onReady: (seconds: number) => void = () => {};
  onFail: () => void = () => {};
  onRoll: () => Promise<void> = async () => {}; // the footage is about to move
  private doc: EditDoc | null = null;
  private ctx: CanvasRenderingContext2D;
  private host = document.createElement("div");
  private els: HTMLVideoElement[] = [];
  private gains: GainNode[] = [];
  private on = 0; private index = 0;
  private files = new Map<string, string>(); private holds: string[] = ["", "", "", "", ""]; private used = [0, 0, 0, 0, 0]; private uses = 0; private shape: [number, number] = [0, 0]; // added files, and which one each element holds
  private ahead: { index: number; slot: number; set: boolean; rolling: boolean }[] = []; private tail: { index: number; slot: number } | null = null; private side = -1; // the clip leaving in a dissolve, and the element showing the second clip
  private cubes = new Map<string, Cube>(); private small: HTMLCanvasElement | null = null;
  private ac: AudioContext | null = null; private bus: AudioNode | null = null; private late: DelayNode | null = null;
  private t0 = 0; private raf = 0; private run = 0; private want: Ticks | null = null;
  private cors = true; private blessed = false; private dead = false;
  private grader: Grader | null = null; private remade = 0; private opens = 0;
  private pics = new Map<string, HTMLImageElement>(); private clips = new Map<string, HTMLVideoElement>();
  private sounds = new Map<string, AudioBuffer>(); private urls = new Map<string, string>(); // one link for each file
  private live: { src: AudioBufferSourceNode; g: GainNode }[] = [];
  restarts = 0;

  constructor(private canvas: HTMLCanvasElement, private quality: number, private rec?: { stream: MediaStreamAudioDestinationNode | null }) {
    this.ctx = canvas.getContext("2d")!;
    // iOS only decodes video that is on the page, so the players sit behind the canvas, 2px wide.
    this.host.style.cssText = "position:fixed;left:0;top:0;width:2px;height:2px;overflow:hidden;opacity:.01;pointer-events:none;z-index:-1";
    this.host.setAttribute("aria-hidden", "true"); document.body.append(this.host);
    try { this.grader = new Grader(); } catch { this.colorOk = false; }
  }
  private make(muted = false) {
    const v = document.createElement("video");
    v.playsInline = true; v.preload = "auto"; v.muted = muted; v.disableRemotePlayback = true; this.host.append(v);
    return v;
  }
  /** Open a link. Opening another one later keeps the same elements, so a tap that unlocked them still counts. */
  load(url: string) {
    if (!this.els.length) {
      this.els = [...MAIN, ...ADDED].map(() => this.make());
      const settled = (e: HTMLVideoElement) => { if (this.playing || this.dead) return; if (this.want !== null) { const t = this.want; this.want = null; this.seek(t); } else if ((e === this.els[this.on] || e === this.els[this.side]) && !this.els[this.on].seeking && !this.els[this.side]?.seeking) this.draw(); };
      this.els.forEach(e => { e.addEventListener("loadedmetadata", () => { if (this.want !== null) settled(e); }); e.addEventListener("seeked", () => settled(e)); e.addEventListener("loadeddata", () => settled(e)); });
    }
    this.halt(); this.cors = true; this.colorOk = !!this.grader;
    const main = this.els.slice(0, ADDED[0]), [a] = main, n = ++this.opens; let opened = false, failed = false;
    const set = () => main.forEach(e => { if (this.cors) e.crossOrigin = "anonymous"; else e.removeAttribute("crossorigin"); e.src = url; });
    const bad = () => {
      if (this.dead || failed) return;
      if (this.cors && !opened && !url.startsWith("blob:")) { this.cors = false; this.colorOk = false; set(); return; } // plays, but its pixels can't be read
      failed = true; this.onFail();
    };
    main.forEach(e => { e.onerror = bad; });
    a.onloadedmetadata = async () => {
      opened = true;
      if (!a.videoWidth) { await heard(a, "resize", 1500); if (this.dead || failed || n !== this.opens) return; }
      this.shape = [a.videoWidth, a.videoHeight]; this.fit(); this.onReady(a.duration);
    };
    a.onloadeddata = () => this.draw();
    set();
  }
  /** Swap in a file already on the phone, keeping the elements the tap unlocked. */
  async swap(url: string) { this.els.slice(0, ADDED[0]).forEach(e => { e.onerror = null; e.src = url; }); await firstFrame(this.els[0], 0, 20000); this.fit(); }
  get readable() { return this.cors; }
  get sourceSize(): [number, number] { return this.shape; }
  private fit() {
    const [vw, vh] = this.sourceSize; if (!this.doc || !vw) return;
    const [W, H] = frameSize(this.doc, vw, vh), k = Math.min(1, this.quality / Math.min(W, H)), w = Math.round((W * k) / 2) * 2, h = Math.round((H * k) / 2) * 2;
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    this.size = [W, H];
  }
  setQuality(q: number) { this.quality = q; this.fit(); this.draw(); }
  setDoc(d: EditDoc) {
    const old = this.doc; this.doc = d; this.fit();
    const timing = (x: EditDoc | null) => x && JSON.stringify([x.clips.map(c => [c.id, c.in, c.out, c.speed, c.media, c.ramp, c.dissolve]), (x.layers || []).filter(isAudio)]);
    void this.gather();
    if (this.playing) { if (timing(old) !== timing(d)) void this.start(Math.min(this.t, totalLen(d) - 1)); }
    else if (old && timing(old) !== timing(d)) this.seek(Math.min(this.t, totalLen(d)));
    else this.draw();
  }

  // --- added files ---------------------------------------------------------------------------
  private getting = new Map<string, Promise<void>>();
  private link(id: string, b: Blob) { let u = this.urls.get(id); if (!u) this.urls.set(id, u = URL.createObjectURL(b)); return u; }
  /** Let go of files the edit no longer uses. Undo loads them again. A file an element still holds waits for the next time. */
  private free(d: EditDoc) {
    if (this.playing) return;
    const layers = new Set((d.layers || []).map(l => l.id)), used = new Set([...(d.layers || []).map(l => l.media), ...d.clips.flatMap(c => [c.media, c.fx?.lut?.id])]);
    for (const [id, v] of this.clips) if (!layers.has(id)) { this.clips.delete(id); this.getting.delete("v:" + id); v.removeAttribute("src"); v.load(); v.remove(); }
    for (const id of new Set([...this.urls.keys(), ...this.sounds.keys(), ...this.cubes.keys()])) {
      if (used.has(id) || this.holds[this.on] === id || (this.side >= 0 && this.holds[this.side] === id)) continue;
      this.holds.forEach((h, i) => { if (h === id) { this.holds[i] = ""; this.els[i].removeAttribute("src"); this.els[i].load(); } });
      const u = this.urls.get(id); if (u) URL.revokeObjectURL(u);
      for (const m of [this.urls, this.sounds, this.cubes, this.pics, this.files]) m.delete(id);
      this.getting.delete(id); this.getting.delete("f:" + id);
    }
  }
  /** Load every file the edit uses. Resolves once all are ready; `missing` names the ones that aren't. */
  async gather(): Promise<void> {
    const d = this.doc; if (!d) return;
    const lost = new Map<string, Lost>();
    await Promise.all((d.layers || []).filter(l => l.media).map(async l => {
      const id = l.media!, key = l.kind === "broll" && !l.still ? "v:" + l.id : id;
      if (!this.getting.has(key)) this.getting.set(key, (async () => {
        const a = await getAsset(id); if (!a) throw new Error("gone");
        if (isAudio(l)) {
          const ac = this.audio(); if (!ac) throw new Error("no sound");
          this.sounds.set(id, await ac.decodeAudioData(await a.blob.arrayBuffer()));
        } else if (a.type.startsWith("image/")) {
          const im = new Image(); im.src = this.link(id, a.blob); await im.decode(); this.pics.set(id, im);
        } else {
          const v = this.make(true); v.src = this.link(id, a.blob); this.clips.set(l.id, v);
          v.addEventListener("seeked", () => { if (!this.playing) this.draw(); });
          await firstFrame(v, sec(l.mediaIn || 0), 15000);
        }
      })());
      try { await this.getting.get(key); } catch { this.getting.delete(key); lost.set(id, { id, name: l.name || "a file", kind: isAudio(l) ? "sound" : "picture" }); }
    }));
    const named = new Map<string, string>(); for (const c of d.clips) if (c.media) named.set(c.media, c.name || "a clip");
    const luts = new Map<string, string>(); for (const c of d.clips) if (hasLut(c.fx)) luts.set(c.fx!.lut!.id, c.fx!.lut!.name);
    await Promise.all([...named, ...luts].map(async ([id, name]) => {
      const key = "f:" + id; if (!this.getting.has(key)) this.getting.set(key, (async () => {
        const a = await getAsset(id); if (!a) throw new Error("gone");
        if (a.type !== CUBE) { this.files.set(id, this.link(id, a.blob)); return; }
        const c = parseCube(await a.blob.text()); if ("error" in c) throw new Error(c.error); this.cubes.set(id, c);
      })());
      try { await this.getting.get(key); } catch { this.getting.delete(key); lost.set(id, { id, name, kind: luts.has(id) ? "lut" : "picture" }); }
    }));
    if (this.dead || d !== this.doc) return;
    this.missing = [...lost.values()].map(l => l.name); this.lost = [...lost.values()]; this.free(d);
    if (!this.playing) { if (named.size) this.seek(this.t); else { this.roll(false); this.draw(); } }
  }
  hasLut(id: string) { return this.cubes.has(id); }
  /** The element that will show a clip: one already holding its file if it can, never one in `busy`. */
  private slotFor(c: Clip, busy: number[]): number {
    const free = (c.media ? ADDED : MAIN).filter(i => !busy.includes(i)); if (!free.length) return -1;
    if (free.includes(this.on) && this.holds[this.on] === fileOf(c)) return this.on;
    if (!c.media) return free[0];
    return free.find(i => this.holds[i] === c.media) ?? free.sort((a, b) => this.used[a] - this.used[b])[0];
  }
  private hold(i: number, c: Clip): boolean {
    this.used[i] = ++this.uses; if (!c.media || this.holds[i] === c.media) return true;
    const url = this.files.get(c.media); if (!url) return false;
    this.els[i].pause(); this.holds[i] = c.media; this.els[i].src = url; return true;
  }
  sound(id: string) { return this.sounds.get(id); }
  private media = (l: Layer): Pic | null => {
    const im = this.pics.get(l.media!); if (im) return im;
    const v = this.clips.get(l.id); return v && v.readyState >= 2 ? v : null;
  };
  private roll(running: boolean) {
    for (const [id, v] of this.clips) {
      const l = this.doc?.layers?.find(x => x.id === id), on = !!l && !l.hidden && this.t >= l.start - (running ? TB * AHEAD : 0) && this.t < l.end;
      if (!l || !on) { if (!v.paused) v.pause(); continue; }
      const at = sec((l.mediaIn || 0) + Math.max(0, this.t - l.start)), off = Math.abs(v.currentTime - at);
      if (running && this.t >= l.start) { if (v.paused) void v.play().catch(() => {}); if (off > 0.25 && !v.seeking) v.currentTime = at; }
      else { if (!v.paused) v.pause(); if (off > 0.02 && !v.seeking) v.currentTime = at; }
    }
  }

  // --- drawing and seeking --------------------------------------------------------------------
  private scene(d: EditDoc, quality: number) {
    const l = locate(d, Math.min(this.t, totalLen(d))), right = !!l && this.holds[this.on] === fileOf(l.clip), x = crossing(d, l), w = x && this.side >= 0 && this.side !== this.on && this.holds[this.side] === fileOf(x.clip) ? this.els[this.side] : null;
    return { main: right ? this.els[this.on] : null, side: w && w.readyState >= 2 ? w : null, media: this.media, grader: this.cors ? this.grader : null, original: this.original, flat: this.flat, lut: (id: string) => this.cubes.get(id), quality };
  }
  /** The footage at the playhead with its color, small, for the scopes: no captions, no layers. Null when its pixels can't be read. */
  sample(): ImageData | null {
    const d = this.doc; if (!d || !this.cors || this.dead || !this.canvas.width) return null;
    const c = this.small ??= document.createElement("canvas"), w = 160, h = Math.round((w * this.canvas.height) / this.canvas.width); if (c.height !== h || c.width !== w) { c.width = w; c.height = h; }
    try { const x = c.getContext("2d", { willReadFrequently: true })!; compose(x, { ...d, layers: d.layers?.filter(l => l.master), capStyle: undefined }, Math.min(this.t, totalLen(d)), this.scene(d, 480)); return x.getImageData(0, 0, w, h); } catch { return null; }
  }
  draw() {
    const d = this.doc; if (!d || this.dead) return;
    const paint = () => compose(this.ctx, d, Math.min(this.t, totalLen(d)), this.scene(d, Math.max(this.canvas.width, this.canvas.height)));
    let r = paint();
    if (!r.graded && this.grader?.lost && this.remade < 3) { this.remade++; try { this.grader = new Grader(); r = paint(); } catch { this.grader = null; } }
    if (!r.graded) this.colorOk = false;
    this.painted++; this.onTick(this.t, r.boxes);
  }
  seek(t: Ticks) {
    const d = this.doc; if (!d) return;
    this.t = Math.max(0, Math.min(Math.round(t), totalLen(d)));
    if (this.playing) { void this.start(this.t); return; }
    const l = locate(d, this.t); if (!this.els.length) return;
    if (!l) { this.want = null; this.roll(false); this.draw(); return; } // the song has run past the footage
    const i = this.slotFor(l.clip, []); if (!this.hold(i, l.clip)) { this.on = i; this.draw(); return; }
    this.on = i; const v = this.els[i];
    const x = crossing(d, l), w = this.second(x);
    // An iPhone loads no picture until a file is moved or played, so one that has only its length is moved, not waited for.
    if (v.seeking || (l.clip.media && v.readyState < 1) || (w && (w.seeking || w.readyState < 1))) { this.want = this.t; this.onTick(this.t, []); return; }
    const move = [[v, sec(srcAt(l.clip, l.offset))] as const, ...(w ? [[w, sec(srcFree(x!.clip, x!.off))] as const] : [])].filter(([e, at]) => e.readyState === 1 || Math.abs(e.currentTime - at) >= 0.004);
    this.roll(false);
    if (!move.length) this.draw(); else { for (const [e, at] of move) e.currentTime = at; this.onTick(this.t, []); }
  }

  /** The element for a dissolve's second clip, holding its file. */
  private second(x: Crossing | null): HTMLVideoElement | null {
    this.side = -1; if (!x) return null;
    const i = this.slotFor(x.clip, [this.on]); if (i < 0 || !this.hold(i, x.clip)) return null;
    this.side = i; return this.els[i];
  }

  // --- playing ---------------------------------------------------------------------------------
  audio(): AudioContext | null {
    if (this.ac || typeof AudioContext === "undefined") return this.ac;
    this.ac = new AudioContext();
    this.bus = this.rec ? (this.rec.stream = this.ac.createMediaStreamDestination()) : this.ac.destination;
    if (this.rec) { this.late = this.ac.createDelay(1); this.late.connect(this.bus); }
    return this.ac;
  }
  /** Hold added sound back while recording, by as much as the recorder writes the picture late. */
  holdSound(s: number) { if (this.late) this.late.delayTime.value = s; }
  /** Call inside a tap. Phones only let sound start from one. */
  unlock() {
    soundMode();
    const ac = this.audio(); if (ac && ac.state !== "running") void ac.resume();
    if (this.blessed) return; this.blessed = true;
    if (ac && this.cors) this.gains = this.els.map(e => { const g = ac.createGain(); g.gain.value = 0; ac.createMediaElementSource(e).connect(g).connect(this.bus!); return g; });
    this.els.forEach((e, i) => {
      if (i === this.on && !this.rec) return; // the viewer plays this one right away; a save loads first, long after the tap
      if (!e.src) { void e.play().catch(() => {}); e.pause(); return; } // nothing in it yet; the tap still counts
      void e.play().then(() => { if (!(this.playing && (i === this.on || i === this.side)) && !this.ahead.some(a => a.slot === i && a.rolling)) e.pause(); }).catch(() => {});
    });
  }
  async play() {
    const d = this.doc; if (!d) return;
    this.unlock();
    await this.gather();
    // The first sound of a visit takes a moment to wake up. Starting before it has would jump the clock, and leave a song silent.
    if (this.ac && this.ac.state !== "running") await Promise.race([this.ac.resume().catch(() => {}), wait(800)]);
    if (this.dead) return;
    const gone = d.clips.find(c => c.media && !this.files.has(c.media)); if (gone) throw new Error(`Missing from this device: ${gone.name || "a clip"}. Remove that clip or add the file again.`);
    await this.start(this.t >= totalLen(d) - TB / 30 ? 0 : this.t);
  }
  pause() { this.halt(); this.onState("paused"); this.seek(this.t); }
  private halt() {
    this.run++; this.playing = false; cancelAnimationFrame(this.raf);
    this.els.forEach(e => e.pause()); this.clips.forEach(e => e.pause());
    this.gains.forEach(g => g.gain.cancelScheduledValues(0)); this.hush();
    this.parted = false; this.ahead = []; this.tail = null; this.side = -1; this.want = null; // a scrub still settling must not pull the playhead back later
  }
  private hush() { const now = this.ac?.currentTime || 0; for (const { src, g } of this.live) { g.gain.cancelScheduledValues(now); g.gain.setTargetAtTime(0, now, 0.005); try { src.stop(now + 0.03); } catch { /* not started */ } } this.live = []; }
  /** The sound clock, or the page's while sound is off. When it changes over, `t0` moves with it, so the playhead stays where it is. */
  private time() {
    const page = performance.now() / 1000, sound = this.ac?.currentTime || 0, on = this.ac?.state === "running";
    if (on !== this.bySound) { this.t0 += on ? sound - page : page - sound; this.bySound = on; this.relay = on; }
    return on ? sound : page;
  }
  private sawAt = -1; private sawWhen = 0; private held = false; // when the footage last moved, and whether the screen says it is waiting for it
  private parted = false; private partedAt = 0; private strikes = 0; private moving = 0; // added sound stopped because the footage fell behind it
  private bySound = false; private relay = false; // relay: sound woke up mid-play, so the added sounds have to be laid again
  private clock(): Ticks { return Math.round((this.time() - this.t0) * TB); }
  private level(i: number, g: number) {
    if (this.gains[i]) this.gains[i].gain.setTargetAtTime(g, this.ac!.currentTime, 0.006);
    else { this.els[i].muted = g === 0; try { this.els[i].volume = Math.min(1, g); } catch { /* iOS */ } }
  }
  private rate(v: HTMLVideoElement, r: number) { const x = v as HTMLVideoElement & { webkitPreservesPitch?: boolean }; x.preservesPitch = true; x.webkitPreservesPitch = true; if (Math.abs(v.playbackRate - r) > 0.001) v.playbackRate = r; }

  /** Keep an element on its clip's speed, nudging back any drift. While a speed curve is changing, and so silent, it is steered closely; where it can be heard it is left alone. */
  private pace(v: HTMLVideoElement, c: Clip, off: Ticks, drift: number, speed: number) {
    const nudge = (k: number) => 1 - Math.max(-k, Math.min(k, drift * (k / 0.08)));
    if (rampGain(c, off) >= 1) { const r = Math.abs(drift) > 0.03 ? speed * nudge(0.08) : speed; if (this.rec || r === speed || Math.abs(v.playbackRate - r) > 0.015 * r) this.rate(v, r); }
    else { const r = Math.max(0.2, Math.min(4.4, speed * nudge(0.2))); if (Math.abs(v.playbackRate - r) > 0.015 * r) this.rate(v, r); } // small steps: every change costs the phone something
  }
  /** Get the footage moving from t, then line the sound up with the frame actually showing. */
  private async start(t: Ticks): Promise<void> {
    const d = this.doc!; this.halt(); const run = this.run;
    this.playing = true; this.t = t; this.onState("waiting");
    const l = locate(d, t);
    if (!l) { // only the song is left
      if (t >= totalLen(d)) { this.pause(); return; }
      this.index = d.clips.length; this.els.forEach((_, i) => this.level(i, 0));
      if (this.rec) { await this.onRoll(); if (run !== this.run) return; }
      this.t0 = this.time() - sec(t); this.relay = false; this.onState("playing"); this.lay(d, t); this.frame(); return;
    }
    const slot = this.slotFor(l.clip, []); this.on = slot; this.index = l.index; const v = this.els[slot];
    if (!this.hold(slot, l.clip)) { this.pause(); return; }
    const x = crossing(d, l), w = this.second(x), at = sec(srcAt(l.clip, l.offset)), from = [[v, at, speedAt(l.clip, srcAt(l.clip, l.offset))] as const, ...(w ? [[w, sec(srcFree(x!.clip, x!.off)), speedAt(x!.clip, srcFree(x!.clip, x!.off))] as const] : [])];
    if (w && x!.leaving) this.tail = { index: x!.index, slot: this.side }; else if (w) this.ahead = [{ index: x!.index, slot: this.side, set: true, rolling: true }];
    await Promise.all(from.map(async ([e, to, r]) => {
      if (e.readyState < 1) { await heard(e, "loadedmetadata", 10000); if (run !== this.run) return; }
      this.rate(e, r); if (Math.abs(e.currentTime - to) > 0.004 || e.seeking || e.readyState < 2) { const there = heard(e, "seeked", 10000); e.currentTime = to; await there; }
    }));
    if (run !== this.run) return;
    this.els.forEach((_, i) => this.level(i, 0));
    if (this.rec) { await this.onRoll(); if (run !== this.run) return; }
    try { await Promise.all(from.map(([e]) => e.play())); } catch { if (run === this.run) { this.halt(); this.onState("paused"); throw new Error("Tap play again to start the video."); } return; }
    for (let i = 0; i < 100 && from.some(([e, to]) => e.currentTime <= to && !e.ended); i++) await wait(10);
    if (run !== this.run) return;
    const seq = Math.max(t, l.seqStart + offAt(l.clip, Math.round(v.currentTime * TB)));
    this.t0 = this.time() - sec(seq); this.relay = false;
    this.onState("playing"); this.lay(d, seq); this.t = seq; this.sawAt = -1; this.sawWhen = this.moving = performance.now(); this.held = false; this.frame();
  }
  private lay(doc: EditDoc, from: Ticks) {
    const ac = this.ac; if (!ac || !this.bus) return;
    const d = fitLayers(doc), talk = speech(d), total = totalLen(d);
    for (const l of d.layers || []) {
      const buf = isAudio(l) && !l.hidden ? this.sounds.get(l.media!) : null; if (!buf) continue;
      const a = Math.max(from, l.start), b = Math.min(l.end, total, l.start + Math.round(buf.duration * TB) - (l.mediaIn || 0)); if (b <= a) continue;
      const src = ac.createBufferSource(), g = ac.createGain(); src.buffer = buf; src.connect(g).connect(this.late || this.bus);
      const when = (x: Ticks) => Math.max(ac.currentTime, this.t0 + sec(x));
      g.gain.setValueAtTime(layerGain(l, a, talk), when(a));
      if (l.fadeIn || l.fadeOut || l.duck) for (let x = a + 6000; x < b; x += 6000) g.gain.linearRampToValueAtTime(layerGain(l, x, talk), when(x));
      src.start(when(a), sec((l.mediaIn || 0) + a - l.start), sec(b - a)); this.live.push({ src, g });
    }
  }
  private frame = () => {
    const d = this.doc; if (!this.playing || !d || this.dead) return;
    const now = this.clock(), total = totalLen(d);
    if (this.relay) { this.relay = false; if (!this.parted) { this.hush(); this.lay(d, Math.max(0, now)); } }
    // A recording ends on its last frame: one drawn at the end would show footage from past the cut.
    if (now >= total) { this.t = total; if (this.rec) this.onTick(total, []); else this.draw(); this.halt(); this.onState("paused"); this.onEnd(); return; }
    const l = locate(d, Math.max(0, now)), was = this.t; this.t = Math.max(0, now);
    if (!l) {
      if (this.index < d.clips.length) { this.index = d.clips.length; this.ahead = []; this.tail = null; this.side = -1; this.els.forEach((e, i) => { this.level(i, 0); e.pause(); }); }
      if (this.parted) { this.parted = false; this.lay(d, this.t); } // only the music is left: nothing to wait for
      this.roll(true); this.draw(); this.raf = requestAnimationFrame(this.frame); return;
    }
    if (l.index !== this.index) {
      const prev = d.clips[this.index], up = this.ahead.find(a => a.index === l.index);
      if (l.index === this.index + 1 && adjoins(prev, l.clip)) this.index = l.index; // a split with nothing removed: keep rolling
      else if (up?.rolling) {
        const old = this.on, more = dissolveAt(d, l.index); this.on = up.slot;
        if (more && l.offset < more.after) this.tail = { index: this.index, slot: old }; else { this.level(old, 0); this.els[old].pause(); }
        this.index = l.index; this.ahead = this.ahead.filter(a => a.index > l.index);
      } else { void this.again(l.seqStart); return; }
    }
    const v = this.els[this.on], drift = v.currentTime - sec(srcAt(l.clip, l.offset)), speed = speedAt(l.clip, srcAt(l.clip, l.offset));
    // The clip's own sound is all there is to keep time with, so the playhead waits for the footage. Stopping, jumping and
    // starting again each time it fell a third of a second behind played as a stutter on an iPhone (2026-12-23).
    const alone = !this.rec && !this.tail && !this.ahead.some(a => a.rolling) && !crossing(d, l) && rampGain(l.clip, l.offset) >= 1;
    // Added music leads while the footage keeps up. When it can't, the music stops with it and comes back once the footage
    // runs steadily, instead of the whole edit jumping and starting again. Each stop close to the last waits longer.
    if (alone && this.live.length && !v.ended && (Math.abs(drift) > 0.35 || (v.readyState < 3 && drift < -0.15))) {
      const cut = performance.now(); this.strikes = cut - this.partedAt < 8000 ? Math.min(3, this.strikes + 1) : 0;
      this.hush(); this.parted = true; this.partedAt = this.moving = cut;
    }
    // Followed on every frame, through dissolves and changing speeds too, so neither reads as footage that stopped.
    const page = performance.now(); if (v.currentTime !== this.sawAt || v.ended) { if (page - this.sawWhen > 200) this.moving = page; this.sawAt = v.currentTime; this.sawWhen = page; }
    const still = page - this.sawWhen, steady = this.parted && still < 100 && v.readyState >= 3 && page - this.moving > 300 * 2 ** this.strikes;
    if (alone && !this.live.length) {
      this.rate(v, speed);
      if (still > 4000) { this.sawWhen = page; void this.again(this.t); return; }
      if (still > 400 !== this.held) { this.held = !this.held; this.onState(this.held ? "waiting" : "playing"); }
      if (!v.ended && Math.abs(drift) > 0.06) {
        const at = Math.min(l.seqStart + clipLen(l.clip) - 1, Math.max(was, l.seqStart + offAt(l.clip, Math.round(v.currentTime * TB)))); // never backwards
        this.t0 = this.time() - sec(at); this.t = at;
      } else if (steady) { this.parted = false; this.partedAt = page; this.lay(d, this.t); }
      this.side = -1;
    } else if (!v.ended && (Math.abs(drift) > 0.35 || (v.readyState < 3 && drift < -0.15))) { void this.again(this.t); return; }
    else {
      this.pace(v, l.clip, l.offset, drift, speed);
      if (steady && !this.rec && !this.live.length && Math.abs(drift) < 0.06) { this.parted = false; this.partedAt = page; this.lay(d, this.t); }
    }
    // The second clip of a dissolve. If it isn't really rolling there, stop and line both up rather than show the wrong frame.
    const x = crossing(d, l), slot = !x ? -1 : x.leaving ? this.tail?.index === x.index ? this.tail.slot : -1 : this.ahead.find(a => a.index === x.index && a.rolling)?.slot ?? -1;
    if (x) {
      const w = this.els[slot], src = srcFree(x.clip, x.off), off = w ? w.currentTime - sec(src) : 9;
      if (!w || w.readyState < 2 || Math.abs(off) > 0.35) { void this.again(this.t); return; }
      this.pace(w, x.clip, x.off, off, speedAt(x.clip, src)); this.level(slot, this.original ? 0 : gainAt(x.clip, x.off) * crossGain(x.p, x.leaving));
    } else if (this.tail) { this.level(this.tail.slot, 0); this.els[this.tail.slot].pause(); this.tail = null; }
    this.side = slot;
    this.level(this.on, this.original ? 1 : gainAt(l.clip, l.offset) * (x ? crossGain(x.p, !x.leaving) : 1));
    // Line up the next clips on spare elements, then start each just before its cut. Added files are opened earlier.
    let left = sec(clipLen(l.clip) - l.offset);
    for (let k = l.index + 1; k < d.clips.length && left < FAR; left += sec(clipLen(d.clips[k++]))) {
      const n = d.clips[k], lead = dissolveAt(d, k)?.before || 0, due = left - sec(lead); if (adjoins(d.clips[k - 1], n) || (!n.media && due >= AHEAD)) continue;
      let a = this.ahead.find(x => x.index === k);
      if (!a) {
        const slot = this.slotFor(n, [this.on, ...(this.tail ? [this.tail.slot] : []), ...this.ahead.map(x => x.slot)]); if (slot < 0 || !this.hold(slot, n)) continue;
        this.els[slot].pause(); this.level(slot, 0); a = { index: k, slot, set: false, rolling: false }; this.ahead.push(a);
      }
      const w = this.els[a.slot], start = srcFree(n, -lead), fast = speedAt(n, start), pre = Math.min(PRE, sec(start) / fast);
      if (!a.set) { if (w.readyState < 1) continue; this.rate(w, fast); w.currentTime = Math.max(0, sec(start) - pre * fast); a.set = true; }
      const it = a; if (!it.rolling && due <= pre + 0.02 && !w.seeking) { it.rolling = true; void w.play().catch(() => { it.rolling = false; }); }
    }
    this.roll(true);
    // Footage can run a frame ahead of the edit. In a saved file that frame, from past the cut, would flash by, so the last good one stays.
    // The picture on screen can be a frame newer than the time the footage reports, hence the frame and a half. Never more than half a clip.
    const over = this.rec && !x && v.currentTime > sec(l.clip.out) - Math.min(1.5 / d.base.fps * speed, sec(l.clip.out - l.clip.in) / 2) && !(d.clips[l.index + 1] && adjoins(l.clip, d.clips[l.index + 1]));
    if (over) this.onTick(this.t, []); else this.draw();
    this.raf = requestAnimationFrame(this.frame);
  };
  onEnd: () => void = () => {};
  private async again(t: Ticks) { this.restarts++; try { await this.start(t); } catch { /* reported by state */ } }
  close() {
    this.halt(); this.dead = true;
    this.els.forEach(e => { e.onerror = null; e.removeAttribute("src"); e.load(); }); this.clips.forEach(e => { e.removeAttribute("src"); e.load(); });
    this.host.remove(); this.urls.forEach(u => URL.revokeObjectURL(u)); this.grader?.close(); this.grader = null;
    if (this.ac) void this.ac.close();
  }
}

// --- export ------------------------------------------------------------------------------------
export type Saved = { blob: Blob; mime: string; seconds: number; width: number; height: number; notes: string[] };
/** Does this edit use anything that needs the pixels of the footage? */
export const usesColor = (d: EditDoc) => d.clips.some(c => needsGrade(c.fx, { ...mixAt({ ...d, layers: [] }, 0), mono: 0, glitch: 0 })) || (d.layers || []).some(l => !l.hidden && l.kind === "effect" && (l.effect === "mono" || l.effect === "glitch"));

/** How many seconds late the picture lands against added sound in a file this browser records. Recorders start their
 *  sound and picture tracks at different moments, about a tenth of a second apart in some. Records a moment of
 *  flashes and beeps with the real canvas and settings, then reads it back. Null when it can't be measured. */
async function lateBy(canvas: HTMLCanvasElement, ac: AudioContext, sound: MediaStreamAudioDestinationNode, fps: number, options: MediaRecorderOptions, draw: () => void): Promise<number | null> {
  const c = canvas.getContext("2d")!, v = document.createElement("video"), GAP = 0.3, N = 3; let url = "", R: MediaRecorder | null = null, on = true;
  const work = async () => {
    if (ac.state !== "running" || !("requestVideoFrameCallback" in v)) return null;
    const parts: Blob[] = [], fill = (w: boolean) => { draw(); c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.filter = "none"; c.globalCompositeOperation = "source-over"; c.fillStyle = w ? "#fff" : "#000"; c.fillRect(0, 0, canvas.width, canvas.height); c.restore(); };
    fill(false); await wait(100);
    const track = canvas.captureStream(fps).getVideoTracks()[0]; R = new MediaRecorder(new MediaStream([track, ...sound.stream.getAudioTracks()]), options); R.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
    R.start(1000); for (let i = 0; i < 3; i++) { fill(false); await wait(30); } R.pause(); await wait(30); R.resume(); // the same start as the real one
    const t0 = ac.currentTime + 0.1;
    for (let i = 0; i < N; i++) { const o = ac.createOscillator(); o.frequency.value = 1000; o.connect(sound); o.start(t0 + i * GAP); o.stop(t0 + i * GAP + GAP / 2); }
    await new Promise<void>(done => { const f = () => { const t = ac.currentTime - t0; if (!on || t > N * GAP) { done(); return; } fill(t >= 0 && t % GAP < GAP / 2); requestAnimationFrame(f); }; f(); });
    await wait(150); const stopped = heard(R as unknown as HTMLElement, "stop", 3000); R.stop(); track.stop(); if (!await stopped) return null;
    const blob = new Blob(parts, { type: options.mimeType!.split(";")[0] }), b = await ac.decodeAudioData(await blob.arrayBuffer()), ch = b.getChannelData(0), beeps: number[] = [], flashes: number[] = [];
    for (let i = 0; i < ch.length; i++) if (Math.abs(ch[i]) > 0.2 && (!beeps.length || i / b.sampleRate - beeps[beeps.length - 1] > GAP * 0.75)) beeps.push(i / b.sampleRate);
    const dot = document.createElement("canvas"); dot.width = dot.height = 1; const d = dot.getContext("2d", { willReadFrequently: true })!; let was = false;
    v.muted = true; v.playsInline = true; v.style.cssText = "position:fixed;left:0;top:0;width:2px;height:2px;opacity:.01;pointer-events:none;z-index:-1"; document.body.append(v); url = URL.createObjectURL(blob);
    const see = (_: number, m: { mediaTime: number }) => { d.drawImage(v, 0, 0, 1, 1); const lit = d.getImageData(0, 0, 1, 1).data[0] > 128; if (lit && !was) flashes.push(m.mediaTime); was = lit; if (on) v.requestVideoFrameCallback(see); };
    v.requestVideoFrameCallback(see); const over = heard(v, "ended", 4000); v.src = url; await v.play(); await over;
    if (beeps.length !== N || flashes.length !== N) return null;
    return flashes.map((x, i) => x - beeps[i]).sort((x, y) => x - y)[N >> 1];
  };
  try { return await Promise.race([work(), wait(9000).then(() => null)]); } catch { return null; }
  finally { on = false; const r = R as MediaRecorder | null; if (r && r.state !== "inactive") r.stop(); v.pause(); v.removeAttribute("src"); v.load(); v.remove(); if (url) URL.revokeObjectURL(url); }
}

/** A full copy of a file under 300 MB, or null. Gives up when saving is stopped, or when nothing has arrived for 20 seconds. */
async function wholeFile(link: string, signal: { stop: boolean }): Promise<Blob | null> {
  const off = new AbortController(); let moved = performance.now();
  const watch = setInterval(() => { if (signal.stop || performance.now() - moved > 20000) off.abort(); }, 250);
  try {
    const r = await fetch(link, { signal: off.signal }), size = Number(r.headers.get("content-length"));
    if (!r.ok || !r.body || !(size > 0 && size < 300e6)) { off.abort(); return null; }
    const parts: Uint8Array<ArrayBuffer>[] = [], from = r.body.getReader();
    for (;;) { const { done, value } = await from.read(); if (done) break; parts.push(value); moved = performance.now(); }
    return new Blob(parts, { type: r.headers.get("content-type") || "video/mp4" });
  } finally { clearInterval(watch); }
}

/** Plays the edit once and records it. Start this inside a tap. Nothing is uploaded.
 *  `fresh` gives a new link to the same footage: links from the Lab stop working after a while. */
export async function saveVideo(d: EditDoc, onProgress: (p: number) => void, signal: { stop: boolean }, fresh?: () => Promise<string>): Promise<Saved> {
  const mime = pickMime(); if (!mime) throw new Error("This browser can't record video. Try Safari or Chrome on a newer phone.");
  const canvas = document.createElement("canvas"), rec: { stream: MediaStreamAudioDestinationNode | null } = { stream: null };
  const pl = new Player(canvas, 1080, rec), total = totalLen(d);
  let blobUrl = "", film: MediaStreamTrack[] = [], recorder: MediaRecorder | null = null, link = d.base.url;
  const quit = () => { if (signal.stop) throw new Error("Saving stopped."); };
  try {
    pl.load(link); pl.unlock(); // in the tap, before anything waits
    if (fresh) { link = await Promise.race([fresh(), wait(15000).then(() => link)]).catch(() => link); quit(); }
    const ready = new Promise<void>((ok, no) => { pl.onReady = () => ok(); pl.onFail = () => no(new Error("The video didn't load, so nothing was saved.")); setTimeout(() => no(new Error("The video took too long to load. Check your connection.")), 30000); });
    if (fresh) pl.load(link);
    await ready; quit();
    if (!pl.sourceSize[0]) throw new Error(NO_PICTURE);
    if (!pl.readable) throw new Error("This file's server doesn't allow saving an edited copy from the browser.");
    // Work from a full copy when it's a sensible size, so a slow connection can't stall the recording.
    try {
      const copy = await wholeFile(link, signal); if (copy) { blobUrl = URL.createObjectURL(copy); await pl.swap(blobUrl); }
    } catch { /* keep streaming it */ }
    quit(); pl.setDoc(d); await pl.gather(); quit();
    if (pl.missing.length) throw new Error(`Missing from this device: ${pl.missing.join(", ")}. Find the file again, or remove it from the edit.`);
    if (usesColor(d) && !pl.colorOk) throw new Error("This browser can't apply color or glitch to a saved video. Remove them, or save from another device.");
    await Promise.all(FONTS_USED.map(f => document.fonts.load(f).catch(() => null)));
    const options = { mimeType: mime, videoBitsPerSecond: 12_000_000, audioBitsPerSecond: 192_000 }, ac = pl.audio(), added = (d.layers || []).some(l => isAudio(l) && !l.hidden);
    pl.seek(0); await wait(150);
    // Added sound runs on its own clock, so it's held back until it meets the picture in the file.
    const late = added && ac && rec.stream ? await lateBy(canvas, ac, rec.stream, d.base.fps, options, () => pl.draw()) : 0, shift = late === null ? 0 : Math.max(0, Math.min(0.4, late)); quit();
    if (shift) pl.holdSound(shift); if (added) { pl.draw(); await wait(100); }
    const stream = new MediaStream([...(film = canvas.captureStream(d.base.fps).getVideoTracks()), ...(rec.stream?.stream.getAudioTracks() || [])]);
    recorder = new MediaRecorder(stream, options);
    const parts: Blob[] = []; recorder.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
    const R = recorder;
    await new Promise<void>((ok, no) => {
      let moved = performance.now(), at = -1;
      const watch = setInterval(() => { if (performance.now() - moved > 20000) end(new Error("Saving got stuck, so it was stopped. Nothing was lost. Try again.")); }, 1000);
      const away = () => { if (document.hidden) end(new Error("Saving stopped because the screen closed or you switched apps. Keep this screen open and try again.")); };
      const end = (e?: Error) => { clearInterval(watch); document.removeEventListener("visibilitychange", away); pl.onTick = () => {}; pl.onState = () => {}; pl.onRoll = async () => {}; if (e) no(e); else ok(); };
      document.addEventListener("visibilitychange", away);
      R.onerror = () => end(new Error("The recording failed on this device. Free up some storage and try again."));
      // Warm the recorder up on the first frame, then hold it until the footage moves, so the first
      // word is never clipped. The repaint gives it a picture; without one it never begins.
      pl.onRoll = async () => {
        if (R.state === "inactive") { R.start(1000); for (let i = 0; i < 3; i++) { pl.draw(); await wait(30); } R.pause(); }
      };
      pl.onState = s => { if (R.state === "recording" && s === "waiting") R.pause(); else if (R.state === "paused" && s === "playing") R.resume(); };
      pl.onTick = t => {
        if (signal.stop) end(new Error("Saving stopped."));
        else if (!pl.colorOk && usesColor(d)) end(new Error("This device took the graphics away while saving, so the color would be wrong. Nothing was kept. Try again."));
        else if (pl.restarts > 40) end(new Error("This device couldn't keep up with the video. Close other apps and try again."));
        else { if (t > at) { at = t; moved = performance.now(); } onProgress(Math.min(1, t / total)); }
      };
      pl.onEnd = () => end();
      pl.play().catch(e => end(e));
    });
    await wait(60 + shift * 1000);
    if (R.state === "paused") R.resume();
    const stopped = heard(R as unknown as HTMLElement, "stop", 15000); R.stop();
    if (!await stopped) throw new Error("The recording never finished writing. Try again.");
    const blob = new Blob(parts, { type: mime.split(";")[0] });
    return { blob, mime, ...await check(blob, sec(total), canvas.width, canvas.height), notes: [
      ...(pl.restarts ? [`Playback paused ${pl.restarts} time${pl.restarts > 1 ? "s" : ""} while saving. Listen through before posting.`] : []),
      ...(late === null ? ["This browser didn't let the timing of the added sound be checked, so it may land a little early. Watch it against the picture before posting."] : [])] };
  } finally {
    if (recorder && recorder.state !== "inactive") recorder.stop();
    film.forEach(t => t.stop()); pl.close(); if (blobUrl) URL.revokeObjectURL(blobUrl);
  }
}
/** Open the saved file and make sure it is whole before calling it done. */
async function check(blob: Blob, want: number, w: number, h: number) {
  if (blob.size < 1000) throw new Error("The recording was empty. Try again with the screen open.");
  const v = document.createElement("video"), url = URL.createObjectURL(blob);
  try {
    v.muted = true; v.preload = "metadata"; v.src = url;
    if (!await heard(v, "loadedmetadata", 15000)) throw new Error("The saved file can't be opened, so it wasn't kept. Try again.");
    if (!Number.isFinite(v.duration)) { v.currentTime = 1e7; await heard(v, "durationchange", 8000); }
    const got = Number.isFinite(v.duration) ? v.duration : want;
    if (Math.abs(got - want) > Math.max(0.7, want * 0.03)) throw new Error(`The saved file came out ${got.toFixed(1)} s instead of ${want.toFixed(1)} s, so it wasn't kept. Try again.`);
    if (v.videoWidth !== w || v.videoHeight !== h) throw new Error("The saved file has the wrong shape, so it wasn't kept. Try again.");
    return { seconds: got, width: w, height: h };
  } finally { v.removeAttribute("src"); URL.revokeObjectURL(url); }
}
