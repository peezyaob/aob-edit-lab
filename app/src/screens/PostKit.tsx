import { useEffect, useRef, useState, type ClipboardEvent } from "react";
import { loadBrands } from "../lib/brandStore";
import type { Brand } from "../lib/brands";
import { loadVideos, saveVideo, type Video } from "../lib/labDocs";
import { loadCollection, loadDoc, type Doc } from "../lib/studioDocs";
import { keepWords, keptWords } from "../lib/words";
import { tagList } from "../lib/qc";
import { clientOfVideo, HOOK_MAX, keywordList, kitChanged, kitOf, kitVideos, mergeKit, packWords, pasteHooks, PROMPTS, readsAsPromise, rebase, scheduledSoon, unpackWords, wordsOf, type Maker, type Words } from "../lib/postKit.ts";
import { statusOf } from "./Projects";
import { CopyPrompt } from "./CopyPrompt";
import "./library.css";
import "./postKit.css";

// Projects, Post kit: three trial hooks and one caption for each video, and prompts to copy into Claude.
// Writes only the optional field `postKit` on that video, on a tap, and keeps the card's date. It never posts, schedules or calls AI.
type Data = { videos: Video[]; scripts: Doc[]; brands: Brand[] | null; voice: Record<string, unknown> | null; keywords: Record<string, unknown> | null; goal: Record<string, unknown> | null; cal: Record<string, unknown> | null; missed: boolean };

