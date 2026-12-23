import { CompareEffect } from "./CompareEffect";
import { PromptEditor } from "./PromptEditor";
import { SourceCheck } from "./SourceCheck";
import { customPrompt, direction } from "../../../supabase/functions/_shared/performer.ts";
import { useEffect, useState } from "react";
import { sb } from "../lib/supabase";

// Paid effects and DaVinci Resolve (owner, 2026-12-18). Nothing here writes lab_docs:
// both talk to the aob-ai-director Edge Function, which owns the price, the cap and the files.
async function director<T = any>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await sb.functions.invoke("aob-ai-director", { body });
  if (error) {
    let msg = error.message;
    try { msg = (await (error as any).context?.json())?.error || msg; } catch { /* keep message */ }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  return data as T;
}

type Option = { provider: string; model: string; perSec: number; min: number; label: string };
type Quote = { quoteId: string; usd: number; label: string; capUsd: number; spentUsd: number; fitsBudget: boolean };
type FxItem = { start_seconds?: number; id: string; provider: string; model: string; seconds: number; prompt: string; quote_usd: number; status: string; error?: string; url?: string };

const money = (n: number) => `$${(Number(n) || 0).toFixed(2)}`;
const statusWord: Record<string, string> = { confirmed: "Waiting for the worker", running: "Working on it", completed: "Done", failed: "Didn't work" };

