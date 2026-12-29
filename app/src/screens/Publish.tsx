import { SaveVideo } from "./SaveVideo";
import { Icon } from "./icons";
import { useEffect, useRef, useState } from "react";
import { loadBrands } from "../lib/brandStore";
import type { Brand } from "../lib/brands";
import { DESTS, fileChecks, fullCaption, readiness, tagList, textChecks, type Check, type Dest, type PostDraft } from "../lib/qc";

// Batch 5: publishing PREPARATION only. Drafts stay on this device, one per video + render + destination.
// Nothing here posts, schedules, approves or changes posting flags; the planned time is local notes.
// "Posted" shows only when the Lab's own record (stage "posted") says so.

type Props = {
  videoId: string; title: string; versionName: string; renderId: string; url: string;
  posted: boolean; suggestedCaption?: string; /** Approved in the Post kit. It wins over a version's own caption. */ approved?: { caption: string; tags: string }; cues: { start: number; end: number; text: string }[];
  /** Set when this is a client's commercial. */
  client?: { id: string; name: string };
  /** A new link to this version, for saving it. */
  fresh?: () => Promise<string>;
  onBack: () => void;
};
const key = (p: Props, d: Dest) => `studio.pub.v1.${p.videoId}.${p.renderId}.${d}`;
const tz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "local"; } catch { return "local"; } };
const blank = (p: Props): PostDraft => ({ renderId: p.renderId, title: p.title, caption: p.approved?.caption || p.suggestedCaption || "", cta: "", hashtags: p.approved?.tags || "",
  alt: "", firstComment: "", coverAt: 0, when: "", tz: tz() });
function load(p: Props, d: Dest): PostDraft {
  try { const raw = localStorage.getItem(key(p, d)); if (raw) { const x = JSON.parse(raw); if (x && x.renderId === p.renderId) {
      const d = { ...blank(p), ...x } as PostDraft; // a draft opened before there was a caption still gets the one written since
      return !d.caption.trim() && !d.hashtags.trim() ? { ...d, caption: p.approved?.caption || p.suggestedCaption || "", hashtags: p.approved?.tags || "" } : d;
    } } } catch { /* ignore */ }
  return blank(p);
}
const srtTime = (s: number) => { const ms = Math.round(s * 1000); const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; };
function save(name: string, text: string, type: string) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
const ICON: Record<Check["status"], string> = { pass: "✓", warn: "!", fail: "✕", unchecked: "?" };

