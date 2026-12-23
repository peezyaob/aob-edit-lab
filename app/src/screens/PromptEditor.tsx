import { looks, limit, customPrompt } from "../../../supabase/functions/_shared/performer.ts";

type Props = { value: string; change: (text: string) => void; reset?: string; disabled?: boolean };
export function PromptEditor({ value, change, reset, disabled }: Props) {
  const full = customPrompt(value);
  return <div className="stack">
    <label>Higgsfield prompt
      <textarea rows={4} maxLength={limit} disabled={disabled} value={value}
        style={{width:"100%",fontSize:16,resize:"vertical"}}
        placeholder="Slow push-in on me as the beat drops. Add a ruby rim light."
        onChange={e => change(e.target.value)} />
    </label>
    <span className="meta">{value.length}/{limit} · Original performer rules stay attached.</span>
    <div className="chips">
      <select aria-label="Insert a camera or lighting preset" value="" disabled={disabled}
        onChange={e => change([value.trim(), e.target.value].filter(Boolean).join(". "))}>
        <option value="" disabled>Add a preset</option>
        {looks.map(name => <option key={name} disabled={value.trim().length + name.length + (value.trim() ? 2 : 0) > limit}>{name}</option>)}
      </select>
      {reset && <button type="button" className="chip" disabled={disabled || value === reset} onClick={() => change(reset)}>Reset</button>}
    </div>
    {full ? <details><summary>Preview full prompt</summary>
      <p className="meta" style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{full}</p></details>
      : value && <span role="alert">Enter 3–600 characters of creative direction.</span>}
  </div>;
}
