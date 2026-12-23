import { useEffect, useRef, useState } from "react";
import { forget } from "../lib/cache";
import { loadVideos, saveVideo, type Video } from "../lib/labDocs";
import { addDoc, loadCollection, type Doc } from "../lib/studioDocs";
import { activeBrand, loadBrands } from "../lib/brandStore.ts";
import type { Brand } from "../lib/brands.ts";
import { briefLines, clientName, fillFrom, isArchived, madeFor, retype, typeName, typeOf, withBrief, withoutBrief, withoutFilled, type Answers } from "../lib/library.ts";
import { addReference, makeReference, newCard, videoFor, waitingCard, type Reference } from "../lib/project.ts";
import { typed } from "../lib/swipe";
import { Icon } from "./icons";
import "./production.css";
import "./library.css";

// One way in for a new project. A project is always the document the Lab already uses: an idea stays an `ideas`
// document until Don writes its script, and everything else is one `videos` card, the same card the upload fills.
// Something that already has a video opens that video. Nothing here uploads, calls the AI or spends anything.
type Way = "" | "idea" | "script" | "song" | "reference" | "podcast" | "commercial" | "scenes";
type Lists = { videos: Doc[]; scripts: Doc[]; ideas: Doc[] };
const listed = (x: string[]) => x.length > 1 ? x.slice(0, -1).join(", ") + " and " + x[x.length - 1] : x[0];
const newest = (a: Doc, b: Doc) => String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
const TITLE: Record<Way, string> = { "": "Start a project", idea: "From an idea", script: "From a script", song: "From a song", reference: "From a reference", podcast: "Podcast", commercial: "Commercial", scenes: "Storyboard" };