export function Publish(p: Props) {
  const [dest, setDest] = useState<Dest>("instagram");
  const [d, setD] = useState<PostDraft>(() => load(p, "instagram"));
  const [checks, setChecks] = useState<{ renderId: string; dest: Dest; list: Check[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [say, setSay] = useState("");
  const [storeErr, setStoreErr] = useState("");
  // The preview and the examples follow the client. Until that brand is read, only its name shows.
  const [brand, setBrand] = useState<Brand | null>(null), cid = p.client?.id;
  useEffect(() => { let live = true; setBrand(null); if (cid) loadBrands().then(l => { if (live) setBrand(l.find(b => b.id === cid) || null); }, () => {}); return () => { live = false; }; }, [cid]);
  const player = useRef<HTMLVideoElement>(null), capBox = useRef<HTMLTextAreaElement>(null);
  const stop = useRef({ stop: false });
  useEffect(() => () => { stop.current.stop = true; }, []);
  useEffect(() => { setD(load(p, dest)); setChecks(null); }, [dest, p.renderId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    try { localStorage.setItem(key(p, dest), JSON.stringify(d)); setStoreErr(""); }
    catch { setStoreErr("This device's storage is full, so the draft isn't being saved. Copy your caption somewhere safe."); }
  }, [d]); // eslint-disable-line react-hooks/exhaustive-deps

  const rules = DESTS.find(x => x.id === dest)!;
  const set = (patch: Partial<PostDraft>) => setD(x => ({ ...x, ...patch }));
  const stale = !!checks && (checks.renderId !== p.renderId || checks.dest !== dest);
  const list = checks && !stale ? [...textChecks(d, dest), ...checks.list] : null;
  const state = readiness(list, p.posted, stale);
  const cap = fullCaption(d);

  async function run() {
    if (busy) return; // double taps run it once
    setBusy(true); setSay("Checking the finished file…");
    try { setChecks({ renderId: p.renderId, dest, list: await fileChecks(p.url, dest, p.cues.map(c => c.text), stop.current) }); setSay(""); }
    catch { setSay("The check didn't finish. Try again."); }
    setBusy(false);
  }
  async function copy() {
    try { await navigator.clipboard.writeText(cap); setSay("Caption copied."); }
    catch { capBox.current?.focus(); capBox.current?.select(); setSay("Copy is blocked here. The caption is selected: press and hold it, then Copy."); }
  }
  function brief() {
    const rows: [string, string][] = [["Project", p.title], ["Version", p.versionName], ["Destination", rules.label], ["Status", state],
      ["Title", d.title], ["Caption", cap], ["First comment", d.firstComment], ["Alt text", d.alt],
      ["Cover frame", d.coverAt ? d.coverAt.toFixed(1) + " s" : "first frame"], ["Planned time (not scheduled)", d.when ? `${d.when.replace("T", " ")} ${d.tz}` : ""],
      ["Checks", (list || []).map(c => `${ICON[c.status]} ${c.label}: ${c.detail}`).join("\n")]];
    save(`${p.title.replace(/[^\w]+/g, "-").toLowerCase() || "post"}-${dest}-brief.txt`, rows.filter(r => r[1]).map(r => `${r[0]}\n${r[1]}`).join("\n\n") + "\n", "text/plain;charset=utf-8");
  }
  function seek(t?: number) { if (t === undefined || !player.current) return; player.current.currentTime = t; player.current.scrollIntoView({ block: "center" }); }

  return <section className="publish">
    <button className="link back" onClick={p.onBack}><Icon n="left" size={20} />Back to the versions</button>
    <h2>Prepare to post</h2>
    <p className="meta">{p.versionName} · Nothing here posts or schedules.</p>
    <div className="seg" role="radiogroup" aria-label="Where it goes">
      {DESTS.map(x => <button key={x.id} role="radio" aria-checked={dest === x.id} className={dest === x.id ? "on" : ""} onClick={() => setDest(x.id)}>{x.label}</button>)}
    </div>
    <p className={"state-line " + state.replace(/\s/g, "-").toLowerCase()} role="status"><b>{state}</b>
      {state === "Draft" ? (stale ? " · run the checks again for this version." : " · run the checks next.")
        : state === "Needs fixes" ? " · fix the items marked ✕." : state === "Ready for review" ? " · you post it yourself." : ""}</p>
    {storeErr ? <p className="warn" role="alert">{storeErr}</p> : null}

    <div className="phone-preview" aria-label={`${rules.label} preview`}>
      <video ref={player} src={p.url} controls playsInline preload="metadata" onError={() => setSay("This version's file couldn't be played here.")} />
      <div className="pp-cap"><b>{!p.client ? "AOB Capital Group" : brand?.handle.trim().replace(/^@/, "") || brand?.name || p.client.name || "The client"}</b> {cap.length > 125 ? cap.slice(0, 125) + "… more" : cap || <span className="meta">Your caption shows here</span>}</div>
    </div>
    <button className="btn ghost wide" onClick={() => { if (player.current) set({ coverAt: +player.current.currentTime.toFixed(2) }); }}>
      Use this frame as the cover {d.coverAt ? `(now ${d.coverAt.toFixed(1)} s)` : ""}</button>

    <div className="stack">
      {dest === "youtube" ? <label>Title<input value={d.title} maxLength={140} onChange={e => set({ title: e.target.value })} /></label> : null}
      <label>Caption<textarea ref={capBox} value={d.caption} rows={5} onChange={e => set({ caption: e.target.value })} /></label>
      {p.approved && (d.caption.trim() !== p.approved.caption || d.hashtags.trim() !== p.approved.tags) ? <button className="btn ghost wide" onClick={() => set({ caption: p.approved!.caption, hashtags: p.approved!.tags })}>Use the caption you approved</button> : null}
      <label>Call to action<input value={d.cta} placeholder={!p.client ? "Comment CREDIT and I'll send the guide" : brand?.cta.trim() || "What people should do next"} onChange={e => set({ cta: e.target.value })} /></label>
      <label>Hashtags<input value={d.hashtags} placeholder={p.client ? "Tags that fit this client" : "#creditrepair #businesscredit"} onChange={e => set({ hashtags: e.target.value })} />
        <span className="meta">{tagList(d.hashtags).length} of {rules.tags}</span></label>
      <label>Alt text<input value={d.alt} placeholder={p.client ? "What happens in the video, in one line" : "Peezy explains how to dispute a late payment"} onChange={e => set({ alt: e.target.value })} /></label>
      <label>First comment (optional)<input value={d.firstComment} onChange={e => set({ firstComment: e.target.value })} /></label>
      <label>Planned time (a note, not scheduled)<input type="datetime-local" value={d.when} onChange={e => set({ when: e.target.value })} />
        <span className="meta">{d.tz}</span></label>
      <p className="meta">{cap.length} of {rules.caption} characters, with the call to action and hashtags</p>
    </div>

    <button className="btn primary wide" disabled={busy} onClick={() => void run()}>{busy ? "Checking…" : list ? "Check again" : "Run the checks"}</button>
    {list ? <ul className="checks">{list.map(c => <li key={c.id} className={c.status}>
      <span className="ic" aria-label={c.status}>{ICON[c.status]}</span>
      <span><b>{c.label}</b> {c.detail}{c.fix ? <span className="meta"> {c.fix}</span> : null}
        {c.at !== undefined ? <button className="link" onClick={() => seek(c.at)}> Go to {c.at.toFixed(1)} s</button> : null}</span>
    </li>)}</ul> : null}

    <div className="ed-tools two">
      <button className="btn ghost" onClick={() => void copy()} disabled={!cap}>Copy caption</button>
      <SaveVideo className="btn ghost" url={p.url} title={p.title} version={p.versionName} label="Save the video" fresh={p.fresh} />
      <button className="btn ghost" disabled={!p.cues.length} onClick={() => save(`${dest}-captions.srt`,
        p.cues.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`).join("\n"), "text/plain")}>Export captions</button>
      <button className="btn ghost" onClick={brief}>Download brief</button>
    </div>
    {say ? <p className="say" role="status">{say}</p> : null}
  </section>;
}
