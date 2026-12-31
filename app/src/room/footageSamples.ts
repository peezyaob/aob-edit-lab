import type { SampleFrame } from "./footageAdvisor";
import { paint, type Table } from "./color";
// Device files are never copied into storage here. Keep only the two most recent upload
// references and small decoded samples in memory; replacement upload IDs cannot inherit them.
const locals=new Map<string,(File|undefined)[]>(), cache=new Map<string,Map<number,SampleFrame[]>>();
export function rememberFootage(id:string, files:(File|undefined)[]){
  cache.delete(id);locals.delete(id);locals.set(id,files.slice());
  while(locals.size>2)locals.delete(locals.keys().next().value!);
}
export const localFootage=(id:string)=>locals.get(id);
export const cachedFrames=(id:string,index:number)=>cache.get(id)?.get(index);
function keep(id:string,index:number,data:SampleFrame[]){
  const m=cache.get(id)||new Map<number,SampleFrame[]>();m.set(index,data);cache.delete(id);cache.set(id,m);
  while(cache.size>2)cache.delete(cache.keys().next().value!);
}
const aborted=()=>new Error("Sampling stopped");
export async function readFootage(id:string,index:number,source:File|string,signal:AbortSignal):Promise<SampleFrame[]> {
  const have=cachedFrames(id,index);if(have)return have;
  if(signal.aborted)throw aborted();
  const owns=typeof source!=="string",url=typeof source==="string"?source:URL.createObjectURL(source);
  const v=document.createElement("video");
  v.muted=true;v.defaultMuted=true;v.playsInline=true;v.preload="metadata";v.crossOrigin="anonymous";
  v.style.cssText="position:fixed;left:-10000px;top:0;width:2px;height:2px;opacity:0;pointer-events:none";
  document.body.append(v);
  let cancel: (()=>void)|undefined;
  const wait=(event:string,action:()=>void,ready:()=>boolean=()=>false):Promise<void>=>new Promise((resolve,reject)=>{
    if(signal.aborted){reject(aborted());return;}
    let time:number;
    const clean=()=>{v.removeEventListener(event,yes);v.removeEventListener("error",no);signal.removeEventListener("abort",stop);window.clearTimeout(time);cancel=undefined;};
    const yes=()=>{clean();resolve();};const no=()=>{clean();reject(new Error("Video preview unavailable"));};const stop=()=>{clean();reject(aborted());};
    cancel=stop;v.addEventListener(event,yes,{once:true});v.addEventListener("error",no,{once:true});signal.addEventListener("abort",stop,{once:true});
    time=window.setTimeout(no,typeof source==="string"?20000:12000);
    try{action();if(ready())yes();}catch{no();}
  });
  try{
    await wait("loadedmetadata",()=>{v.src=url;v.load();},()=>v.readyState>=1);
    if(!Number.isFinite(v.duration)||v.duration<=0||!v.videoWidth||!v.videoHeight)throw new Error("No readable video");
    const out:SampleFrame[]=[];
    for(const fraction of [.27,.73]){
      if(signal.aborted)throw aborted();
      const at=Math.max(0,Math.min(v.duration-.035,v.duration*fraction));
      if(Math.abs(v.currentTime-at)>.005)await wait("seeked",()=>{v.currentTime=at;});
      if(v.readyState<2)await wait("loadeddata",()=>{},()=>v.readyState>=2);
      if(v.seeking||signal.aborted)throw aborted();
      const c=document.createElement("canvas"),scale=Math.min(1,144/Math.max(v.videoWidth,v.videoHeight));
      c.width=Math.max(1,Math.round(v.videoWidth*scale));c.height=Math.max(1,Math.round(v.videoHeight*scale));
      const ctx=c.getContext("2d",{willReadFrequently:true});if(!ctx)throw new Error("Canvas unavailable");
      ctx.drawImage(v,0,0,c.width,c.height);
      out.push({index,width:c.width,height:c.height,data:ctx.getImageData(0,0,c.width,c.height).data});
    }
    keep(id,index,out);return out;
  }finally{
    cancel?.();try{v.pause();v.removeAttribute("src");v.load();}catch{/* best-effort decoder cleanup */}v.remove();if(owns)URL.revokeObjectURL(url);
  }
}
export function normalized(frames:SampleFrame[],camera?:Table):SampleFrame[]{
  return frames.map(f=>{const data=new Uint8ClampedArray(f.data);if(camera)paint(data,[camera]);return {...f,data};});
}