export function StartProject({ onOpen, onScript, onUpload, onClose, onScenes }: {
  /** Opens a video's page. Answer false when it could not be opened. */
  onOpen: (videoId: string) => Promise<boolean>;
  /** Opens a blank script writer. */
  onScript: () => void;
  onUpload: (kind: "clip" | "music") => void;
  onClose: () => void;
  /** Opens a script on its scenes. Given only when the sheet is a storyboard picker. */
  onScenes?: (scriptId: string, filmed: boolean) => void;
}) {
  const box = useRef<HTMLDialogElement>(null), head = useRef<HTMLHeadingElement>(null), lock = useRef(false);
  const [way, setWay] = useState<Way>(onScenes ? "scenes" : ""), [busy, setBusy] = useState(false), [say, setSay] = useState(""), [warn, setWarn] = useState("");
  const [data, setData] = useState<Lists | null>(null), [err, setErr] = useState(false), [tries, setTries] = useState(0);
  const [q, setQ] = useState(""), [title, setTitle] = useState(""), [text, setText] = useState(""), [link, setLink] = useState(""), [song, setSong] = useState(""), [sid, setSid] = useState("");
  const [ans, setAns] = useState<Answers>({}), [brands, setBrands] = useState<Brand[] | "bad" | null>(null), [forId, setForId] = useState(activeBrand), [stayed, setStayed] = useState<string[]>([]);
  const list = Array.isArray(brands) ? brands : [], brand = list.find(x => x.id === forId) || list[0] || null, shown: Answers = { ...(way === "commercial" && brand ? { ...fillFrom(brand), client: clientName(brand) } : {}), ...ans };
  useEffect(() => { const d = box.current; if (d && !d.open) d.showModal(); }, []);
  useEffect(() => {
    let live = true; setErr(false);
    Promise.all([loadVideos(), loadCollection("scripts"), loadCollection("ideas")]).then(([videos, scripts, ideas]) => { if (live) setData({ videos: videos as unknown as Doc[], scripts, ideas }); }, () => { if (live) setErr(true); });
    return () => { live = false; };
  }, [tries]);
  // A commercial starts from what its client's brand already says: the brand in use, until Peezy picks another. `ans` holds only what was typed.
  useEffect(() => {
    if (way !== "commercial" || Array.isArray(brands)) return; let live = true; setBrands(null);
    loadBrands().then(l => { if (live) setBrands(l); }, () => { if (live) setBrands("bad"); });
    return () => { live = false; };
  }, [way, tries]); // eslint-disable-line react-hooks/exhaustive-deps
  const pickClient = (id: string) => { const to = list.find(x => x.id === id); if (!to || !brand) return; const next = retype(ans, brand, to); setAns(next); setForId(id); setStayed([...(next.offer?.trim() ? ["the offer"] : []), ...(next.audience ? ["who it's for"] : []), ...(next.cta ? ["the call to action"] : []), ...(next.disclaimers ? ["the disclaimers you added"] : [])]); };
  const type = (k: keyof Answers) => (e: { target: { value: string } }) => setAns(a => ({ ...a, [k]: e.target.value }));
  const go = (w: Way) => { setWay(w); setSay(""); setWarn(""); setQ(""); requestAnimationFrame(() => head.current?.focus()); };
  const close = () => box.current?.close(), leave = (f: () => void) => () => { close(); f(); };

  const scripts = (data?.scripts || []).filter(s => s.status !== "skipped").sort(newest), script = scripts.find(s => s.id === sid) || null;
  const has = (s?: Doc | null) => s && data ? videoFor(data.videos, s.id) : null;
  const twin = data && way && way !== "script" ? (script ? has(script) || waitingCard(data.videos, title || String(script.title || ""), script.id) : waitingCard(data.videos, title || song)) : null;

  /** Open what is there, or make the one card. The list is read again first, so a second tap or another phone can't make two. */
  async function begin(name: string, s: Doc | null, more: { songTitle?: string; reference?: Reference; type?: "podcast" | "commercial" } = {}) {
    if (lock.current) return; lock.current = true; setBusy(true); setWarn("");
    let id = ""; const lines = more.type ? briefLines(more.type, shown) : [], from = more.type === "commercial" ? brand || undefined : undefined, forClient = !!from && from.id !== "aob";
    try {
      forget(); const videos = await loadVideos() as unknown as Doc[], made = s ? videoFor(videos, s.id) : null, card = made || waitingCard(videos, name, s?.id);
      if (card) {
        const change = (now: Record<string, unknown>) => { const c = { ...now, id: card.id } as Doc, was = madeFor(c), lists = !from || !was ? {} : was !== from.id ? withoutBrief(c) : withoutFilled(c);
          return { ...(s && !c.scriptId ? { scriptId: s.id } : {}), ...(more.songTitle && !c.songTitle ? { songTitle: more.songTitle } : {}), ...(more.reference ? { references: addReference(c.references, more.reference) } : {}),
            ...(isArchived(c) && (more.type || more.reference || more.songTitle) ? { archivedAt: "" } : {}),
            ...(more.type ? { ...((!c.projectType && typeOf(c) === "video") || (forClient && c.projectType !== "commercial") ? { projectType: more.type } : {}), ...(from ? { brandId: from.id } : {}), ...lists, ...withBrief({ ...c, ...lists }, more.type, lines, undefined, from) } : {}) }; };
        if (Object.keys(change(card)).length) await saveVideo(card.id, change);
        id = card.id;
      } else id = await addDoc("videos", newCard({ title: name, script: s, more: { ...(more.songTitle ? { songTitle: more.songTitle } : {}), ...(more.reference ? { references: [more.reference] } : {}), ...(more.type ? { projectType: more.type, ...(from ? { brandId: from.id } : {}), ...withBrief({}, more.type, lines, undefined, from) } : {}) } }));
    } catch { setWarn("That did not save. Check your connection and try again."); }
    if (id) { if (await onOpen(id).catch(() => false)) close(); else { setTries(n => n + 1); setWarn("The project is saved, but it did not open. Find it under Projects."); } }
    lock.current = false; setBusy(false);
  }
  async function sendIdea() {
    const t = text.trim(), l = link.trim(); if ((!t && !l) || lock.current) return;
    if (l && !l.startsWith("https://")) { setWarn("The link has to start with https://"); return; }
    lock.current = true; setBusy(true); setWarn("");
    // Same document the Ideas screen writes.
    try { await addDoc("ideas", { text: t, link: l, status: "new", createdAt: new Date().toISOString() }); setText(""); setLink(""); setSay("Idea saved. Don turns it into a script on his next run. Until then it sits under Plan in your pipeline."); }
    catch { setWarn("Your idea did not save. Check your connection and try again."); }
    lock.current = false; setBusy(false);
  }
  function withReference() {
    const r = makeReference(link, text); if (typeof r === "string") { setWarn(r); return; }
    void begin(title.trim() || String(script?.title || ""), script, { reference: r });
  }

  const row = (key: string, name: unknown, s: Doc) => { const v = has(s) as unknown as Video | null; return <li key={key}><button className="sp-row" disabled={busy} onClick={() => { if (onScenes && way === "scenes") { close(); onScenes(s.id, s.status === "filmed"); } else void begin(String(s.title || "Untitled script"), s); }}>
    <span><b>{String(name || "Untitled")}</b><small>{way === "scenes" ? s.status === "filmed" ? "Filmed" : "Not filmed yet" : v ? "Already has a video. Opens it." : s.status === "filmed" ? "Filmed, no video card yet" : s.approved ? "Approved to film" : "Script to approve"}</small></span><Icon n="right" size={20} /></button></li>; };
  const find = q.trim().toLowerCase(), hit = (...t: unknown[]) => !find || t.some(x => String(x || "").toLowerCase().includes(find));
  const wait = err ? <p className="warn" role="alert">Your scripts and videos did not load. <button className="link" onClick={() => setTries(n => n + 1)}>Try again</button></p> : !data ? <p className="meta" role="status">Loading…</p> : null;
  const same = twin ? <p className="meta" role="status">{script && has(script) ? "That script already has a video, so it opens that one." : "A card with this title is already waiting for footage, so it opens that one."}{isArchived(twin) ? " It is archived, and this puts it back in Projects." : ""}{(way === "podcast" || way === "commercial") && (twin.projectType || typeOf(twin) !== "video") && typeOf(twin) !== way ? way === "commercial" && brand && brand.id !== "aob" ? ` It is a ${typeName(typeOf(twin)).toLowerCase()} now, and this makes it a commercial for ${brand.name}.` : ` It stays a ${typeName(typeOf(twin)).toLowerCase()}. You can change its type under Organize in Projects.` : ""}</p> : null;
  const was = twin && madeFor(twin), swap = way === "commercial" && brand && was && was !== brand.id ? <p className="meta" role="status">That one was made for {list.find(x => x.id === was)?.name || "another client"}. This makes it {brand.name}'s, and these answers replace the ones it has.</p> : null;
  const rows = way === "script" || way === "scenes" ? scripts.filter(s => hit(s.title, s.topic, s.hook)).map(s => row(s.id, s.title, s))
    : way === "idea" ? (data?.ideas || []).filter(i => i.scriptId && hit(i.text, i.link)).sort(newest).flatMap(i => { const s = scripts.find(x => x.id === String(i.scriptId)); return s ? [row(i.id, i.text || i.link, s)] : []; }) : [];
  const waiting = (data?.ideas || []).filter(i => i.status !== "done" && !i.scriptId).length;

  return <dialog ref={box} className="make-sheet sp" aria-labelledby="sp-h" onClose={onClose} onClick={e => { if (e.target === box.current && !busy && !typed(box.current)) close(); }}>
    <div className="make-in">
      <header>{way && !onScenes ? <button className="icon-btn" aria-label="Back" disabled={busy} onClick={() => go("")}><Icon n="left" /></button> : null}
        <h2 id="sp-h" ref={head} tabIndex={-1}>{TITLE[way]}</h2><button className="icon-btn" aria-label="Close" onClick={close}><Icon n="close" /></button></header>
      {!way ? <div className="make-grid">
        <button onClick={() => go("idea")}><Icon n="idea" /><b>Idea</b><small>Don writes the script</small></button>
        <button onClick={() => go("script")}><Icon n="script" /><b>Script</b><small>Pick one or write one</small></button>
        <button onClick={leave(() => onUpload("clip"))}><Icon n="upload" /><b>Footage</b><small>Upload your clips</small></button>
        <button onClick={() => go("song")}><Icon n="music" /><b>Song</b><small>A music video</small></button>
        <button onClick={() => go("reference")}><Icon n="copy" /><b>Reference</b><small>A link or a note</small></button>
        <button onClick={() => go("podcast")}><Icon n="mic" /><b>Podcast</b><small>Guests and topics</small></button>
        <button onClick={() => go("commercial")}><Icon n="marker" /><b>Commercial</b><small>Offer and call to action</small></button>
      </div> : null}

      {way === "idea" ? <form className="sp-form" onSubmit={e => { e.preventDefault(); void sendIdea(); }}>
        <label className="field">The idea<textarea rows={3} maxLength={600} value={text} placeholder="What do you want to say?" onChange={e => setText(e.target.value)} /></label>
        <label className="field">Link, if there is one<input inputMode="url" maxLength={300} value={link} placeholder="https://" autoComplete="off" onChange={e => setLink(e.target.value)} /></label>
        <button className="btn" disabled={busy || (!text.trim() && !link.trim())}>Send to Don</button>
      </form> : null}
      {way === "script" ? <button className="btn" disabled={busy} onClick={leave(onScript)}>Write a new script</button> : null}
      {way === "song" ? <>
        <button className="btn" disabled={busy} onClick={leave(() => onUpload("music"))}>Upload the clips and the song</button>
        <form className="sp-form" onSubmit={e => { e.preventDefault(); void begin(title.trim() || song.trim(), null, { songTitle: song.trim() }); }}>
          <p className="meta">Not filmed yet? Make the card now and upload later under the same title.</p>
          <label className="field">Song title<input maxLength={90} value={song} autoComplete="off" onChange={e => setSong(e.target.value)} /></label>
          <label className="field">Video title<input maxLength={90} value={title} placeholder={song || "The song title is used if this is empty"} autoComplete="off" onChange={e => setTitle(e.target.value)} /></label>
          {same}<button className="btn ghost" disabled={busy || !data || !song.trim()}>{busy ? "Saving…" : "Plan it first"}</button>
        </form></> : null}
      {way === "reference" ? <form className="sp-form" onSubmit={e => { e.preventDefault(); withReference(); }}>
        <label className="field">Link<input inputMode="url" maxLength={300} value={link} placeholder="https://" autoComplete="off" onChange={e => setLink(e.target.value)} /></label>
        <label className="field">What you like about it<textarea rows={2} maxLength={600} value={text} onChange={e => setText(e.target.value)} /></label>
        <label className="field">Script, if there is one<select value={sid} disabled={!data} onChange={e => setSid(e.target.value)}><option value="">No script</option>{scripts.map(s => <option key={s.id} value={s.id}>{String(s.title || "Untitled script").slice(0, 60)}</option>)}</select></label>
        <label className="field">Video title<input maxLength={90} value={title} placeholder={String(script?.title || "What is it about?")} autoComplete="off" onChange={e => setTitle(e.target.value)} /></label>
        <p className="meta">Kept on the project for you to look at. The Lab doesn't open the link.</p>
        {same}<button className="btn" disabled={busy || !data || (!title.trim() && !script) || (!link.trim() && !text.trim())}>{busy ? "Saving…" : twin ? "Add it and open" : "Start the project"}</button>
      </form> : null}
      {way === "podcast" || way === "commercial" ? <form className="sp-form" onSubmit={e => { e.preventDefault(); void begin(title.trim(), script, { type: way }); }}>
        <label className="field">Video title<input maxLength={90} value={title} placeholder="What is it about?" autoComplete="off" onChange={e => setTitle(e.target.value)} /></label>
        {way === "podcast" ? <>
          <label className="field">Guests<input maxLength={200} value={ans.guests || ""} placeholder="Leave empty if it's just you" autoComplete="off" onChange={type("guests")} /></label>
          <label className="field">Topics<textarea rows={3} maxLength={400} value={ans.topics || ""} onChange={type("topics")} /></label>
          <label className="field">How many clips you want<input inputMode="numeric" maxLength={2} value={ans.clips || ""} onChange={e => type("clips")({ target: { value: e.target.value.replace(/\D/g, "") } })} /></label>
          <p className="meta">The clip count is a request to the Editor. The AI Director still makes three versions of one video.</p></>
        : <>
          {brand ? <label className="field">Made for<select value={brand.id} onChange={e => pickClient(e.target.value)}>{list.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label> : null}
          <p className="meta" role="status">{brands === "bad" ? <span className="warn">Your brands didn't load, so a commercial can't start yet. <button type="button" className="link" onClick={() => setTries(n => n + 1)}>Try again</button></span> : !brand ? "Loading your brand…" : <>Filled in from {brand.name}, where it has them.{brand.disclaimers.trim() ? "" : " It has no disclaimers saved."} Add a client under Assets, Brand.{stayed.length ? ` You typed ${listed(stayed)}, so that stayed. Check it fits ${brand.name}.` : ""}</>}</p>
          <label className="field">Offer<textarea rows={2} maxLength={300} value={shown.offer || ""} onChange={type("offer")} /></label>
          <label className="field">Who it's for<input maxLength={300} value={shown.audience || ""} autoComplete="off" onChange={type("audience")} /></label>
          <label className="field">Call to action<input maxLength={200} value={shown.cta || ""} autoComplete="off" onChange={type("cta")} /></label>
          <label className="field">Disclaimers, one per line<textarea rows={3} value={shown.disclaimers || ""} onChange={type("disclaimers")} /></label></>}
        <label className="field">Script, if there is one<select value={sid} disabled={!data} onChange={e => setSid(e.target.value)}><option value="">No script</option>{scripts.map(s => <option key={s.id} value={s.id}>{String(s.title || "Untitled script").slice(0, 60)}</option>)}</select></label>
        <p className="meta">Your answers go on the project twice: under References for you, and as notes the Editor can read. The AI Director always gets the title and the script you pick when you upload.</p>
        {same}{swap}<button className="btn" disabled={busy || !data || !title.trim() || (way === "commercial" && !brand)}>{busy ? "Saving…" : twin ? "Add it and open" : "Start the project"}</button>
      </form> : null}
      {way === "scenes" ? <p className="meta">Pick a script to plan its shots scene by scene.</p> : null}
      {warn ? <p className="warn" role="alert">{warn}</p> : null}{say ? <p className="say" role="status">{say}</p> : null}
      {way ? wait : null}
      {data && (way === "script" || way === "idea" || way === "scenes") ? <>
        {way === "idea" && (rows.length || find) ? <h3>Ideas with a script</h3> : null}
        {rows.length > 6 || find ? <input type="search" className="sp-find" aria-label={way === "idea" ? "Find an idea" : "Find a script"} placeholder="Find" value={q} onChange={e => setQ(e.target.value)} /> : null}
        {rows.length ? <ul className="sp-list">{rows.slice(0, 30)}</ul> : find ? <p className="meta">Nothing matches that.</p> : way !== "idea" ? <p className="meta">No scripts yet.</p> : null}
        {rows.length > 30 ? <p className="meta">Showing 30 of {rows.length}. Search to find the rest.</p> : null}
        {way === "idea" && waiting ? <p className="meta">{waiting} {waiting === 1 ? "idea is" : "ideas are"} waiting for Don.</p> : null}
      </> : null}
    </div>
  </dialog>;
}
