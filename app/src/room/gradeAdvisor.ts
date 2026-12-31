// Compare reusable LUTs on a fixed set of colors, not on a person's footage.
// No inference about the camera profile or actual skin tones is made here.
import { sample, SIZE, type Table } from "./color.ts";
import type { FootageFit } from "./footageAdvisor.ts";

export type Style = "natural" | "warm" | "warm-dark" | "cool" | "moody" | "vivid" | "mono";
type StyleTarget = { contrast: number; warmth: number; saturation: number; mid: number; label: string };
const TARGETS: Record<Style, StyleTarget> = {
  natural: { contrast: 1, warmth: 0, saturation: 1, mid: 0.5, label: "natural color" },
  warm: { contrast: 1.05, warmth: 0.1, saturation: 1.06, mid: 0.51, label: "warm color" },
  "warm-dark": { contrast: 1.17, warmth: 0.09, saturation: 1.01, mid: 0.43, label: "warm cinematic color" },
  cool: { contrast: 1.04, warmth: -0.1, saturation: 0.93, mid: 0.49, label: "cool color" },
  moody: { contrast: 1.18, warmth: 0, saturation: 0.87, mid: 0.43, label: "deep cinematic contrast" },
  vivid: { contrast: 1.1, warmth: 0, saturation: 1.22, mid: 0.53, label: "bright, punchy color" },
  mono: { contrast: 1.1, warmth: 0, saturation: 0, mid: 0.5, label: "black and white" },
};
export function gradeStyle(look: string, mood: string): Style {
  // Respect a selected look ahead of the mood; never infer from unrelated spoken words.
  const named = (s: string): Style | undefined => {
    const t = s.toLowerCase().replace(/[-_]/g, " ");
    if (/\b(black and white|black & white|mono|monochrome|grayscale)\b/.test(t)) return "mono";
    const warm = /\b(warm|gold|golden|amber|sunset|luxury)\b/.test(t);
    const dark = /\b(dark|night|moody|cinematic|gritty|deep|low key|drama)\b/.test(t);
    if (warm && dark || /\bcinematic story\b/.test(t)) return "warm-dark";
    if (warm) return "warm";
    if (/\b(cool|blue|teal|cold|green)\b/.test(t)) return "cool";
    if (dark) return "moody";
    if (/\b(punchy|vivid|bright|energetic|high energy|bold)\b/.test(t)) return "vivid";
    if (/\b(clean|natural|neutral|documentary|explainer|soft|realistic|professional)\b/.test(t)) return "natural";
  };
  return named(look) || named(mood) || "natural";
}
export const styleLabel = (style: Style) => TARGETS[style].label;

type RGB = [number, number, number];
const GREYS = [0.15, 0.35, 0.5, 0.65, 0.85] as const;
const PATCHES: RGB[] = [[0.22, 0.18, 0.15], [0.38, 0.28, 0.21], [0.68, 0.5, 0.37], [0.82, 0.68, 0.55], [0.28, 0.46, 0.65], [0.3, 0.55, 0.35], [0.65, 0.33, 0.26]];
const lum = (c: RGB) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const chroma = (c: RGB) => Math.max(...c) - Math.min(...c);
const mean = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length;
const hex = (rgb: RGB) => "#" + rgb.map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0")).join("");
export type Traits = { contrast: number; warmth: number; saturation: number; mid: number; clipping: number; reversed: boolean; cast: number; swatches: string[]; signature: number[] };
const NORMAL_PATCHES:RGB[]=[...GREYS.map(v=>[v,v,v] as RGB),...PATCHES];
type LogReference={inputs:RGB[];display:RGB[]};
/** Find actual camera-table input points for ordinary SDR swatches. No assumed D-Log curve.
 * If the configured conversion cannot approximate a swatch, don't fabricate traits. */
