import { ticks, clipLen, offAt, type Clip } from "./editModel.ts";
import { timeline, type Timed } from "./recipeView.ts";

export type Mark = { at: number; title: string; reason: string; lane: "Motion" | "FX" | "Captions" };

// Director times refer to the base render. The local draft can split or reorder it.
export function directorMarks(clips: Clip[], edits?: Timed[], animations?: Timed[]): Mark[] {
  const source: Mark[] = [];
  function collect(items: Timed[], lane: Mark["lane"]) {
    for (const item of items) {
      if (!item || !Number.isFinite(item.at) || Number(item.at) < 0) continue;
      const label = timeline([item], [])[0];
      if (label) source.push({ at: ticks(Number(item.at)), title: label.what, reason: label.why, lane });
    }
  }
  collect(edits || [], "Motion");
  collect(animations || [], "FX");
  source.sort((a,b) => a.at - b.at);
  const out: Mark[] = [];
  let cursor = 0;
  for (const clip of clips) {
    if (!clip.media) for (const mark of source) {
      if (mark.at >= clip.out) break;
      if (mark.at >= clip.in) out.push({ ...mark, at: cursor + offAt(clip, mark.at) });
    }
    cursor += clipLen(clip);
  }
  return out;
}
