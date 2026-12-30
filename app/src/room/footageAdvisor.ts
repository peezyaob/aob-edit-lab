// Statistics on small, display-referred source samples, not biometric/face detection.
import { sample, SIZE, type Table } from "./color.ts";
export type SampleFrame = { index: number; width: number; height: number; data: Uint8ClampedArray };
export type FootageFit = { penalty: number; unsafe: boolean; clipping: number; warmShift: number; tested: number };
type RGB = [number,number,number];
const y = (p: RGB) => .2126*p[0]+.7152*p[1]+.0722*p[2];
const chroma=(p:RGB)=>Math.max(...p)-Math.min(...p);
const midWarm=(p:RGB)=>p[0]>p[1] && p[1]>p[2] && p[0]-p[2]>.05 && p[0]-p[2]<.55 && y(p)>.12 && y(p)<.88;
const hard=(p:RGB)=>y(p)<.018||y(p)>.982||p.some(v=>v<.008||v>.992);
const hue=(p:RGB)=>Math.atan2(Math.sqrt(3)*(p[1]-p[2]),2*p[0]-p[1]-p[2]);
const avg=(a:number[])=>a.length?a.reduce((s,v)=>s+v,0)/a.length:0;
export const usableFrame=(f:SampleFrame)=>f.width>0&&f.height>0&&f.data.length===f.width*f.height*4&&f.data.length>=16;
/** Score every sampled clip with equal weight. Penalize damage on the worst shot too.
 * Warm midtones are color regions only; no claim that they are human skin. */
export function footageFit(table:Table, frames:SampleFrame[], mono=false, rawFrames?:SampleFrame[]): FootageFit | null {
  if(table.length!==SIZE**3*3 || !frames.length)return null;
  // A combined log look maps RAW pixels directly to display. Compare that result
  // against the official camera-normalized reference, not a second LUT pass.
  if(rawFrames&&(rawFrames.length!==frames.length||rawFrames.some((r,i)=>!usableFrame(r)||r.index!==frames[i].index||r.width!==frames[i].width||r.height!==frames[i].height)))return null;
  const clips=new Map<number,{clip:number;warm:number;cast:number;luma:number}[]>();
  for(const [frameIndex,f] of frames.entries()) {
    const source=rawFrames?.[frameIndex]||f;
    if(!usableFrame(f))continue;
    let count=0, clipped=0,warm=0,warmN=0,cast=0,neutralN=0,luma=0;
    // At most 1024 evenly spaced pixels per frame, bounded on mobile.
    const step=Math.max(1,Math.ceil(f.data.length/4/1024));
    for(let i=0;i<f.data.length;i+=step*4){
      const p=[f.data[i]/255,f.data[i+1]/255,f.data[i+2]/255] as RGB;
      if(y(p)<.025||y(p)>.975)continue; // black bars and existing near-white are not evidence
      const q=sample(table,source.data[i]/255,source.data[i+1]/255,source.data[i+2]/255);
      if(q.some(v=>!Number.isFinite(v)||v<0||v>1))return null;
      count++; if(!hard(p)&&hard(q))clipped++;
      luma+=Math.abs(y(q)-y(p));
      if(!mono&&midWarm(p)){
        const delta=Math.abs(hue(p)-hue(q));
        warm+=Math.min(delta,Math.PI*2-delta)/Math.PI + Math.max(0,chroma(q)-chroma(p)-.16);
        warmN++;
      }
      if(!mono&&chroma(p)<.055&&y(p)>.15&&y(p)<.85){cast+=Math.max(0,chroma(q)-chroma(p));neutralN++;}
    }
    if(count<16)continue;
    const metrics={clip:clipped/count,warm:warmN>=12?warm/warmN:0,cast:neutralN>=12?cast/neutralN:0,luma:luma/count};
    clips.set(f.index,[...(clips.get(f.index)||[]),metrics]);
  }
  if(!clips.size)return null;
  const per=[...clips.values()].map(a=>({clip:avg(a.map(v=>v.clip)),warm:avg(a.map(v=>v.warm)),cast:avg(a.map(v=>v.cast)),luma:avg(a.map(v=>v.luma))}));
  const clipping=Math.max(...per.map(v=>v.clip)),warmShift=Math.max(...per.map(v=>v.warm)),cast=Math.max(...per.map(v=>v.cast));
  const penalty=clipping*7+warmShift*2.4+cast*1.4+avg(per.map(v=>Math.max(0,v.luma-.10)))*2;
  return {penalty,unsafe:clipping>.12||(!mono&&warmShift>.33)||cast>.28,clipping,warmShift,tested:per.length};
}