export function PostKit() {
  const [d, setD] = useState<Data | null>(null), [bad, setBad] = useState(false), [tries, setTries] = useState(0), [id, setId] = useState("");
  useEffect(() => {
    let live = true, missed = false; setBad(false);
    const soft = <T,>(x: Promise<T>) => x.catch(() => { missed = true; return null; });
    Promise.all([loadVideos(), soft(loadCollection("scripts")), soft(loadBrands()), soft(loadDoc("profile", "voice")), soft(loadDoc("profile", "keywords")), soft(loadDoc("profile", "goal")), soft(loadDoc("calendar", "current"))])
      .then(([videos, scripts, brands, voice, keywords, goal, cal]) => { if (live) setD({ videos, scripts: scripts || [], brands, voice, keywords, goal, cal, missed }); }, () => { if (live) setBad(true); });
    return () => { live = false; };
  }, [tries]);
  if (bad) return <section className="lib kit"><h2 className="sr-only">Post kit</h2><p className="warn" role="alert">Your videos didn't load. Check your connection.</p><button className="btn ghost" onClick={() => setTries(n => n + 1)}>Try again</button></section>;
  if (!d) return <section className="lib kit"><h2 className="sr-only">Post kit</h2><p className="meta" role="status">Loading…</p></section>;
  const list = kitVideos(d.videos), video = list.find(v => v.id === id) || list[0], aob = d.brands?.find(b => b.id === "aob") || null;
  const me: Maker = { brand: aob, client: null, voice: d.voice, keywords: d.keywords }, client = video ? clientOfVideo(video) : null;
  const maker: Maker = client ? { brand: d.brands?.find(b => b.id === client.id) || null, client, voice: null, keywords: null } : me;
  const goal = Number(d.goal?.postsPerWeek) || 0, soon = scheduledSoon(d.cal), ready = list.filter(v => v.pickedVariant && v.stage !== "posted").map(v => v.title || "Untitled video");
  return <section className="lib kit"><h2 className="sr-only">Post kit</h2>
    <p>Three trial hooks and a caption for each video. Nothing here posts or schedules.</p>
    {d.missed ? <p className="warn" role="alert">Some of your details didn't load, so the prompts may leave them out. <button className="link" onClick={() => setTries(n => n + 1)}>Try again</button></p> : null}
    {video ? <><label>Video<select aria-label="Video" value={video.id} onChange={e => setId(e.target.value)}>{list.map(v => <option key={v.id} value={v.id}>{v.title || "Untitled video"} ({statusOf(v).label})</option>)}</select></label>
      <Kit key={video.id} video={video} script={d.scripts.find(x => x.id === String((video as { scriptId?: unknown }).scriptId || "")) || null} maker={maker} onSaved={v => setD(x => x && { ...x, videos: x.videos.map(y => y.id === v.id ? v : y) })} /></>
      : <p className="empty">No videos yet. Add one and its hooks and caption go here.</p>}
    <div className="box-s"><h3>This week</h3>
      <p>{!d.cal ? "The calendar has no schedule yet." : goal ? `${soon.length} of ${goal} posts scheduled for the next 7 days.` : `${soon.length} ${soon.length === 1 ? "post" : "posts"} scheduled for the next 7 days. Set posts a week in your goal on Home.`}</p>
      <CopyPrompt label="Copy a prompt: plan my posting week" text={() => PROMPTS.week(me, goal, ready, soon.map(x => `${String(x.title || "Post")}, ${new Date(String(x.at)).toLocaleString("en-US", { timeZone: "America/Los_Angeles", weekday: "short", hour: "numeric", minute: "2-digit" })}`))} /></div>
    <div className="box-s"><h3>New scripts</h3><p className="meta">Paste the prompt into Claude. Save the ones you like in Scripts.</p>
      <CopyPrompt label="Copy a prompt: 5 scripts in my voice" text={() => PROMPTS.scripts(me, d.scripts.filter(x => x.status === "new").map(x => String(x.title || "")).filter(Boolean))} /></div>
  </section>;
}

function Kit({ video, script, maker, onSaved }: { video: Video; script: Doc | null; maker: Maker; onSaved: (v: Video) => void }) {
  const key = "kit." + video.id, was = useRef(wordsOf(video)), [w, setW] = useState<Words>(() => unpackWords(keptWords(key), was.current)), now = useRef(w), [busy, setBusy] = useState(false), [say, setSay] = useState<{ text: string; bad?: boolean } | null>(null);
  const dirty = kitChanged(was.current, w), approved = !dirty && !!kitOf(video).approvedAt, tags = tagList(w.tags), keys = keywordList(w.keywords);
  const show = (n: Words) => { now.current = n; setW(n); keepWords(key, packWords(was.current, n)); };
  const put = (p: Partial<Words>) => { show({ ...now.current, ...p }); setSay(null); };
  const hook = (i: number, t: string) => put({ hooks: now.current.hooks.map((h, k) => k === i ? t : h) });
  function paste(e: ClipboardEvent, i: number) { const next = pasteHooks(now.current.hooks, i, e.clipboardData.getData("text")); if (next) { e.preventDefault(); put({ hooks: next }); } }
  async function save(approve = false) {
    if (busy) return; setBusy(true); setSay(null); const sent = now.current, base = was.current;
    try {
      // Keeps the card's date: writing a caption doesn't mean the edit moved.
      const v = await saveVideo(video.id, fresh => ({ postKit: mergeKit(fresh, base, sent, new Date().toISOString(), approve) }), true);
      was.current = wordsOf(v); show(rebase(was.current, sent, now.current)); // words typed while it saved stay
      onSaved(v); setSay({ text: approve ? "Caption approved. Prepare to post can use it now." : "Saved on this video." });
    } catch (e) {
      const newer = (e as Error)?.message === "changed" ? await loadDoc("videos", video.id).catch(() => null) : null;
      if (newer) { const typed = now.current; was.current = wordsOf(newer); show(rebase(was.current, base, typed)); onSaved({ ...newer, id: video.id } as Video); }
      setSay({ bad: true, text: newer ? "This caption was changed on another screen. Here is the newest one. Read it, then approve." : "That did not save. Your words are kept on this device. Try again." });
    }
    setBusy(false);
  }
  const full = [w.caption.trim(), tags.join(" ")].filter(Boolean).join("\n\n"), hooks = w.hooks.map(h => h.trim()).filter(Boolean), risky = readsAsPromise(w.caption), kit = { ...video, postKit: w };
  return <>
    <div className="box-s"><h3>Trial hooks</h3>
      <p className="meta">Same video, different words on screen. The views tell you which hook wins.</p>
      {w.hooks.map((h, i) => <label key={i}>Hook {i + 1}<input value={h} maxLength={HOOK_MAX} onPaste={e => paste(e, i)} onChange={e => hook(i, e.target.value)} />
        {readsAsPromise(h) ? <span className="warn">This can read as a promise. Check the wording.</span> : null}</label>)}
      <CopyPrompt label="Copy a prompt: 3 trial hooks" text={() => PROMPTS.trials(maker, kit, script)} />
      {hooks.length ? <CopyPrompt label="Copy the hooks" text={() => hooks.join("\n")} /> : null}</div>
    <div className="box-s"><h3>Caption</h3>
      <CopyPrompt label="Copy a prompt: write this caption" text={() => PROMPTS.caption(maker, kit, script)} />
      <label>Who it's for<input value={w.audience} maxLength={200} onChange={e => put({ audience: e.target.value })} /></label>
      <label>Keywords, with commas between them<input value={w.keywords} maxLength={300} onChange={e => put({ keywords: e.target.value })} /></label>
      {keys.length ? <div className="kit-words" aria-hidden="true">{keys.map((k, i) => <span key={i} className="plain-chip">{k}</span>)}</div> : null}
      <label>Caption<textarea aria-label="Caption" rows={7} maxLength={2200} value={w.caption} onChange={e => put({ caption: e.target.value })} /></label>
      {risky ? <p className="warn">Part of this can read as a promise of a result. Check it before you approve.</p> : null}
      <label>Hashtags<input value={w.tags} maxLength={300} onChange={e => put({ tags: e.target.value })} /><span className="meta">{tags.length} {tags.length === 1 ? "hashtag" : "hashtags"}, {full.length} of 2200 characters in all</span></label>
      {full ? <CopyPrompt label="Copy caption" text={() => full} /> : null}
      <div className="kit-acts">{approved ? <span className="pill done">Caption approved</span> : <button className="btn" disabled={busy || !w.caption.trim() || full.length > 2200} onClick={() => void save(true)}>Approve caption</button>}
        <button className="btn ghost" disabled={busy || !dirty} onClick={() => void save()}>{busy ? "Saving…" : "Save hooks and caption"}</button></div>
      <p className="meta">Approving saves it for Prepare to post. It doesn't post.</p>
      <p className={say?.bad ? "warn" : say ? "say" : "sr-only"} role="status">{say?.text || ""}</p></div>
  </>;
}
