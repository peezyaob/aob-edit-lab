// Display-referred 8-bit samples, not a calibrated signal scope. X means image position
// in waveform/parade; vectorscope X/Y are BT.709-derived Cb/Cr around neutral.
export type Scope = "waveform" | "parade" | "vectorscope";
export type Point = { x: number; y: number; channel: number };
export function scopePoints(rgba: Uint8ClampedArray, width: number, height: number, mode: Scope): Point[] {
  if (width < 1 || height < 1 || rgba.length !== width*height*4) return [];
  const points: Point[] = [];
  for (let row=0;row<height;row++) for (let col=0;col<width;col++) {
    const i=(row*width+col)*4, r=rgba[i]/255, g=rgba[i+1]/255, b=rgba[i+2]/255, y=.2126*r+.7152*g+.0722*b;
    const x=col/Math.max(1,width-1);
    if (mode==="waveform") points.push({x,y:1-y,channel:3});
    else if (mode==="parade") [r,g,b].forEach((v,c)=>points.push({x:(c+.02+.96*x)/3,y:1-v,channel:c}));
    else points.push({x:.5+(b-y)/1.8556,y:.5-(r-y)/1.5748,channel:3});
  }
  return points;
}
