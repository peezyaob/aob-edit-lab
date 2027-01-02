import { looks, limit, customPrompt } from "../../../supabase/functions/_shared/performer.ts";
import "./performer.css";

type Props = { value: string; change: (text: string) => void; reset?: string; disabled?: boolean; by?: string };
const labels = ["Push in", "Pull back", "Track", "Warm rim", "Ruby", "Daylight"];

function append(text: string, name: string) {
  const base = text.trimEnd();
  return base + (!base ? "" : /[.!?]$/.test(base) ? " " : ". ") + name;
}

export function PromptEditor({value, change, reset, disabled, by = "Higgsfield"}: Props) {
  const full = customPrompt(value);
  return <div className="hf">
    <div className="hf-heading"><strong>{by}</strong><span>Original performer</span></div>
    <label className="hf-field">
      <span>Creative direction <small>{value.length} / {limit}</small></span>
      <textarea rows={3} maxLength={limit} disabled={disabled} value={value}
        placeholder="Push in on me as the beat drops. Add a ruby rim light."
        onChange={e => change(e.target.value)} />
    </label>
    {[0,3].map(offset => <div key={offset}>
      <div className="hf-label">{offset ? "Lighting" : "Camera"}</div>
      <div className="hf-grid">{looks.slice(offset,offset+3).map((name,n) => {
        const idx = n + offset;
        const next = append(value,name);
        const active = value.toLowerCase().includes(name.toLowerCase());
        return <button type="button" key={name} aria-label={"Add " + name}
          className={"hf-tile hf-t" + idx + (active ? " hf-used" : "")}
          disabled={disabled || active || next.length > limit} onClick={() => change(next)}>
          {offset ? <span className="hf-light" aria-hidden="true" /> :
            <svg viewBox="0 0 76 34" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
              <path opacity=".55" d="M15 11V5H23M53 5H61V11M61 23V29H53M23 29H15V23"/>
              <path d={idx===0 ? "M23 11l8 6-8 6m30-12-8 6 8 6" : idx===1 ? "M32 11l-8 6 8 6m12-12 8 6-8 6" : "M25 17h25m-6-6 6 6-6 6"}/>
            </svg>}
          {labels[idx]}
        </button>;
      })}</div>
    </div>)}
    {value && !full && <span role="alert">Enter 3–600 characters.</span>}
    <div className="hf-foot">
      <button type="button" disabled={disabled || value === (reset || "")} onClick={() => change(reset || "")}>{reset ? "Reset" : "Clear"}</button>
      {full && <details><summary>Full prompt</summary><p>{full}</p></details>}
    </div>
  </div>;
}
