import { WatchLink } from "./WatchLink";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { loadRenderReview, saveVideo, type RenderRow, type SourceTranscript, type Video } from "../lib/labDocs";
import { loadCollection, loadDoc, type Doc } from "../lib/studioDocs";
import { sendNote, WHO } from "../lib/notes";
import { SUPABASE_URL } from "../lib/supabase";
import { blobUrl, isHttps, mediaMap, okId, type Card } from "../lib/videoCard";
import { savedDesigns } from "../lib/designStore";
import { scriptFormats, type Script } from "../lib/scriptModel";
import { PIECES, RULES, askedFor, captionsFor, carouselsFor, chosen, cutdowns, draftNote, noteHead, noteRoom, outline, part2, quoteLines, sentences, span, statusOf, withTaps, type Data, type Piece, type PieceId } from "../lib/campaign";
import { dayOf, showDay } from "../lib/growth";
import { clientCard } from "../lib/library";
import { sourceCues } from "./TranscriptReview";
import { Icon } from "./icons";
import "./campaign.css";

// One video to a campaign. Reads what the Lab already has and says what each piece really is today.
// Writes: `campaignPieces` on the video (which pieces are wanted) and a normal team note, both only on a tap.
// It never posts, schedules, approves, renders or runs AI.

/** Seconds of the ORIGINAL footage, not of a finished version. */
export type EditAsk = { start: number; end: number; text: string };
export type DesignAsk = { kind: "cover" | "quote" | "story"; videoId: string; text: string; start?: number; end?: number; /** The brand a commercial is for. */ brand?: { id: string; name: string }; /** A design already on this device, to open instead. */ open?: string };
type Props = {
  video: Video; onBack: () => void; onEdit?: () => void; onEditPart?: (part: EditAsk) => Promise<void> | void; onDesign?: (ask: DesignAsk) => void;
  onScript?: (id: string) => void; onCarousel?: (id: string) => void;
};
type Loaded = { video: Card; scripts: Doc[] | null; cars: Doc[] | null; notes: Doc[] | null; renders: RenderRow[] | null; words?: SourceTranscript };
const PUB = SUPABASE_URL + "/storage/v1/object/public/reels/";
const TAG = { have: "Made", wait: "Waiting", none: "Not made", unknown: "Not known" };
const day = (x: unknown) => showDay(dayOf(x));
const who = (to: string) => (WHO[to] || to).split(",")[0];

export function Campaign(p: Props) {
  if (p.video.source === "personal") return <section className="campaign"><Back go={p.onBack} /><h2>{p.video.title || "Untitled video"}</h2>
    <p className="cp-say">This is a personal video. The Lab doesn't post those, so there is no campaign for it.</p></section>;
  return <Pieces key={p.video.id} {...p} />;
}
const Back = ({ go }: { go: () => void }) => <button className="link back" onClick={go}><Icon n="left" size={20} />Back to the video</button>;

