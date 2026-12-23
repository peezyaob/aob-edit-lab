import { Icon } from "./icons";
import { PromptEditor } from "./PromptEditor";
import { looks, performerPrompt, validPrompt, direction, customPrompt } from "../../../supabase/functions/_shared/performer.ts";
import { lazy, Suspense, useEffect, useRef, useState, type RefObject } from "react";
import {
  CHANGE_TAPS, LIKE_TAPS, chooseCut, loadRenderReview, loadSavedPlan, loadSourceUrl, cardPlan, renderLine, reviseCut, saveVideo, sendFeedback,
  type Assessment, type LivePlan, type RenderRow, type SourceTranscript, type Treatment, type Video,
} from "../lib/labDocs";
import { tool, isReady } from "../lib/registry";
import { statusOf, nextOf } from "./Projects";
import { stageOf } from "../lib/stage";
import { forget } from "../lib/cache";
import { retryDirector } from "../lib/upload";
import { loadVideos } from "../lib/labDocs";
import { clientCard } from "../lib/library";
import { recoverPlan } from "../lib/recover";
import { addDoc, loadDoc } from "../lib/studioDocs";
import { ROLE_LABEL, clipRequest, recipeRows, timeline, clock } from "../lib/recipeView";
import { keepPending, savedPending, type Pending } from "../lib/decisions";
import { keepWords, keptWords } from "../lib/words";
import { DirectorDecisions } from "./DirectorDecisions";
import { CutNotes } from "./CutNotes";
import { ProjectDebrief } from "./ProjectDebrief";
import { TranscriptReview } from "./TranscriptReview";
import { CinematicEffects, OpenInResolve } from "./Extras";
import { Campaign, type DesignAsk } from "./Campaign";
import { Done } from "./Brand";
import { PhaseTrack } from "./PhaseTrack";
import { ProjectPlan, type Planned } from "./ProjectPlan";
import { ReviewTheater } from "./ReviewTheater";
import { addNote, dropNote, finished, uploadLands } from "../lib/project.ts";
import type { EditorStart } from "../lib/editorStart";
import { ProjectClips } from "./ProjectClips";
import { Publish } from "./Publish";
import { VideoSettings } from "./VideoSettings";

function problems(t: Treatment): string[] {
  const out: string[] = [];
  const fx = tool("hookfx", t.hookFx);
  if (t.hookFx && !isReady(fx)) out.push(`Hook effect "${t.fxName || t.hookFx}" won't render`);
  else if (fx?.status === "approximate") out.push(`"${fx.name}" renders as a simpler version`);
  for (const id of t.visuals || []) {
    const v = tool("visual", id);
    if (!isReady(v)) out.push(`Visual "${v?.name || id}" won't render`);
  }
  return out;
}