export function logReference(camera:Table):LogReference|null{
  if(camera.length!==SIZE**3*3)return null;
  const inputs:RGB[]=[], display:RGB[]=[];
  for(const target of NORMAL_PATCHES){
    let best=-1,distance=Infinity;
    for(let i=0;i<camera.length;i+=3){
      const d=(camera[i]-target[0])**2+(camera[i+1]-target[1])**2+(camera[i+2]-target[2])**2;
      if(d<distance){distance=d;best=i;}
    }
    if(best<0||distance>.07**2)return null;
    const j=best/3,n=SIZE-1;
    inputs.push([j%SIZE/n,Math.floor(j/SIZE)%SIZE/n,Math.floor(j/(SIZE*SIZE))/n]);
    display.push([camera[best],camera[best+1],camera[best+2]]);
  }
  return {inputs,display};
}
function measured(all:RGB[],reference:RGB[]):Traits|null{
  if(all.some(c=>c.some(v=>!Number.isFinite(v)||v<0||v>1)))return null;
  const greys=all.slice(0,5),patches=all.slice(5),levels=greys.map(lum);
  const span=lum(reference[4])-lum(reference[0]);
  if(span<.5||reference.slice(5).some(c=>chroma(c)<.025))return null;
  return {
    contrast: (levels[4]-levels[0])/span,
    warmth: mean(greys.slice(1,4).map(c=>c[0]-c[2])),
    saturation: mean(patches.map((c,i)=>chroma(c)/chroma(reference[i+5]))),
    mid: levels[2],
    clipping: all.filter(c=>c.some(v=>v<.012||v>.988)).length/all.length,
    reversed: levels.some((v,i)=>i>0&&v+.015<levels[i-1]),
    cast: mean(greys.slice(1,4).map(c=>Math.abs(c[1]-(c[0]+c[2])*.5))),
    swatches:[greys[0],patches[1],patches[3],patches[4],greys[4]].map(hex),
    signature:all.flat(),
  };
}
export function measureGrade(table:Table):Traits|null{
  return table.length===SIZE**3*3?measured(NORMAL_PATCHES.map(v=>sample(table,...v)),NORMAL_PATCHES):null;
}
export function measureCombinedGrade(table:Table,reference:LogReference|null):Traits|null{
  return table.length===SIZE**3*3&&reference?measured(reference.inputs.map(v=>sample(table,...v)),reference.display):null;
}
/** A combined look only replaces conversion when every original clip is explicitly log.
 * The footage panel must also read every clip successfully before recommending it. */
export const allConfirmedLog=(sources:{profile:string}[],hasCamera:boolean)=>hasCamera&&sources.length>0&&sources.every(s=>s.profile==="dlogm");
export const usableCombined=(sources:{profile:string}[],hasCamera:boolean,scored:number)=>allConfirmedLog(sources,hasCamera)&&scored===sources.length;
export type Candidate = { id: string; name: string; log: boolean; traits: Traits | null; footage?: FootageFit | null };
export type Ranked = { id: string; name: string; reason: string; swatches: string[]; close: boolean; log: boolean };
/** Creative LUTs are only recommended when a conversion is configured for the stated camera
 * profile. The pre-upload Look step excludes log LUTs; only the footage panel can prove compatibility. */
export const readyForAdvice = (camera: { profile: string; lut: string }) => camera.profile === "normal" || !!camera.lut;
export const isAutoCandidate = (c: Pick<Candidate, "id" | "log">) => !!c.id && !c.log;
export function recommendGrades(candidates: Candidate[], style: Style, confirmedCombined = false): Ranked[] {
  const target = TARGETS[style], used = new Set<string>();
  const scored = candidates.flatMap(c => {
    const t = c.traits;
    if (!(isAutoCandidate(c) || (confirmedCombined && c.id && c.log && c.footage)) || !t || used.has(c.id) || t.reversed || t.clipping >= 0.34 || t.cast > 0.16 ||
      c.footage?.unsafe || t.contrast < 0.32 || (style !== "mono" && t.saturation < 0.16) || (style === "mono" && t.saturation > 0.23)) return [];
    used.add(c.id);
    const distance = Math.abs(t.contrast - target.contrast) * 1.8 + Math.abs(t.warmth - target.warmth) * 4.5
      + Math.abs(t.saturation - target.saturation) * 0.9 + Math.abs(t.mid - target.mid) * 2.8;
    const score = distance + t.clipping * 2 + t.cast * 1.8 + (c.footage?.penalty || 0);
    const tone = t.saturation < 0.23 ? "Black and white" : t.warmth > 0.045 ? "Warm balance" : t.warmth < -0.045 ? "Cool balance" : "Neutral balance";
    const contrast = t.contrast > 1.08 ? "stronger contrast" : t.contrast < 0.90 ? "softer contrast" : "moderate contrast";
    const close = score <= 0.75;
    return [{ c, t, score, row: { id: c.id, name: c.name, log:c.log, reason: tone + ", " + contrast + (c.footage ? ` · ${Math.round(c.footage.clipping*100)}% newly clipped pixels on worst of ${c.footage.tested} scored clips.` : close ? "." : " — alternative."), swatches: t.swatches, close } }];
  }).sort((a, b) => a.score - b.score || a.c.name.localeCompare(b.c.name) || a.c.id.localeCompare(b.c.id));
  const chosen: typeof scored = [];
  for (const option of scored) {
    // Nearly identical treatments are not three distinct recommendations.
    if (chosen.some(p => mean(p.t.signature.map((v, i) => Math.abs(v - option.t.signature[i]))) < 0.012)) continue;
    chosen.push(option);
    if (chosen.length === 3) break;
  }
  return chosen.map(x => x.row);
}