function Pieces({ video, onBack, onEdit, onEditPart, onDesign, onScript, onCarousel }: Props) {
  const [d, setD] = useState<Loaded | null>(null), [tries, setTries] = useState(0), [missed, setMissed] = useState<string[]>([]);
  const [want, setWant] = useState<string[]>(() => chosen(video)), [say, setSay] = useState("");
  // `todo` holds taps not saved yet, so a reload or another phone's picks can't undo them, and they can't undo those.
  const saved = useRef(want), queue = useRef<Promise<void>>(Promise.resolve()), turn = useRef(0), todo = useRef(new Map<string, boolean>());
  useEffect(() => {
    let live = true; const at = turn.current;
    void (async () => {
      const id = video.upload?.id, get = <T,>(x: Promise<T>) => x.then(y => y, () => null);
      const [fresh, scripts, cars, notes, review] = await Promise.all([get(loadDoc("videos", video.id)), get(loadCollection("scripts")), get(loadCollection("carousels")), get(loadCollection("notes")),
        id && video.directorPlan ? get(loadRenderReview(id)) : Promise.resolve({ renders: [] as RenderRow[], transcript: undefined })]);
      if (!live) return;
      const v = { ...video, ...(fresh || {}), id: video.id } as Card;
      if (fresh && turn.current === at) { saved.current = chosen(v); setWant(saved.current); }
      setMissed([!fresh && "this video's newest details", !scripts && "scripts", !cars && "carousels", !notes && "team notes", !review && "the renders"].filter(Boolean) as string[]);
      setD({ video: v, scripts, cars, notes, renders: review ? review.renders : null, words: review?.transcript });
    })();
    return () => { live = false; };
  }, [video, tries]);

  const data = useMemo<Data | null>(() => {
    if (!d) return null;
    const v = d.video, script = (d.scripts || []).find(x => v.scriptId && x.id === String(v.scriptId)) as Script | undefined || null;
    const cues = d.words?.cues?.length ? d.words.cues : sourceCues(v as Video), text = d.words?.text || v.directorPlan?.audio?.transcript || "";
    const all = sentences(cues);
    return { video: v, script, cars: d.cars ? carouselsFor(v, script, d.cars) : null, renders: d.renders, lines: quoteLines(cues, text), cuts: cutdowns(cues),
      footage: !all.length ? "none" : all[all.length - 1].end - all[0].start <= 30 ? "short" : "long" };
  }, [d]);

  function pick(id: PieceId) {
    const mine = ++turn.current; todo.current.set(id, !want.includes(id));
    setWant(withTaps(saved.current, todo.current)); setSay("Saving…");
    // One save at a time, in order, so quick taps can't finish out of order.
    queue.current = queue.current.then(async () => {
      if (mine !== turn.current) return;
      const taps = new Map(todo.current);
      try {
        const now = await loadDoc("videos", video.id); if (!now) throw new Error("gone");
        const next = withTaps(chosen(now), taps);
        await saveVideo(video.id, { campaignPieces: next }); saved.current = next;
        taps.forEach((on, k) => { if (todo.current.get(k) === on) todo.current.delete(k); });
        setWant(withTaps(next, todo.current)); if (mine === turn.current) setSay("Your picks are saved on this video.");
      } catch { if (mine === turn.current) { todo.current.clear(); setWant(saved.current); setSay("That didn't save, so your last saved picks are back. Check your connection and try again."); } }
    });
  }
  const onNote = (n: Doc) => setD(x => x ? { ...x, notes: [n, ...(x.notes || [])] } : x);

  const state = data ? PIECES.map(p => ({ p, st: statusOf(p.id, data) })) : [];
  const wanted = state.filter(x => want.includes(x.p.id)), made = wanted.filter(x => x.st.state === "have").length;
  return <section className="campaign">
    <Back go={onBack} />
    <h2>{video.title || "Untitled video"}</h2>
    <p className="cp-lead">What this video can become, and what exists today. Pick the pieces you want.</p>
    <p className="meta">Nothing is posted or scheduled from here. Posting still goes through your approvals.</p>
    {missed.length ? <div className="cp-say" role="alert"><p>Couldn't load {missed.join(", ")}. A piece that isn't marked “Made” may exist.</p><button className="btn ghost" onClick={() => setTries(n => n + 1)}>Try again</button></div> : null}
    {!data || !d ? <p className="meta" role="status">Checking what exists…</p> : <>
      <p className="cp-count"><b>{wanted.length ? `You want ${wanted.length} of ${PIECES.length} pieces. ${made} ${made === 1 ? "is" : "are"} made.` : "No pieces picked yet."}</b></p>
      <p className="cp-saved" role="status">{say}</p>
      <ul className="cp-list">{state.map(({ p, st }) => {
        const asked = askedFor(d.video, p, d.notes || []), on = want.includes(p.id);
        return <li key={p.id} className={"cp-piece" + (on ? " on" : "")} id={"piece-" + p.id}>
          <div className="cp-head"><Icon n={p.icon} size={26} /><h3>{p.name}</h3>
            <button className="cp-want" aria-pressed={on} aria-label={`I want this: ${p.name}`} onClick={() => pick(p.id)}><Icon n={on ? "check" : "plus"} size={18} />{on ? "Wanted" : "I want this"}</button></div>
          <p className="cp-state"><span className={"cp-tag " + st.state}>{TAG[st.state]}</span> {st.text}</p>
          <Inside id={p.id} data={data} {...{ onBack, onEdit, onEditPart, onDesign, onScript, onCarousel }} />
          {asked ? <p className="meta">Asked {who(String(asked.to))} on {day(asked.at)}. {asked.seenBy && Object.keys(asked.seenBy).length ? "Seen by " + Object.keys(asked.seenBy).map(who).join(", ") + "." : "Not seen yet."}{asked.reply ? " Reply: " + String(asked.reply) : ""}</p> : null}
          <Ask p={p} data={data} again={!!asked} onSent={onNote} />
        </li>;
      })}</ul>
    </>}
  </section>;
}