// The editor is the largest screen, so a project opens without waiting for it.
const Editor = lazy(() => import("./Editor").then(m => ({ default: m.Editor })).catch(() => ({ default: () => <p className="warn" role="alert">The editor didn't load. Check your connection and reload.</p> })));
const SHORT: Record<string, string> = { "Signature Cut": "Signature", "Alternative Cut": "Alternative", "Experimental Cut": "Experimental" };
const busy = (r?: RenderRow) => !!r && (r.status === "queued" || r.status === "rendering");

type OnScript = (id: string, filmed: boolean) => void;
export function Project({ video, onBack, onScript, onUpload, onHealth, onDesign, onCarousel, words, campaign }: { video: Video; campaign?: boolean; words?: string; onBack: () => void; onScript?: OnScript; onUpload?: (to: Video) => void; onHealth?: () => void; onDesign?: (ask: DesignAsk, now: Video) => void; onCarousel?: (id: string) => void }) {
  return <ProjectDetail key={video.id + "/" + (video.upload?.id || "")} video={video} onBack={onBack} onScript={onScript} onUpload={onUpload} onHealth={onHealth} onDesign={onDesign} onCarousel={onCarousel} words={words} campaign={campaign} />;
}

function ProjectDetail({ video: initial, onBack, onScript, onUpload, onHealth, onDesign, onCarousel, words = "", campaign: onCampaign }: { video: Video; campaign?: boolean; words?: string; onBack: () => void; onScript?: OnScript; onUpload?: (to: Video) => void; onHealth?: () => void; onDesign?: (ask: DesignAsk, now: Video) => void; onCarousel?: (id: string) => void }) {
  const [video, setVideo] = useState(initial);
  const plan = video.directorPlan;
  // The card keeps the first plan; the server's copy has the second look and every change since. Show that one when it's here.
  const [live, setLive] = useState<LivePlan | null>(null);
  const versions = (plan?.versions || []).map((v, i) => live?.versions[i] ? { captionCues: v.captionCues, ...live.versions[i].version } : v);
  const uploadId = video.upload?.id;
  const [chosen, setChosen] = useState<number>(Number.isInteger(plan?.recommended) ? Number(plan?.recommended) : 0);
  const [picked, setPicked] = useState(!!plan?.chosenAt), pickedHere = useRef(false);
  const [tab, setTab] = useState(chosen);
  const [renders, setRenders] = useState<RenderRow[] | null>(null);
  // Every check of the renders signs a new link. The first one is kept while it works: swapping it rebuilt the player every
  // 15 seconds while another version was rendering. Reload, and the review's own reload, let it go.
  const links = useRef(new Map<string, string>());
  const steady = (list: RenderRow[]) => list.map(x => {
    if (x.status !== "completed" || !x.output_url) return x;
    const k = x.id + "|" + ((x as { completed_at?: string }).completed_at || ""), url = links.current.get(k) || x.output_url;
    links.current.set(k, url); return { ...x, output_url: url };
  });
  const [pending, setPending] = useState<Record<number, Pending>>(() => savedPending(uploadId));
  useEffect(() => { if (uploadId) keepPending(uploadId, pending); }, [uploadId, pending]);
  const [duration, setDuration] = useState(0);
  const [transcript, setTranscript] = useState<SourceTranscript>();
  const [assessment, setAssessment] = useState<Assessment>();
  const [rErr, setRErr] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [asks, setAsks] = useState<string[]>(() => savedAsk(uploadId, tab).asks);
  const [note, setNote] = useState(() => { const was = savedAsk(uploadId, tab).note; return (words && was && !was.includes(words) ? was + "\n" + words : words || was).slice(0, 600); }); // words typed in the Lab search arrive here; sending them is still the button below
  const [working, setWorking] = useState("");
  const [say, setSay] = useState(""), [good, setGood] = useState(""), was = useRef<RenderRow[]>([]); // good: the message that is good news
  const [liked, setLiked] = useState<Record<string, boolean>>({});
  const player = useRef<HTMLVideoElement>(null);
  const [editing, setEditing] = useState<"" | "timeline" | "post" | "campaign">(onCampaign ? "campaign" : ""), [cut, setCut] = useState<{ start: EditorStart; from: "" | "campaign" }>({ start: {}, from: "" });
  const [gone, setGone] = useState("");

  // The AI Director may have finished after the phone lost the answer: pick that plan up first.
  useEffect(() => {
    let current = true;
    recoverPlan(initial).then(v => { if (v && current) setVideo(v); }, () => undefined);
    return () => { current = false; };
  }, [initial]);

  useEffect(() => {
    let current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (!uploadId || !plan) { setRenders([]); return; }
    const id = uploadId;
    let asked: string | null = null;
    async function load() {
      try {
        const review = await loadRenderReview(id);
        if (!current) return;
        if (review.live) setLive(review.live);
        else {
          // Asked again whenever a render moves on: the first one re-times the plan to the real words.
          const at = review.renders.map(x => x.status).join();
          if (asked !== at) { asked = at; loadSavedPlan(id).then(x => { if (current) setLive(x || cardPlan(plan!, false)); }, () => { if (current) { asked = null; setLive(x => x || cardPlan(plan!, true)); } }); }
        }
        const next = review.renders.filter(x => x.status === "completed" && was.current.some(o => o.id === x.id && busy(o))); was.current = review.renders;
        if (next.length) { const m = `${next.map(x => x.version_name || `Version ${x.version_index + 1}`).join(" and ")} finished rendering.`; setSay(m); setGood(m); }
        setRenders(steady(review.renders)); setAssessment(review.assessment); setTranscript(review.transcript); setRErr("");
        if (review.renders.some(busy)) timer = setTimeout(load, 15000);
      } catch (e) { if (current) { setRErr(e instanceof Error ? e.message : "Could not check the renders."); setLive(x => x || cardPlan(plan!, true)); } }
    }
    void load();
    return () => { current = false; clearTimeout(timer); };
  }, [uploadId, plan, refresh]);

  // The pick is kept with the plan on the server, not on the card, so it is asked for once each time the project opens.
  const open = useRef(""); open.current = working || asks.length || note ? "busy" : String(tab);
  useEffect(() => {
    if (!uploadId || !plan || picked) return; let live = true; const first = String(tab);
    loadSavedPlan(uploadId).then(x => { if (!live || pickedHere.current || x?.pick === undefined || !versions[x.pick]) return; setChosen(x.pick); setPicked(true); if (open.current === first) selectTab(x.pick); }, () => {});
    return () => { live = false; };
  }, [uploadId, !!plan]); // eslint-disable-line react-hooks/exhaustive-deps
  // A change being written stays on this device, for each version, until it is sent.
  useEffect(() => { if (uploadId) keepAsk(uploadId, tab, asks, note); }, [uploadId, tab, asks, note]);

  const now = picked && plan && !plan.chosenAt ? { ...video, directorPlan: { ...plan, chosenAt: "picked" } } : video, s = statusOf(now);
  const t = versions[tab];
  const r = (renders || []).find(x => x.version_index === tab);
  const ready = r?.status === "completed" && r.output_url;
  // An iPhone shows a black box until a video is moved, so it rests on a moment just in and still plays from the start.
  const peek = useRef(-1), moment = () => { const v = player.current; return !v || v.ended || peek.current >= 0 ? 0 : v.currentTime; };
  const lastRevision = t?.revisions?.[t.revisions.length - 1];
  const variants = (video.variants || []).filter(x => x && x.pickUrl?.startsWith("https://"));
  const canPost = video.stage === "variants" && video.source !== "personal" && !video.pickedVariant && variants.length > 0;

  // Opened with a change typed in the Lab search: show the box, filled in, once it is on screen.
  const asked = useRef<HTMLDetailsElement>(null), shown = useRef(false), hasBox = !!t && (!!renders || !!rErr);
  useEffect(() => {
    if (!words || shown.current || !hasBox || !asked.current) return; shown.current = true;
    asked.current.open = true; asked.current.scrollIntoView({ block: "center" }); asked.current.querySelector("textarea")?.focus({ preventScroll: true });
  }, [words, hasBox]);
  const drafts = useRef(new Map<number, { asks: string[]; note: string; liked: Record<string, boolean> }>());
  const touch = useRef<{ x: number; y: number } | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [playErr, setPlayErr] = useState("");
  useEffect(() => { setPlayErr(""); setDuration(0); }, [r?.output_url]);
  const focusButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!expanded) return;
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") setExpanded(false); };
    window.addEventListener("keydown", escape);
    focusButton.current?.focus({ preventScroll: true });
    return () => window.removeEventListener("keydown", escape);
  }, [expanded]);
  function selectTab(i: number) {
    if (working || i === tab || !versions[i]) return;
    drafts.current.set(tab, { asks, note, liked });
    player.current?.pause();
    const saved = drafts.current.get(i) || { ...savedAsk(uploadId, i), liked: {} };
    setTab(i); setAsks(saved.asks); setNote(saved.note); setSay(""); setLiked(saved.liked);
  }
  function toggleAsk(id: string) {
    const tap = CHANGE_TAPS.find(x => x.id === id);
    setAsks(list => list.includes(id) ? list.filter(x => x !== id) : [...list.filter(x => x !== tap?.not), id]);
  }

  // Failed, never started, or stuck "analyzing" for 3+ minutes. Personal videos too: they go through the same AI Director (2026-12-22).
  const startedAt = Date.parse(video.updatedAt || "");
  const stuck = video.directorStatus === "analyzing" && (!isFinite(startedAt) || Date.now() - startedAt >= 180000);
  const canRetry = working === "retry" || (!working && !!video.upload?.done &&
    (video.directorStatus === "needs_retry" || stuck || !video.directorStatus || (!video.directorPlan && video.directorStatus === "ready")));
  const [retrySay, setRetrySay] = useState("");
  async function retry() {
    setWorking("retry"); setRetrySay("");
    try {
      // Never pay for a second run when the first one already finished on the server.
      const saved = await recoverPlan(video).catch(() => null);
      if (saved) { setVideo(saved); setRefresh(n => n + 1); setWorking(""); return; }
      await retryDirector(video.id, setRetrySay);
      forget();
      const fresh = (await loadVideos()).find(x => x.id === video.id);
      if (fresh) setVideo(fresh);
      setRefresh(n => n + 1);
    } catch (e) { setRetrySay(e instanceof Error ? e.message : "That didn't work. Try again."); }
    setWorking("");
  }

  async function useThisCut() {
    if (!uploadId || !t) return;
    setWorking("choose"); setSay("");
    try {
      await chooseCut(uploadId, tab);
      pickedHere.current = true; setChosen(tab); setPicked(true);
      void sendFeedback(video.id, {}, { layout: t.styleId || "" }, "accepted_version");
      const m = `${t.name || "This cut"} is your pick. The Editor uses it for this video.`; setSay(m); setGood(m);
    } catch (e) { setSay(e instanceof Error ? e.message : "That didn't save."); }
    setWorking("");
  }

  /** A changed version goes on the page at once; the next check brings the server's copy. */
  function changed(version: Treatment, stamp?: string) {
    setVideo(v => ({ ...v, directorPlan: { ...v.directorPlan, versions: versions.map((x, i) => i === tab ? { ...x, ...version } : x) } }));
    setLive(l => l?.versions[tab] ? { ...l, versions: l.versions.map((x, i) => i === tab ? { ...x, stamp: stamp || x.stamp, version } : x) } : l);
    setRefresh(n => n + 1);
  }

  async function redo() {
    if (!uploadId || !t) return;
    if (!asks.length && !note.trim()) { setSay("Tap a change or type what to change."); return; }
    setWorking("revise"); setSay("The AI Director is revising this version…");
    try {
      const out = await reviseCut(uploadId, tab, note.trim(), asks);
      changed(out.version);
      setAsks([]); setNote("");
      setSay(`${out.summary} It's rendering again now (about 25–40 minutes). You can leave this screen.`);
    } catch (e) { setSay(e instanceof Error ? e.message : "The revision didn't go through."); }
    setWorking("");
  }

  function like(id: string) {
    const tap = LIKE_TAPS.find(x => x.id === id);
    if (!tap || !t || liked[id]) return;
    setLiked(l => ({ ...l, [id]: true }));
    void sendFeedback(video.id, {}, { [tap.field]: tap.value(t) }, "liked_style");
  }

  // Review theater: it opens at the player's second and hands the second back when it closes.
  const [theater, setTheater] = useState<number | null>(null), back = useRef(0);
  const watchable = versions.map((_, i) => i).filter(i => finished((renders || []).find(x => x.version_index === i)));
  function openTheater() {
    const at = moment(); player.current?.pause();
    if (!watchable.includes(tab)) selectTab(watchable[0]);
    setTheater(at);
  }
  async function freshLinks() {
    if (!uploadId) throw new Error("No upload.");
    const list = (await loadRenderReview(uploadId)).renders; links.current.clear(); setRenders(steady(list)); return list;
  }
  /** Only the saved fields go on the page, so the plan stays the same object and the renders are not checked again. */
  const saved = (next: Video, keys: string[]) => setVideo(v => ({ ...v, updatedAt: next.updatedAt, ...Object.fromEntries(keys.map(k => [k, (next as Record<string, unknown>)[k]])) }));
  /** The card's `notes`, the same list as under Settings, changed on a fresh copy. */
  async function changeNotes(change: (notes: unknown) => unknown[]) {
    saved(await saveVideo(video.id, card => ({ notes: change(card.notes) })), ["notes"]);
  }

  async function post(key: string) {
    // Same as the classic page's post button: save the pick, then the link opens the pick page.
    try {
      const next = await saveVideo(video.id, { pickedVariant: key, turn: "editor", approved: { variants: new Date().toISOString() } });
      setVideo(next);
    } catch { setSay("The pick didn't save. Check your connection and tap it again."); }
  }

  if (gone) return <section className="review"><button className="link back" onClick={onBack}><Icon n="left" size={20} />All videos</button><p className="say" role="status">{gone}</p></section>;
  const vName = t ? SHORT[t.name || ""] || t.name || `Version ${tab + 1}` : "";
  // Times handed to the editor are always of the file it opens: this version's player, or the original footage.
  const edit = (start: EditorStart = {}, from: "" | "campaign" = "") => { player.current?.pause(); setCut({ start, from }); setEditing("timeline"); };
  const editHere = () => { const at = moment(); // watched to the end: start as usual
    edit(at > 0.1 ? { at } : {}); };
  const editFinished = () => { if (!watchable.includes(tab)) selectTab(watchable[0]); edit({}, "campaign"); };
  const editPart = async (x: { start: number; end: number }) => { const original = await loadSourceUrl(uploadId!); if (!watchable.includes(tab)) selectTab(watchable[0]); edit({ original, at: x.start, range: { start: x.start, end: x.end } }, "campaign"); };
  const campaign = video.source === "personal" ? [] : [{ label: "Make a campaign", go: () => { player.current?.pause(); window.scrollTo(0, 0); setEditing("campaign"); } }];
  const client = clientCard(video);
  if (editing === "campaign") return <Campaign video={video} onBack={() => setEditing("")} onEdit={watchable.length && (!working || watchable.includes(tab)) ? editFinished : undefined} onEditPart={uploadId && watchable.length && (!working || watchable.includes(tab)) ? editPart : undefined} onDesign={onDesign ? ask => onDesign(ask, video) : undefined} onCarousel={onCarousel} onScript={onScript ? id => onScript(id, video.stage === "posted" || !!video.upload?.done) : undefined} />;
  if (editing === "timeline" && ready && t && r) return <Suspense fallback={<p className="screen-loading" role="status">Opening the editor…</p>}><Editor videoId={video.id} versionIndex={tab} versionName={vName}
    renderId={r.id} url={r.output_url!} uploadId={uploadId || undefined} captions={t.captionCues} edits={t.edits} animations={t.animations} {...cut.start} onBack={() => setEditing(cut.from)} /></Suspense>;
  if (editing === "post" && ready && t && r) return <Publish videoId={video.id} title={video.title || "Untitled video"} versionName={vName}
    renderId={r.id} url={r.output_url!} posted={video.stage === "posted"} cues={t.captionCues || []} client={client || undefined}
    suggestedCaption={(video.variants || []).find(x => x && typeof x.caption === "string" && x.caption.trim())?.caption}
    onBack={() => setEditing("")} />;

  const sid = (video as Planned).scriptId, lands = uploadLands(video), canUse = !canPost && !video.pickedVariant && (tab !== chosen || !picked) && !!ready;
  const noFootage = video.engineId ? "The Editor has your footage." : "No footage yet. " + (!lands ? "" : sid ? "Add it from Create, and pick this video's script there." : `Add it from Create under the same title, "${video.title || ""}", and it lands here.`);
  return (
    <section className="review">
      {theater !== null ? <ReviewTheater title={video.title || "Untitled video"} names={versions.map((v, i) => SHORT[v.name || ""] || v.name || `Version ${i + 1}`)} renders={renders || []} tab={tab} start={theater}
        notes={(video as { notes?: unknown }).notes} working={working} say={say} onTab={selectTab} onClose={at => { back.current = at; setTheater(null); }} onFresh={freshLinks}
        onNote={n => changeNotes(l => addNote(l, n))} onRemoveNote={n => changeNotes(l => dropNote(l, n))} onUse={canUse ? () => void useThisCut() : undefined}
        picked={video.pickedVariant ? `Picked to post: ${video.pickedVariant}.` : canPost ? "The Editor's finished versions are ready. Pick one to post on the project page." : tab === chosen && picked ? "This is your pick." : ""}
        asks={asks} onAsk={toggleAsk} change={note} onChange={setNote} onRedo={() => void redo()} /> : null}
      <button className="link back" onClick={onBack}><Icon n="left" size={20} />All videos</button>
      <div className="review-head">
        <h2>{video.title || "Untitled video"}</h2>
        <span className={`state ${s.tone} stamp st-${stageOf(s)}`}>{s.label}</span>
      </div>
      <NextStep text={nextOf(now)} target={canRetry ? "retry" : canPost ? "post" : versions.length ? "watch" : ""} />
      <PhaseTrack video={now} onScript={onScript} acts={{
        capture: { note: video.upload?.done ? `Footage is in${video.upload.name ? ": " + video.upload.name : ""}.` : noFootage, acts: [
          { label: "Plan and checklist", go: () => jumpTo("plan") }, ...(!video.upload?.done && lands && onUpload ? [{ label: "Upload footage", go: () => onUpload(video) }] : [])] },
        create: { note: video.directorStatus === "analyzing" ? "The AI Director is planning the cuts." : versions.length ? `${versions.length} version${versions.length === 1 ? "" : "s"} planned.` : "Not edited yet.", acts: [
          ...(ready ? [{ label: "Edit timeline", go: editHere }] : []),
          ...(versions.length ? [{ label: "Request changes", go: () => jumpTo("change") }] : []), { label: "Settings", go: () => jumpTo("vset-" + video.id) }] },
        review: { note: !versions.length ? "Nothing to watch yet." : picked ? "You picked a cut." : "Watch the versions, then use one.", acts: [
          ...(watchable.length ? [{ label: "Full-screen review", go: openTheater }] : []),
          ...(versions.length ? [{ label: "Watch", go: () => jumpTo("watch") }] : []), { label: "Compare and notes", go: () => jumpTo("more") }] },
        publish: { note: video.stage === "posted" ? "Posted." : video.pickedVariant ? `Picked: ${video.pickedVariant}. It posts at the next slot.` : canPost ? "The finished versions are ready to post." : video.source === "personal" ? "Personal videos aren't posted from here." : "Not ready to post yet.", acts: [
          ...(canPost ? [{ label: "Pick one to post", go: () => jumpTo("post") }] : []),
          ...(ready && video.source !== "personal" ? [{ label: "Prepare to post", go: () => { player.current?.pause(); setEditing("post"); } }] : []),
          ...campaign] },
        grow: { note: video.debrief ? "Results are recorded." : video.stage === "posted" ? "No results recorded yet. They're read about 48 hours after posting." : "Results show here after it's posted.", acts: [...(video.debrief ? [{ label: "See results", go: () => { jumpTo("more"); setTimeout(() => jumpTo("results"), 60); } }] : []), ...campaign] },
      }} />
      <ProjectPlan video={video as Planned} onScript={onScript} onSaved={next => saved(next, ["scriptId", "filmedScenes", "references"])} />
      {video.directorError ? <p className="warn">{video.directorError}</p> : null}
      {canRetry && <div className="say" id="retry">
        <p>{retrySay || (video.directorStatus === "needs_retry" ? "Your clip is saved. The AI Director needs another pass." : video.directorStatus === "analyzing" ? "The AI Director stopped before it finished. Your clip is saved." : "The AI Director hasn't looked at this clip yet.")}</p>
        <button className="btn primary wide" disabled={working === "retry"} onClick={() => void retry()}>{working === "retry" ? "Working… keep this screen open" : "Try the AI Director again"}</button>
      </div>}

      {!versions.length ? <p className="meta">{video.upload?.done ? "The AI Director hasn't planned this video yet." : "Upload the footage and the AI Director edits it for you."}</p> : <>
        <div className="watch-col">
        <div id="watch" className={expanded ? "screening expanded" : "screening"}>
        <div className="stage-player" aria-live="polite"
          onTouchStart={e => {
            const a = e.touches[0], box = e.currentTarget.getBoundingClientRect();
            touch.current = e.touches.length === 1 && a.clientY < box.bottom - 66 && a.clientX > 24 && a.clientX < innerWidth - 24
              ? { x: a.clientX, y: a.clientY } : null;
          }}
          onTouchCancel={() => { touch.current = null; }}
          onTouchEnd={e => {
            const start = touch.current; touch.current = null;
            if (!start || e.touches.length) return;
            const a = e.changedTouches[0], dx = a.clientX - start.x;
            if (Math.abs(dx) > Math.max(55, Math.abs(a.clientY - start.y) * 2)) selectTab(tab + (dx < 0 ? 1 : -1));
          }}>
          {ready && playErr ? <div className="meta play-err"><p>{playErr}</p>
            <button className="btn ghost" onClick={() => { links.current.clear(); setPlayErr(""); setRefresh(n => n + 1); }}>Reload video</button></div> :
          ready && theater !== null ? <p className="meta">Open in the review.</p> : ready ? <video key={r!.output_url!} ref={player} src={r!.output_url!} controls playsInline preload="metadata"
            onLoadedMetadata={e => { const v = e.currentTarget; setDuration(Number.isFinite(v.duration) ? v.duration : 0); if (back.current) { v.currentTime = Math.min(back.current, v.duration || 0); back.current = 0; peek.current = -1; } else if (v.duration > 0) { v.currentTime = Math.min(1, v.duration * 0.2); peek.current = v.currentTime; } }}
            onPlay={e => { const v = e.currentTarget; const rest = peek.current; peek.current = -1; if (rest >= 0) v.currentTime = 0; }}
            onSeeking={e => { if (Math.abs(e.currentTarget.currentTime - peek.current) > 0.05) peek.current = -1; }} onError={() => setPlayErr("This version didn't load on this device. Reload to get a fresh link.")} /> :
            <p className="meta">{rErr ? "Can't reach the renders right now." : renders === null ? "Checking the renders…" :
              r?.status === "failed" ? "This version didn't render: " + (r.error || "unknown error") :
              busy(r) ? renderLine(r) + "…" : "Not rendered yet."}</p>}
          {r?.status === "failed" && onHealth ? <button className="btn ghost" onClick={onHealth}>See it in Health</button> : null}
        </div>

        <button ref={focusButton} className="focus-toggle" aria-pressed={expanded} onClick={() => setExpanded(x => !x)}>
          {expanded ? "Exit full screen" : "Full screen"}
        </button>
        <div className="cuts" role="tablist" aria-label="Versions">
          {versions.map((v, i) => {
            const row = (renders || []).find(x => x.version_index === i);
            const sub = i === chosen ? (picked ? "Your pick" : "AI pick") : busy(row) ? "Rendering" : row?.status === "failed" ? "Failed" : "";
            return <button key={i} role="tab" disabled={!!working} aria-selected={tab === i} className={tab === i ? "cut on" : "cut"} onClick={() => selectTab(i)}>
              <span>{SHORT[v.name || ""] || v.name || `Version ${i + 1}`}</span>{sub ? <small>{sub}</small> : null}
            </button>;
          })}
        </div>

        </div>
        {ready ? <div className="ed-tools two">
          <button className="btn ghost" onClick={editHere}>Edit timeline</button>
          {video.source !== "personal" ? <button className="btn ghost" onClick={() => { player.current?.pause(); setEditing("post"); }}>Prepare to post</button> : null}
        </div> : null}

        {t ? <p className="meta why">{lastRevision?.summary ? "Last change: " + lastRevision.summary : t.why || [t.styleName, t.renderFamily].filter(Boolean).join(" · ")}</p> : null}

        {canPost ? <div className="post" id="post">
          <h3>Ready to post</h3>
          <p className="meta">The Editor's finished versions of this video. Tap one to post it.</p>
          {variants.map(x => {
            const key = String(x.name || x.label || "");
            return <a key={key} className={x.rec ? "btn primary wide" : "btn ghost wide"} href={x.pickUrl} target="_blank" rel="noopener"
              onClick={() => { void post(key); }}>{(x.rec ? "Post " : "Post ") + (x.label || x.name)}{x.rec ? " (recommended)" : ""}</a>;
          })}
        </div> : video.pickedVariant ? <p className="done-line">Picked: {video.pickedVariant}. It posts at the next slot.</p> :
          canUse ? <button className="btn primary wide" disabled={!!working} onClick={useThisCut}>{working === "choose" ? "Saving…" : "Use this cut"}</button> : null}

        {say ? say === good ? <Done key={say}>{say}</Done> : <p className="say" role="status">{say}</p> : null}
        </div>

        {t && uploadId ? <DirectorDecisions uploadId={uploadId} index={tab} t={t} live={live} working={working} setWorking={setWorking} duration={duration} cues={transcript?.cues}
          said={[transcript?.text, ...(transcript?.cues || []).map(c => c.text), plan?.audio?.transcript].filter(Boolean).join(" ")}
          client={!!client} music={live?.music ?? / and the song: /.test(video.upload?.name || "")}
          wait={renders === null ? "Checking the renders…" : rErr ? "Can't reach the renders right now." : !r ? "This version hasn't been queued yet." : busy(r) ? "This version is rendering. Change it when it's done." : ""}
          pending={pending[tab]} setPending={x => setPending(({ [tab]: _old, ...rest }) => x ? { ...rest, [tab]: x } : rest)}
          onSeek={ready && !playErr ? s => { const v = player.current; if (!v) return; peek.current = -1; v.currentTime = Math.min(s, Number.isFinite(v.duration) ? v.duration : s); v.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); } : undefined}
          onApplied={changed} onStale={() => setRefresh(n => n + 1)} liked={liked} onLike={ready ? like : undefined}
          canLike={id => { const x = LIKE_TAPS.find(l => l.id === id)?.value(t); return typeof x === "object" ? !!t.hookFx : !!x; }} /> : null}

        <details className="change" id="change" ref={asked}>
          <summary>Request changes{asks.length || note ? " · Draft" : ""}</summary>
          <div className="chips">
            {CHANGE_TAPS.map(c => <button key={c.id} className={asks.includes(c.id) ? "chip on" : "chip"} aria-pressed={asks.includes(c.id)}
              onClick={() => toggleAsk(c.id)}>{c.label}</button>)}
          </div>
          <label className="sr-only" htmlFor="change-note">Or say what to change</label>
          <textarea id="change-note" value={note} maxLength={600} placeholder="Or say it: punchier opening, gold captions, no grade"
            onChange={e => setNote(e.target.value)} />
          {words && note === words.slice(0, 600) ? <p className="meta">Your words are filled in for {t?.name || "this version"}. Nothing is sent until you press Redo this version.</p> : null}
          <button className="btn ghost wide" disabled={!!working || busy(r) || !ready} onClick={redo}>
            {working === "revise" ? "Revising…" : busy(r) ? "Rendering — change it when it's done" : "Redo this version"}</button>
          {r?.status === "failed" ? <p className="meta">Redo works on a version that has rendered. This one failed: Health says why, and offers to render it again when that can help. Your words stay here.</p> : null}
        </details>

        {ready ? <div className="liked">
          <span className="meta">Liked:</span>
          {LIKE_TAPS.map(l => <button key={l.id} className={liked[l.id] ? "chip on" : "chip"} aria-pressed={!!liked[l.id]} onClick={() => like(l.id)}>{l.label}</button>)}
          {Object.keys(liked).length ? <span className="meta">The Director keeps doing this.</span> : null}
        </div> : null}
      </>}

        <AssessmentPanel assessment={assessment && Object.keys(assessment).length ? assessment : plan?.assessment} />
        {t ? <Details version={tab} uploadId={uploadId} t={t} videoId={video.id} /> : null}
        {uploadId ? <ProjectClips videoId={video.id} uploadId={uploadId} onUse={ready ? clip => edit({ clip }) : undefined} /> : null}
        {uploadId ? <details className="more"><summary>Cinematic effects · Paid</summary><CinematicEffects uploadId={uploadId} /></details> : null}
      <VideoSettings video={video} onSaved={setVideo} onDeleted={setGone} />

      <details className="more" id="more" onToggle={e => setMoreOpen(e.currentTarget.open)}>
        <summary>Compare, notes and transcript</summary>
        {/* Phones limit how many videos load at once; Compare's two players load only while this is open. */}
        {moreOpen ? <Compare renders={renders || []} /> : null}
        {ready && r ? <CutNotes player={player} cutId={r.id} name={t?.name || "This cut"} /> : null}
        <TranscriptReview video={video} latest={transcript} />
        <ProjectDebrief video={video} />
        {uploadId && plan ? <OpenInResolve uploadId={uploadId} /> : null}
        {uploadId && plan ? <button className="link" onClick={() => setRefresh(n => n + 1)}>Check the renders again</button> : null}
      </details>
    </section>
  );
}

