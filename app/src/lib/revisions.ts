// One-tap revisions (batch 3). Each one is a proposal: a new draft plus a list of timestamped
// differences with a reason. Nothing changes until it is accepted, and Undo takes it back.
// Proposals never touch locked clips, never change the words, never call a server or spend credits.
import {
  TB, clipLen, masterOf, offAt, withClips, sec, setCapStyle, motionPreset, validate, newId, type Clip, type EditDoc, type Ticks,
} from "./editModel.ts";

export const REVISIONS = [
  { id: "energy", label: "More energy" },
  { id: "dead", label: "Remove dead space" },
  { id: "hook", label: "Improve hook" },
  { id: "movement", label: "More movement" },
  { id: "captions", label: "Make captions pop" },
  { id: "fewer", label: "Fewer effects" },
  { id: "surprise", label: "Surprise me" },
] as const;
export type RevisionId = typeof REVISIONS[number]["id"];
export type Change = { at: Ticks; text: string };
export type Proposal = { id: RevisionId; label: string; doc: EditDoc; changes: Change[] } | { id: RevisionId; label: string; none: string };

const PEAKS_PER_SEC = 20;
const QUIET = 0.03, MIN_GAP = 0.6, PAD = 0.12;

/** Silent stretches of the render, in source ticks, from the real waveform peaks. */
export function silences(peaks: number[], minGap = MIN_GAP): [Ticks, Ticks][] {
  const out: [Ticks, Ticks][] = [];
  let start = -1;
  for (let i = 0; i <= peaks.length; i++) {
    const quiet = i < peaks.length && peaks[i] < QUIET;
    if (quiet && start < 0) start = i;
    if (!quiet && start >= 0) {
      if ((i - start) / PEAKS_PER_SEC >= minGap) out.push([Math.round(((start / PEAKS_PER_SEC) + PAD) * TB), Math.round(((i / PEAKS_PER_SEC) - PAD) * TB)]);
      start = -1;
    }
  }
  return out;
}

function seqStarts(clips: Clip[]) { let s = 0; return clips.map(c => { const a = s; s += clipLen(c); return a; }); }
const at = (n: Ticks) => `${Math.floor(sec(n) / 60)}:${(sec(n) % 60).toFixed(1).padStart(4, "0")}`;

function cutSilence(d: EditDoc, peaks: number[], onlyEdges: boolean): { clips: Clip[]; changes: Change[] } {
  const gaps = silences(peaks);
  const starts = seqStarts(d.clips);
  const min = Math.round(TB / d.base.fps);
  const clips: Clip[] = [], changes: Change[] = [];
  d.clips.forEach((c, i) => {
    if (c.locked || c.media) { clips.push(c); return; } // the sound wave belongs to the main file
    let pieces: [Ticks, Ticks][] = [[c.in, c.out]];
    for (const [a, b] of gaps) {
      const next: [Ticks, Ticks][] = [];
      for (const [x, y] of pieces) {
        if (b <= x || a >= y) { next.push([x, y]); continue; }
        const edge = a <= x || b >= y;
        if (onlyEdges && !edge) { next.push([x, y]); continue; }
        if (a - x >= min) next.push([x, a]);
        if (y - b >= min) next.push([b, y]);
        changes.push({ at: starts[i] + offAt(c, Math.max(a, c.in)), text: `Cut ${sec(Math.min(b, y) - Math.max(a, x)).toFixed(1)} s of silence` });
      }
      pieces = next;
    }
    if (!pieces.length) { clips.push(c); return; } // never remove a whole clip
    // The clip's own fades stay at its two ends, never at the cuts inside it.
    const { dissolve, ...rest } = c;
    pieces.forEach(([x, y], k) => clips.push({ ...rest, ...(k === 0 && dissolve ? { dissolve } : {}), id: k === 0 ? c.id : newId(), in: x, out: y, into: k === 0 ? c.into : "cut",
      ...(c.fx ? { fx: { ...c.fx, ...(k > 0 ? { fadeIn: 0 } : {}), ...(k < pieces.length - 1 ? { fadeOut: 0 } : {}) } } : {}) }));
  });
  return { clips, changes };
}