/** What exists for one piece, and what can be done with it today. */
function Inside({ id, data, onBack, onEdit, onEditPart, onDesign, onScript, onCarousel }: { id: PieceId; data: Data } & Omit<Props, "video">) {
  const v = data.video as Card, script = data.script, map = useMemo(() => mediaMap(v, PUB), [v]);
  const url = (x: unknown) => map[String(x)] || blobUrl(String(x));
  // A cover or story starts from the best line that isn't flagged as a possible promise.
  // With no usable line it starts from the video's title, which Peezy already wrote.
  const line = data.lines.find(x => !x.check), named = String(v.title || "").trim(), top = line || (named ? { text: named } : null);
  const design = (kind: DesignAsk["kind"], x: { text: string; start?: number | null; end?: number | null }) => onDesign
    ? <button className="btn ghost" onClick={() => onDesign({ kind, videoId: v.id, text: x.text, ...(v.projectType === "commercial" && v.brandId ? { brand: clientCard(v) || { id: v.brandId, name: "" } } : {}), ...(x.start != null && x.end != null ? { start: x.start, end: x.end } : {}) })}>{kind === "quote" ? "Design this" : line ? "Design from the first line" : "Design from the title"}</button> : null;
  // Designs started from this video. They live in this browser, so the Lab can't count them.
  const [here] = useState(() => id === "cover" || id === "quote" || id === "story" ? savedDesigns().list.filter(d => d.from?.video === v.id && d.from?.kind === id) : []);
  const mine = here.length && onDesign ? <><p className="meta">{here.length === 1 ? "A design" : `${here.length} designs`} started from this video {here.length === 1 ? "is" : "are"} on this device. Save the picture from there to use it.</p>
    <Row>{here.slice(0, 4).map(d => <button key={d.id} className="btn ghost" onClick={() => onDesign({ kind: id as DesignAsk["kind"], videoId: v.id, text: "", open: d.id })}>Open {d.name}</button>)}</Row></> : null;
  switch (id) {
    case "reel": {
      const done = (data.renders || []).find(r => r.status === "completed" && isHttps(r.output_url)), file = isHttps(v.link) ? v.link : done?.output_url;
      return <Row>{file ? <a className="btn ghost" href={file} target="_blank" rel="noopener">Watch the file</a> : null}
        {onEdit && done ? <button className="btn ghost" onClick={() => onEdit()}>Open the editor</button> : null}
        <button className="btn ghost" onClick={onBack}>Video page</button></Row>;
    }
    case "cover": {
      const covers = (Array.isArray(v.variants) ? v.variants : []).filter((x: any) => x && (okId(x.cover) || isHttps(x.cover) || (typeof x.coverPath === "string" && x.coverPath)))
        .map((x: any) => ({ name: String(x.label || x.name || "Cover"), src: x.coverPath ? PUB + x.coverPath : url(x.cover) }));
      return <>{covers.length ? <ul className="cp-shots" aria-label="Covers">{covers.map((c: { name: string; src: string }, i: number) => <li key={i}><a href={c.src} target="_blank" rel="noopener"><img src={c.src} alt={"Cover for " + c.name} loading="lazy" /><span>{c.name}</span></a></li>)}</ul> : null}
        <Row>{covers.length ? <button className="btn ghost" onClick={onBack}>Change it on the video page</button> : null}{top ? design("cover", top) : null}</Row>{mine}</>;
    }
    case "carousel": {
      const out = outline(script);
      return <>{(data.cars || []).map(c => {
        const vs = Array.isArray(c.versions) ? c.versions : [], cur = vs.find((x: any) => c.pickedVersion && x?.label === c.pickedVersion) || vs[0], cap = String(cur?.caption || "").trim();
        return <div key={c.id} className="cp-item"><b>{String(c.title || "Carousel")}</b><Row>
          {onCarousel ? <button className="btn ghost" onClick={() => onCarousel(c.id)}>Open it</button> : null}{cap ? <Copy text={cap} label="Copy caption" /> : null}</Row></div>;
      })}{out ? <Fold title="Outline from your script"><p className="cp-text">{out}</p><Copy text={out} label="Copy outline" /></Fold> : null}</>;
    }
    case "quote": return <>{mine}{data.lines.length ? <Fold title={`Lines from this video · ${data.lines.length}`}>
      <p className="meta">Picked by simple rules, not by AI. {RULES.line} The words come from the saved transcript, so check them against the video.</p>
      {data.lines.map((x, i) => <div key={i} className="cp-item"><p className="cp-quote">{x.text}</p>
        <p className="meta">{x.start !== null && x.end !== null ? <span className="cp-time">{span(x.start, x.end)}</span> : null} {x.why}</p>
        {x.check ? <p className="cp-warn"><Icon n="eye" size={16} />This could read as a promise. Check it before you use it.</p> : null}
        <Row><Copy text={x.text} label="Copy" />{design("quote", x)}{x.start !== null && x.end !== null ? <OpenPart go={onEditPart} part={{ start: x.start, end: x.end, text: x.text }} /> : null}</Row></div>)}</Fold> : null}</>;
    case "story": {
      const ss = (Array.isArray(v.stories) ? v.stories : []).filter((q: any) => q && (okId(q.id) || isHttps(q.url)));
      return <>{ss.length ? <Row>{ss.map((q: any, i: number) => <a key={i} className="btn ghost" href={isHttps(q.url) ? q.url : url(q.id)} target="_blank" rel="noopener">Open frame {i + 1}</a>)}</Row> : null}
        {top ? <Row>{design("story", top)}</Row> : null}{mine}</>;
    }
    case "caption": {
      const list = captionsFor(v, script), from = script ? scriptFormats(script).filter(f => f[0].startsWith("Post caption")) : [];
      return list.length || from.length ? <Fold title="Read and copy">{list.map((c, i) => <div key={i} className="cp-item"><b>{c.from}</b><p className="cp-text">{c.text}</p><Copy text={c.text} label="Copy caption" /></div>)}
        {from.map(([name, text], i) => <div key={"s" + i} className="cp-item"><b>{name.replace("Post caption", "Your script, word for word")}</b><p className="cp-text">{text}</p><Copy text={text} label="Copy script" /></div>)}</Fold> : null;
    }
    case "cutdown": return <>{v.retest && typeof v.retest === "object" ? <Row>{isHttps(v.retest.url) ? <WatchLink url={v.retest.url}>Watch the tighter cut</WatchLink> : null}<button className="btn ghost" onClick={onBack}>Video page</button></Row> : null}
      {data.cuts.length ? <Fold title={`Parts that could stand alone · ${data.cuts.length}`}>
        <p className="meta">Picked by simple rules, not by AI. {RULES.cut} Times are from your original footage, not the finished cut.</p>
        {data.cuts.map((c, i) => <div key={i} className="cp-item"><b className="cp-time">{span(c.start, c.end)}</b><p className="cp-text">{c.text}</p><p className="meta">{c.why}</p>
          <Row><OpenPart go={onEditPart} part={{ start: c.start, end: c.end, text: c.text }} /><Copy text={`${span(c.start, c.end)}\n${c.text}`} label="Copy" /></Row></div>)}</Fold> : null}</>;
    case "followup": {
      const p2 = part2(script);
      return <>{p2 ? <div className="cp-item"><b>Part 2, from your script</b><p className="cp-text">{p2}</p></div> : null}
        <Row>{script && onScript ? <button className="btn ghost" onClick={() => onScript(script.id)}>Open this video's script</button> : null}{p2 ? <Copy text={p2} label="Copy the idea" /> : null}</Row></>;
    }
  }
}
/** Opens the original footage on these seconds. Only there when the editor can do that, because the finished cut has other times. */
function OpenPart({ go, part }: { go: Props["onEditPart"]; part: EditAsk }) {
  const [state, setState] = useState("");
  if (!go) return null;
  return <><button className="btn ghost" disabled={state === "busy"} onClick={() => { setState("busy"); void Promise.resolve().then(() => go(part)).then(() => setState(""), e => setState(e instanceof Error && e.message ? e.message : "The original footage didn't open. Try again.")); }}>{state === "busy" ? "Opening…" : "Open in editor"}</button>
    {state && state !== "busy" ? <span className="meta" role="alert">{state}</span> : null}</>;
}
const Row = ({ children }: { children: ReactNode }) => <div className="cp-row">{children}</div>;
const Fold = ({ title, children }: { title: string; children: ReactNode }) => <details className="cp-fold"><summary>{title}<Icon n="right" size={18} /></summary><div>{children}</div></details>;

function Copy({ text, label }: { text: string; label: string }) {
  const [did, setDid] = useState("");
  useEffect(() => { if (!did) return; const t = setTimeout(() => setDid(""), 4000); return () => clearTimeout(t); }, [did]);
  async function go() { try { await navigator.clipboard.writeText(text); setDid("ok"); } catch { setDid("no"); } }
  return <><button className="btn ghost" onClick={() => void go()}>{did === "ok" ? "Copied" : label}</button><span className={did === "no" ? "cp-warn" : "sr-only"} role="status">{did === "ok" ? "Copied" : did === "no" ? "Copy didn't work here. Press and hold the text." : ""}</span></>;
}

/** A normal note through the same path as Tell your team. The first line is fixed so this page can find it again. */
function Ask({ p, data, again, onSent }: { p: Piece; data: Data; again: boolean; onSent: (n: Doc) => void }) {
  const [text, setText] = useState<string | null>(null), [busy, setBusy] = useState(false), [say, setSay] = useState("");
  const box = useRef<HTMLTextAreaElement>(null), name = who(p.to), Who = name[0].toUpperCase() + name.slice(1), to = name === "The Editor" ? "the Editor" : name, head = noteHead(data.video, p);
  const open = text !== null; useEffect(() => { if (open) box.current?.focus(); }, [open]);
  async function send(e: React.FormEvent) {
    e.preventDefault(); const t = (text || "").trim(); if (!t || busy) return;
    setBusy(true); setSay("");
    try { onSent({ ...await sendNote(p.to, head + "\n" + t) } as Doc); setText(null); setSay(`Note sent. ${Who} reads it at the start of the next run.`); }
    catch { setSay("That did not send. Check your connection and try again."); }
    setBusy(false);
  }
  return <>{open ? <form className="cp-ask" onSubmit={send}>
    <p className="meta">Goes to {WHO[p.to]}. Starts with: {head}</p>
    <label>Your note<textarea ref={box} rows={5} maxLength={noteRoom(data.video, p)} value={text} onChange={e => setText(e.target.value)} /></label>
    <Row><button className="btn" type="submit" disabled={busy || !text!.trim()}>{busy ? "Sending…" : `Send to ${to}`}</button><button className="btn ghost" type="button" disabled={busy} onClick={() => setText(null)}>Cancel</button></Row>
  </form> : <button className="link cp-link" onClick={() => { setSay(""); setText(draftNote(data.video, p, data)); }}>{again ? `Send ${to} another note` : `Ask ${to} for this`}</button>}
    <p className="cp-saved" role="status">{say}</p></>;
}