/** A change request not sent yet, kept on this device like the Decisions list keeps its own. */
const askKey = (id: string, i: number) => `ask.${id}.${i}`;
function savedAsk(id: string | undefined, i: number): { asks: string[]; note: string } {
  try { const x = JSON.parse(id ? keptWords(askKey(id, i)) : ""); return { asks: (Array.isArray(x.asks) ? x.asks : []).filter((a: unknown) => CHANGE_TAPS.some(t => t.id === a)), note: String(x.note || "").slice(0, 600) }; } catch { return { asks: [], note: "" }; }
}
const keepAsk = (id: string, i: number, asks: string[], note: string) => keepWords(askKey(id, i), asks.length || note ? JSON.stringify({ asks, note }) : "");

/** Scroll to a section of the video page; opens it if it's a closed drop-down. */
function jumpTo(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  if (el instanceof HTMLDetailsElement) el.open = true;
  el.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
}

/** One home per video (12 features #1): the next thing to do, from the same real fields as the status. */
function NextStep({ text, target }: { text: string; target: string }) {
  if (!text) return null;
  const quiet = text.startsWith("Nothing to do");
  return <div className={quiet ? "next-step quiet" : "next-step"}>
    <span className="eyebrow">Next step</span>
    <p>{text}</p>
    {!quiet && target ? <button className="btn primary" onClick={() => jumpTo(target)}>Go</button> : null}
  </div>;
}

