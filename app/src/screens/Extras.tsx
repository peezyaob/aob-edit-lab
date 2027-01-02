import { CompareEffect } from "./CompareEffect";
import { SourceCheck } from "./SourceCheck";
import { customPrompt, direction } from "../../../supabase/functions/_shared/performer.ts";
import { useEffect, useRef, useState } from "react";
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

export type Option = { provider: string; model: string; perSec: number; min: number; label: string };
type Quote = { quoteId: string; usd: number; label: string; capUsd: number; spentUsd: number; fitsBudget: boolean };
type FxItem = { start_seconds?: number; id: string; provider: string; model: string; seconds: number; prompt: string; quote_usd: number; status: string; error?: string; url?: string };

export const money = (n: number) => `$${(Number(n) || 0).toFixed(2)}`;
export const about = (o: Option, seconds: number) => Math.max(o.min, o.perSec * seconds);
/** Makes a new shot from words alone. Everything else restyles his own footage, so it always gets the source rules. */
export const fromWords = (o?: Option) => o?.model === "gen4.5";
export const paidPrompt = (o: Option, text: string) => fromWords(o) ? (text.trim().length >= 3 ? text.trim().slice(0, 1000) : "") : customPrompt(text);
const statusWord: Record<string, string> = { confirmed: "Waiting for the worker", running: "Working on it", completed: "Done", failed: "Didn't work" };

/** The tools paid in dollars, this month's use, and what was made for one video. */
export function usePaid(uploadId: string) {
  const [opts, setOpts] = useState<Option[]>([]);
  const [budget, setBudget] = useState<{ cap: number; spent: number } | null>(null);
  const [err, setErr] = useState(""), [n, setN] = useState(0);
  const [items, setItems] = useState<FxItem[]>([]), [listErr, setListErr] = useState(false);
  useEffect(() => {
    let live = true; setErr("");
    director<{ options: Option[]; capUsd: number; spentUsd: number }>({ action: "fx-prices" })
      .then(d => { if (!live) return; if (!Array.isArray(d?.options)) throw new Error("no prices"); setOpts(d.options); setBudget({ cap: d.capUsd, spent: d.spentUsd }); })
      .catch(() => { if (live) setErr("Runway's prices didn't load."); });
    return () => { live = false; };
  }, [n]);
  const wanted = useRef(uploadId); wanted.current = uploadId;
  const refresh = () => { if (uploadId) director<{ items: FxItem[] }>({ action: "fx-list", contentVideoId: uploadId }).then(d => { if (wanted.current === uploadId && Array.isArray(d?.items)) { setItems(d.items); setListErr(false); } }, () => { if (wanted.current === uploadId) setListErr(true); }); };
  useEffect(() => { setItems([]); setListErr(false); refresh(); }, [uploadId]);
  useEffect(() => {
    if (!items.some(i => i.status === "confirmed" || i.status === "running")) return;
    const t = setInterval(refresh, 15000);
    return () => clearInterval(t);
  }, [items]);
  return { opts, budget, err, items, listErr, refresh, reload: () => setN(x => x + 1) };
}

/** Price, then his tap. Give it a `key` made of what was asked, so any change to the words or the seconds drops the old price. */
export function PaidPrice({ uploadId, opt, text, start, secs, busy, setBusy, onStarted }: { uploadId: string; opt: Option; text: string; start: number; secs: number; busy: boolean; setBusy: (b: boolean) => void; onStarted: () => void }) {
  const [quote, setQuote] = useState<Quote | null>(null), [err, setErr] = useState(""), [checked, setChecked] = useState("");
  const prompt = paidPrompt(opt, text), needsReview = opt.provider === "higgsfield" && checked !== quote?.quoteId;
  async function getPrice() {
    if (busy || !prompt || !uploadId) return;
    setBusy(true); setErr("");
    try {
      const price = await director<Quote>({ action: "fx-quote", contentVideoId: uploadId, provider: opt.provider, model: opt.model, seconds: secs, startSeconds: start, prompt });
      if (!price?.quoteId || !Number.isFinite(price.usd) || price.usd < 0 || typeof price.fitsBudget !== "boolean") throw new Error("Price unavailable. Request a new quote.");
      setQuote(price);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  async function confirm() {
    if (!quote?.fitsBudget || busy || needsReview) return;
    setBusy(true); setErr("");
    try { await director({ action: "fx-confirm", quoteId: quote.quoteId, usd: quote.usd }); setQuote(null); onStarted(); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  async function cancel() {
    if (busy) return; setBusy(true);
    if (quote) await director({ action: "fx-cancel", quoteId: quote.quoteId }).catch(() => {});
    setQuote(null); setBusy(false);
  }
  return <div className="extras">
    {!quote ? <button type="button" className="btn" disabled={busy || !prompt || !uploadId} onClick={getPrice}>Get the price (about {money(about(opt, secs))})</button> : <div className="quote">
      {opt.provider === "higgsfield" ? <SourceCheck key={quote.quoteId} start={start} seconds={secs} id={uploadId} checked={!needsReview} confirm={ok => setChecked(ok ? quote.quoteId : "")} /> : null}
      <p><b>{money(quote.usd)}</b> for {secs} seconds starting at {start}s · {opt.label}. {quote.fitsBudget ? "" : "This would go over your monthly budget."}</p>
      <p className="meta">{fromWords(opt) ? "Running sends your words to Runway." : `Running sends your words and a silent clip to ${opt.provider === "higgsfield" ? "Higgsfield. Anyone with its temporary link can watch the clip" : "Runway"}.`}</p>
      <div className="two">
        <button type="button" className="btn" disabled={busy || !quote.fitsBudget || needsReview} onClick={confirm}>Run it for {money(quote.usd)}</button>
        <button type="button" className="btn ghost" disabled={busy} onClick={cancel}>Cancel</button>
      </div>
    </div>}
    {err ? <p className="warn" role="alert">{err}</p> : null}
  </div>;
}

export function PaidList({ uploadId, items }: { uploadId: string; items: FxItem[] }) {
  return <>{items.map(i => <div key={i.id} className="ai-req">
    <b>{(direction(i.prompt) || i.prompt).slice(0, 80)}<span className="ai-pill">{statusWord[i.status] || i.status}</span></b>
    <span className="meta">{[i.provider === "runway" ? "Runway" : "Higgsfield", `${i.seconds} s${typeof i.start_seconds === "number" ? ` from ${i.start_seconds} s` : ""}`, money(Number(i.quote_usd))].join(" · ")}</span>
    {i.url && i.model !== "gen4.5" && typeof i.start_seconds === "number" ? <CompareEffect id={uploadId} start={i.start_seconds} seconds={i.seconds} result={i.url} /> : i.url ? <video src={i.url} controls playsInline preload="metadata" /> : null}
    {i.error ? <p className="meta">{i.error}</p> : null}
  </div>)}</>;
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
      <p className="meta">A timeline with the pauses cut and the hook and zooms marked.</p>
      {!links ? <button className="btn ghost" disabled={busy} onClick={load}>Get Resolve files</button> : (
        <ol className="steps">
          <li><a className="btn ghost" href={links.timelineUrl}>Download timeline</a></li>
          {links.clipUrl ? <li><a className="btn ghost" href={links.clipUrl}>Download your clip</a></li> : null}
          <li className="meta">In Resolve: File, Import, Timeline. When it asks for media, pick the clip you downloaded.</li>
        </ol>
      )}
      {err ? <p className="warn">{err}</p> : null}
    </div>
  );
}