export function CinematicEffects({ uploadId }: { uploadId: string }) {
  const [opts, setOpts] = useState<Option[] | null>(null);
  const [budget, setBudget] = useState<{ cap: number; spent: number } | null>(null);
  const [pick, setPick] = useState(0);
  const [prompt, setPrompt] = useState("");
  const [start, setStart] = useState(0);
  const [secs, setSecs] = useState(5);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [items, setItems] = useState<FxItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const refresh = () => director<{ items: FxItem[] }>({ action: "fx-list", contentVideoId: uploadId }).then((d) => { if (Array.isArray(d?.items)) setItems(d.items); }, () => {});
  useEffect(() => {
    director<{ options: Option[]; capUsd: number; spentUsd: number }>({ action: "fx-prices" })
      .then((d) => { if (!Array.isArray(d?.options)) { setErr("Effect prices are unavailable. Reopen this project to retry."); return; } setPick(Math.max(0, d.options.findIndex(o => o.provider === "higgsfield"))); setOpts(d.options); setBudget({ cap: d.capUsd, spent: d.spentUsd }); }, (e) => setErr(String(e.message || e)));
    refresh();
  }, [uploadId]);
  useEffect(() => {
    if (!items.some((i) => i.status === "confirmed" || i.status === "running")) return;
    const t = setInterval(refresh, 15000);
    return () => clearInterval(t);
  }, [items]);

  const opt = opts?.[pick];
  const [checkedQuote, setCheckedQuote] = useState("");
  const needsReview = opt?.provider === "higgsfield" && checkedQuote !== quote?.quoteId;
  const estimate = opt ? Math.max(opt.min, opt.perSec * secs) : 0;

  const looks = [
    ["Night city", "Night skyline with warm gold reflections and a slow camera push."],
    ["Film grain", "Subtle 35mm grain, soft highlights and warm natural skin tones."],
    ["Light trails", "Burgundy and gold light trails behind the subject. Keep the face clear."]
  ];
  async function getPrice() {
    if (!opt) return;
    setBusy(true); setErr(""); setQuote(null);
    try {
      const price = await director<Quote>({ action: "fx-quote", contentVideoId: uploadId, provider: opt.provider, model: opt.model, seconds: secs, startSeconds: start, prompt: opt.provider === "higgsfield" ? customPrompt(prompt) : prompt });
      if (!price?.quoteId || !Number.isFinite(price.usd) || price.usd < 0 || typeof price.fitsBudget !== "boolean")
        throw new Error("Price unavailable. Request a new quote.");
      setQuote(price);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  async function confirm() {
    if (!quote?.fitsBudget || busy || needsReview) return;
    setBusy(true); setErr("");
    try {
      await director({ action: "fx-confirm", quoteId: quote.quoteId, usd: quote.usd });
      setQuote(null); setPrompt(""); refresh();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  async function cancel() {
    if (busy) return;
    setBusy(true);
    if (quote) await director({ action: "fx-cancel", quoteId: quote.quoteId }).catch(() => {});
    setQuote(null); setBusy(false);
  }

  return (
    <div className="card extras">
      <h3>Add a cinematic effect</h3>
      <p className="meta">Paid. You see the price first, and nothing runs until you tap.{budget ? ` This month: ${money(budget.spent)} of ${money(budget.cap)} used.` : ""}</p>
      {opts === null ? <p className="meta">{err || "Loading effects…"}</p> : !opts.length ? <p className="meta">No paid effects are set up yet.</p> : (
        <>
          <fieldset className="effect-inputs" disabled={busy}>
          <label>Effect
            <select value={pick} onChange={(e) => { setPick(Number(e.target.value)); setPrompt(""); setQuote(null); }}>
              {opts.map((o, i) => <option key={o.provider + o.model} value={i}>{o.label}</option>)}
            </select>
          </label>
          {opt?.provider === "higgsfield" ? <PromptEditor value={prompt} change={value => { setPrompt(value); setQuote(null); setCheckedQuote(""); }} /> : <><div className="chips" role="group" aria-label="Add to effect description">
            {looks.map(([label, text]) => <button className="chip" key={label} type="button"
              disabled={prompt.includes(text) || prompt.length + text.length + 1 > 1000}
              onClick={() => { setPrompt([prompt.trim(),text].filter(Boolean).join(" ")); setQuote(null); }}>+ {label}</button>)}
          </div>
          <label>What should it look like?
            <textarea rows={2} value={prompt} maxLength={1000} placeholder="e.g. night city with gold neon behind me" onChange={(e) => { setPrompt(e.target.value); setQuote(null); }} />
          </label></>}
          <div className="two">
            <label>Start at (sec)<input type="number" min={0} step={0.5} value={start} onChange={(e) => { setStart(Math.max(0, Number(e.target.value))); setQuote(null); }} /></label>
            <label>How long (sec)<input type="number" min={1} max={30} value={secs} onChange={(e) => { setSecs(Math.min(30, Math.max(1, Math.round(Number(e.target.value))))); setQuote(null); }} /></label>
          </div>
          </fieldset>
          {!quote ? (
            <button className="btn ghost" disabled={busy || (opt?.provider === "higgsfield" ? !customPrompt(prompt) : prompt.trim().length < 3)} onClick={getPrice}>Get the price (about {money(estimate)})</button>
          ) : (
            <div className="quote">
              {opt?.provider === "higgsfield" && <SourceCheck key={quote.quoteId} start={start} seconds={secs} id={uploadId} checked={!needsReview} confirm={ok => setCheckedQuote(ok ? quote.quoteId : "")} />}
              <p><b>{money(quote.usd)}</b> for {secs} seconds starting at {start}s · {opt?.label}. {quote.fitsBudget ? "" : "This would go over your monthly budget."}</p>
              {opt?.provider === "higgsfield" && <p className="meta">Running sends the prompt and a silent excerpt to Higgsfield via a temporary link. Anyone with the link can view the excerpt. Original audio is added back locally.</p>}
              <div className="two">
                <button className="btn" disabled={busy || !quote.fitsBudget || needsReview} onClick={confirm}>Run it for {money(quote.usd)}</button>
                <button className="btn ghost" disabled={busy} onClick={cancel}>Cancel</button>
              </div>
            </div>
          )}
        </>
      )}
      {err && opts !== null ? <p className="warn">{err}</p> : null}
      {items.length ? (
        <ul className="fxlist">
          {items.map((i) => (
            <li key={i.id}>
              <span className="meta">{direction(i.prompt) || i.prompt} · {money(Number(i.quote_usd))}</span>
              <span className={`tag ${i.status === "completed" ? "ok" : i.status === "failed" ? "warn" : "busy"}`}>{statusWord[i.status] || i.status}</span>
              {i.url && i.provider === "higgsfield" && typeof i.start_seconds === "number" ? <CompareEffect id={uploadId} start={i.start_seconds} seconds={i.seconds} result={i.url} /> : i.url ? <video src={i.url} controls playsInline preload="metadata" /> : null}
              {i.error ? <p className="meta">{i.error}</p> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function OpenInResolve({ uploadId }: { uploadId: string }) {
  const [links, setLinks] = useState<{ timelineUrl: string; clipUrl: string | null } | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function load() {
    setBusy(true); setErr("");
    try { setLinks(await director({ action: "resolve-link", contentVideoId: uploadId })); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <div className="card extras">
      <h3>Finish in DaVinci Resolve</h3>
      <p className="meta">Optional. A timeline with the pauses already cut and markers for the hook and zoom spots.</p>
      {!links ? <button className="btn ghost" disabled={busy} onClick={load}>Get Resolve files</button> : (
        <ol className="steps">
          <li><a className="btn ghost" href={links.timelineUrl}>Download timeline</a></li>
          {links.clipUrl ? <li><a className="btn ghost" href={links.clipUrl}>Download your clip</a></li> : null}
          <li className="meta">In Resolve: File, Import, Timeline, pick the timeline. When it asks for media, point it to the clip you downloaded.</li>
        </ol>
      )}
      {err ? <p className="warn">{err}</p> : null}
    </div>
  );
}