function Details({ version, t, videoId, uploadId }: { version: number; uploadId?: string; t: Treatment; videoId: string }) {
  const issues = problems(t);
  const exact = recipeRows(t.recipe);
  // With an exact recipe the renderer follows those values, so show them instead of the Director's sentences.
  const rows: [string, string | undefined][] = exact.length
    ? [["Version", ROLE_LABEL[t.archetype || ""] || t.name], ["Style", t.styleName], ...exact,
       ["Hook", [t.fxName || t.hookFx, t.hookWord].filter(Boolean).join(" · ")]]
    : [["Style", t.styleName], ["Captions", t.captionStyle], ["Pace", t.pacing],
       ["Transitions", t.transitions], ["Hook", [t.fxName || t.hookFx, t.hookWord].filter(Boolean).join(" · ")], ["Color", t.color]];
  const moments = timeline(t.edits, t.animations);
  const at = (i: number) => version + ":" + i; // each version keeps its own requests and wording
  const [asked, setAsked] = useState<Record<string, string>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  function sourceIdea(i: number) {
    const old = (t.higgsfield || [])[i];
    return old && !validPrompt(old.prompt) ? { ...old, idea: looks[i % looks.length], prompt: performerPrompt(looks[i % looks.length]), why: "Source-only alternative to an older idea" } : old;
  }
  async function ask(i: number) {
    const h = sourceIdea(i);
    if (!uploadId || !h || asked[at(i)] === "busy" || asked[at(i)] === "done") return;
    const text = drafts[at(i)] ?? direction(h.prompt);
    const prompt = customPrompt(text);
    if (!prompt) return;
    setAsked(a => ({ ...a, [at(i)]: "busy" }));
    try {
      await addDoc("higgsfield", { uploadId, ...clipRequest({ ...h, prompt, idea: text }, videoId, ROLE_LABEL[t.archetype || ""] || t.name || "Version", new Date().toISOString()) });
      setAsked(a => ({ ...a, [at(i)]: "done" }));
    } catch { setAsked(a => ({ ...a, [at(i)]: "failed" })); }
  }
  return <details className="transcript-review">
    <summary>How this version is built</summary>
    <dl className="facts">{rows.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    {moments.length ? <>
      <h4>Edits and animations</h4>
      <ul className="timeline">{moments.map((m, i) => <li key={i}><b>{m.at}</b> {m.what}{m.why ? ` · ${m.why}` : ""}</li>)}</ul>
    </> : null}
    {uploadId && t.higgsfield?.length ? <>
      <h4>Performer effects · Higgsfield</h4>
      <p className="meta">Ideas only. Asking adds it to AI clips; your team prices it, and nothing is made or spent until you approve.</p>
      {t.higgsfield.map((_, i) => { const h = sourceIdea(i); if (!h) return null; return <div key={i} className="clip-idea">
        <p><b>{h.idea}</b> · {h.seconds || 5} s at {clock(Number(h.at) || 0)}{h.why ? ` · ${h.why}` : ""}</p>
        <PromptEditor value={drafts[at(i)] ?? direction(h.prompt)} reset={direction(h.prompt)} disabled={asked[at(i)] === "busy" || asked[at(i)] === "done"} change={value => setDrafts(d => ({ ...d, [at(i)]: value }))} />
        <button className="btn" disabled={!customPrompt(drafts[at(i)] ?? direction(h.prompt)) || asked[at(i)] === "busy" || asked[at(i)] === "done"} onClick={() => ask(i)}>
          {asked[at(i)] === "done" ? "Added to AI clips" : asked[at(i)] === "busy" ? "Adding…" : "Ask for this AI clip"}</button>
        {asked[at(i)] === "failed" ? <p className="meta">That did not save. Check your connection and try again.</p> : null}
      </div>; })}
    </> : null}
    {issues.length ? <ul className="issues">{issues.map(x => <li key={x}>{x}</li>)}</ul> : null}
  </details>;
}

function Compare({ renders }: { renders: RenderRow[] }) {
  const done = renders.filter(r => r.status === "completed" && r.output_url);
  const [a, setA] = useState(""); const [b, setB] = useState("");
  const left = useRef<HTMLVideoElement>(null), right = useRef<HTMLVideoElement>(null);
  if (done.length < 2) return null;
  const first = done.find(r => r.id === a) || done[0];
  const second = done.find(r => r.id === b && r.id !== first.id) || done.find(r => r.id !== first.id)!;
  const name = (r: RenderRow) => r.version_name || "Version " + (r.version_index + 1);
  return <details className="transcript-review">
    <summary>Compare two cuts</summary>
    <div className="cut-pair">
      {[[first, setA, left, right], [second, setB, right, left]].map(([row, set, ref, other], i) => {
        const rr = row as RenderRow;
        return <div className="player" key={i}>
          <select value={rr.id} onChange={e => (set as (v: string) => void)(e.target.value)} aria-label={i ? "Second cut" : "First cut"}>
            {done.map(x => <option key={x.id} value={x.id}>{name(x)}</option>)}
          </select>
          <video key={rr.output_url!} ref={ref as RefObject<HTMLVideoElement>} src={rr.output_url!} controls playsInline preload="metadata"
            onPlay={() => (other as RefObject<HTMLVideoElement>).current?.pause()} />
        </div>;
      })}
    </div>
    <button className="link" onClick={() => { const l = left.current, r = right.current; if (l && r && Number.isFinite(r.duration)) { l.pause(); r.pause(); r.currentTime = Math.min(l.currentTime, r.duration); } }}>
      Line up the second cut with the first</button>
  </details>;
}

function AssessmentPanel({ assessment }: { assessment?: Assessment }) {
  const categories = [["hook", "Hook clarity"], ["retention", "Retention potential"], ["visual", "Visual engagement"], ["audio", "Audio quality"], ["cta", "Call to action"]];
  const supported = categories.flatMap(([key, label]) => {
    const item = assessment?.[key];
    if (!item || typeof item.score !== "number" || !Number.isInteger(item.score) || item.score < 0 || item.score > 100 ||
        typeof item.evidence !== "string" || !item.evidence.trim() || typeof item.next !== "string" || !item.next.trim()) return [];
    return [{ label, score: item.score, evidence: item.evidence, next: item.next }];
  });
  if (!supported.length) return null;
  const average = Math.round(supported.reduce((sum, item) => sum + item.score, 0) / supported.length);
  const priority = supported.reduce((a,b) => a.score <= b.score ? a : b);
  return <details className="transcript-review scorecard">
    <summary>AI Director · {average}/100</summary>
    <p className="meta">Average of {supported.length} scored {supported.length === 1 ? "category" : "categories"}. These are editing estimates.</p>
    <div className="priority"><b>Start with {priority.label.toLowerCase()}</b><p>{priority.next}</p></div>
    {supported.map(item => <details key={item.label}>
      <summary><span>{item.label} · {item.score}/100</span>
        <span className="meter" aria-hidden="true"><span style={{width: item.score + "%"}} /></span>
      </summary>
      <p>{item.evidence}</p><p className="meta">Next edit: {item.next}</p>
    </details>)}
  </details>;
}