export function propose(d: EditDoc, id: RevisionId, peaks: number[] | null): Proposal {
  const label = REVISIONS.find(r => r.id === id)!.label;
  const starts = seqStarts(d.clips);
  const done = (clips: Clip[], changes: Change[], extra?: Partial<EditDoc>): Proposal => {
    if (!changes.length) return { id, label, none: "Nothing to change for this one." };
    const doc = { ...withClips(d, clips), ...extra };
    const errs = validate(doc);
    return errs.length ? { id, label, none: errs[0] } : { id, label, doc, changes };
  };
  const needPeaks = "The sound wave isn't loaded, so silence can't be measured. Try again in a moment.";

  switch (id) {
    case "dead": {
      if (masterOf(d)) return { id, label, none: "This edit runs on a song, so quiet parts are left in to keep it in time." };
      if (!peaks?.length) return { id, label, none: needPeaks };
      const r = cutSilence(d, peaks, false);
      return done(r.clips, r.changes);
    }
    case "hook": {
      if (!d.clips.length) return { id, label, none: "The timeline is empty." };
      const first = d.clips[0];
      if (first.locked) return { id, label, none: "The first clip is locked." };
      const changes: Change[] = [];
      let c = first;
      if (peaks?.length && !c.media && !masterOf(d)) {
        const lead = silences(peaks, 0.3).find(([a, b]) => a <= c.in + TB * 0.2 && b > c.in);
        if (lead && c.out - lead[1] > TB) { changes.push({ at: 0, text: `Start on the first word: cut ${sec(lead[1] - c.in).toFixed(1)} s of quiet` }); c = { ...c, in: lead[1] }; }
      }
      if (!c.fx?.keys?.length) {
        changes.push({ at: 0, text: "Slow push in on the opening clip to pull the eye in" });
        c = { ...c, fx: { ...(c.fx || {}), keys: motionPreset(c, "push"), ease: "ease" } };
      }
      return done([c, ...d.clips.slice(1)], changes);
    }
    case "movement": {
      const changes: Change[] = [];
      let n = 0;
      const clips = d.clips.map((c, i) => {
        if (c.locked || c.fx?.keys?.length) return c;
        const kind = n++ % 2 === 0 ? "push" : "pull";
        changes.push({ at: starts[i], text: kind === "push" ? "Push in" : "Pull out" });
        return { ...c, fx: { ...(c.fx || {}), keys: motionPreset(c, kind), ease: "ease" as const } };
      });
      return done(clips, changes);
    }
    case "energy": {
      const changes: Change[] = [];
      let base = d.clips;
      if (peaks?.length && !masterOf(d)) { const r = cutSilence(d, peaks, true); base = r.clips; changes.push(...r.changes); }
      const st = seqStarts(base);
      let n = 0;
      const clips = base.map((c, i) => {
        if (c.locked || c.fx?.keys?.length || n++ % 2 === 0) return c;
        changes.push({ at: st[i], text: "Punch in 12% for a quick change of framing" });
        return { ...c, fx: { ...(c.fx || {}), keys: [{ t: c.in, s: 1.12, x: 0, y: 0, o: 1 }, { t: c.out, s: 1.12, x: 0, y: 0, o: 1 }] } };
      });
      return done(clips, changes);
    }
    case "captions": {
      if (!d.captions.length) return { id, label, none: "This version has no caption timings to style." };
      const r = setCapStyle(d, { size: 1.25, bg: true, emphasis: "#C9AA62", lines: 2 });
      if ("error" in r) return { id, label, none: r.error };
      return { id, label, doc: r.doc, changes: [{ at: 0, text: "Captions 25% larger on a dark box, two lines, gold emphasis. The words stay exactly as typed." }] };
    }
    case "fewer": {
      const changes: Change[] = [];
      const clips = d.clips.map((c, i) => {
        // How loud it is and how it sits in the frame are choices, not effects: they stay.
        const { mute, gain, fadeIn, fadeOut, fit, focalX, focalY, ...gone } = c.fx || {}, { fx: _fx, dissolve: _d, ...rest } = c;
        if (c.locked || (!Object.values(gone).some(x => x !== undefined) && !c.dissolve && (!c.into || c.into === "cut"))) return c;
        changes.push({ at: starts[i], text: "Back to the plain picture, hard cut" });
        const fx = Object.fromEntries(Object.entries({ mute, gain, fadeIn, fadeOut, fit, focalX, focalY }).filter(([, x]) => x !== undefined));
        return { ...rest, ...(Object.keys(fx).length ? { fx } : {}), into: "cut" as const };
      });
      return done(clips, changes);
    }
    case "surprise": {
      const pool: RevisionId[] = ["energy", "hook", "movement", "captions", "dead"];
      const start = Math.floor(Math.random() * pool.length);
      for (let k = 0; k < pool.length; k++) {
        const p = propose(d, pool[(start + k) % pool.length], peaks);
        if ("doc" in p) return { ...p, id, label: `${label}: ${p.label}` };
      }
      return { id, label, none: "Nothing to change right now." };
    }
  }
}
