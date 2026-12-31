import { useState } from "react";
import { clipSources, SOURCE_PROFILES, type SourceProfile } from "../../../supabase/functions/_shared/clipProfiles";
import type { Clips } from "./modes";
import { rework, type Post } from "./posts";
import type { Lab } from "./Room";
import { costOf } from "./clips";

const LABEL: Record<SourceProfile, string> = { auto: "Auto detect", dlogm: "DJI D-Log M", rec709: "Normal / Rec.709", hlg: "HDR (HLG)", pq: "HDR (PQ)" };
export function ClipProfiles({ lab, post, clips, disabled, onSaving, reCut }: { lab: Lab; post: Post; clips: Clips; disabled?: boolean; onSaving?: (s: boolean) => void; reCut?: () => void }) {
  const [saving, setSaving] = useState(false), [error, setError] = useState("");
  const sources = clipSources(clips.n, clips.sources), manual = sources.filter(s => s.profile !== "auto").length, bypass = sources.filter(s => s.balance === false).length;
  async function set(change: { profile?: SourceProfile; balance?: boolean }, index?: number) {
    if (disabled || saving) return;
    setSaving(true); onSaving?.(true); setError("");
    try {
      const ok = await lab.change(post.id, now => {
        if (now.mode !== "cinematic") throw new Error("This video changed. Open it again.");
        return rework(now, w => {
          if (!w.clips || w.clips.id !== clips.id || w.clips.n !== clips.n) throw new Error("The clips changed. Open this step again.");
          const fresh = clipSources(w.clips.n, w.clips.sources);
          return { clips: { ...w.clips, sources: fresh.map((s, i) => index === undefined || i === index ? { ...s, ...change } : s) } };
        });
      });
      if (!ok) setError("Color settings weren't saved. Try again.");
    } catch { setError("Color settings weren't saved. Try again."); }
    finally { setSaving(false); onSaving?.(false); }
  }
  return <details className="r-clip-profiles" open={manual > 0 || bypass > 0 || undefined}>
    <summary>Clip color &amp; balance <small>{manual ? `${manual} manual · ` : ""}{bypass ? `${bypass} balance off` : "Auto balance"}</small></summary>
    <p>Auto checks HDR and camera metadata during rendering. Flat, untagged footage is not proof of D-Log M. If you know how you filmed, choose it here.</p>
    <div className="r-row profile-bulk"><button className="line-btn" disabled={disabled || saving} onClick={() => void set({profile:"dlogm"})}>All D-Log M</button><button className="line-btn" disabled={disabled || saving} onClick={() => void set({profile:"rec709"})}>All normal</button><button className="line-btn" disabled={disabled || saving} onClick={() => void set({profile:"auto"})}>Reset to auto</button></div>
    <p>Auto balance gently corrects exposure and white balance on suitable shots before your creative look. Different lighting can stay different.</p>
    <div className="r-row profile-bulk"><button className="line-btn" disabled={disabled || saving} onClick={() => void set({balance:true})}>Balance all</button><button className="line-btn" disabled={disabled || saving} onClick={() => void set({balance:false})}>Keep all original balance</button></div>
    <div className="profile-list">{sources.map((s, i) => <div className="profile-shot" key={i}><label><span><b>Clip {i + 1}</b>{s.name ? <small>{s.name}</small> : null}</span><select aria-label={`Clip ${i + 1} color profile`} value={s.profile} disabled={disabled || saving} onChange={e => void set({profile:e.target.value as SourceProfile}, i)}>{SOURCE_PROFILES.map(p => <option key={p} value={p}>{LABEL[p]}</option>)}</select></label><label className="profile-balance"><input type="checkbox" checked={s.balance !== false} disabled={disabled || saving} aria-label={`Clip ${i + 1} auto balance`} onChange={e => void set({balance:e.target.checked}, i)} /> Auto balance</label></div>)}</div>
    <small>Changes apply to future cuts only. Your original footage is unchanged. Already graded B-roll: choose Normal / Rec.709 and turn off auto balance. Log-specific combined looks keep their own balance.</small>
    {reCut ? <div className="pay"><button className="line-btn" disabled={disabled || saving} onClick={reCut}>Re-cut with these settings</button><small className="cost">{costOf(1)} for this cut. Starts a new render.</small></div> : null}{saving ? <p role="status">Saving color settings…</p> : null}{error ? <p role="alert">{error}</p> : null}
  </details>;
}
