import { MAX_SOURCE_CLIPS } from "./clipProfiles.ts";
// Owner authorization and exact upload ID are checked before this helper is called.
// Only stored raw paths in the video's own directory may be signed, in original order.
export function gradeSourcePaths(videoId:string,raw:unknown,profiles:unknown,asked:unknown):{index:number;path:string}[]|null {
  if(!Array.isArray(raw)||raw.length<1||raw.length>MAX_SOURCE_CLIPS||!Array.isArray(profiles)||profiles.length!==raw.length||!Array.isArray(asked)||asked.length<1||asked.length>MAX_SOURCE_CLIPS)return null;
  const indices=[...new Set(asked)];
  const out:{index:number;path:string}[]=[];
  for(const i of indices){
    if(typeof i!=="number"||!Number.isInteger(i)||i<0||i>=raw.length||!["rec709","dlogm"].includes(profiles[i]))return null;
    const path=raw[i];
    if(typeof path!=="string"||!path.startsWith(`incoming/${videoId}/`)||path.includes("..")||/(?:^|\/)graded-/.test(path)||path.endsWith("/")||path.includes("\\"))return null;
    out.push({index:i,path});
  }
  return out;
}
