import { ColorInspector } from "./ColorInspector";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { grabFrames } from "../lib/upload";
import { SaveVideo } from "../screens/SaveVideo";
import type { Cut } from "./clips";
import { writeKit } from "./director";
import { drawCover, drawFreebie, fileName, handOver } from "./draw";
import { cleanTags, cleanWord, type Kit, type KitPart, type Work } from "./modes";
import { dayFor } from "./pillars";
import { rework, workOf, type Post } from "./posts";
import { Stage, Words } from "./parts";
import { askLine, dayName, fullText, needs, wordMissing, type Tab } from "./ready";
import type { Lab } from "./Room";
import { Debrief, Slides, Trial } from "../vault/Kit";

const TABS: [Tab, string][] = [["caption", "Caption"], ["cover", "Cover"], ["freebie", "Freebie"], ["slides", "Carousel"], ["trial", "Test"], ["post", "Post it"]];
type Props = { lab: Lab; post: Post; w: Work; cut: Cut; fresh: () => Promise<string>; date: ReactNode; posted: ReactNode; /** The Reels still waiting in a yap. */ more?: ReactNode };

/** After he approves a cut: the caption, the cover and the freebie, then what is left before it goes out. The Lab never posts it. */
export function Ready({ lab, post, w, cut, fresh, date, posted, more }: Props) {
  // A yap has one cut, so there is no other opening to test against it.
  const out = post.stage === "posted", mine = post.mode === "yap" ? TABS.filter(t => t[0] !== "trial") : TABS, tabs: [Tab, string][] = out ? [["results", "Results"], ...mine.filter(t => t[0] !== "post"), ["post", "Posted"]] : mine, kit = w.kit, [tab, setTab] = useState<Tab>(out ? "results" : "caption"), [busy, setBusy] = useState<KitPart | "">(""), [wrong, setWrong] = useState(""), working = useRef(false), [stills, setStills] = useState<Blob[] | null>(null), n = tabs.findIndex(t => t[0] === tab);
  /** Changes only what is given, on the newest saved copy. */
  const set = (how: (k: Kit) => Partial<Kit>, done?: string) => lab.change(post.id, now => { const k = now.mode === post.mode && workOf(now).kit; return k ? rework(now, () => ({ kit: { ...k, ...how(k) } })) : {}; }, done);
  async function write(part: KitPart) {
    if (working.current) return; working.current = true; setBusy(part); setWrong("");
    try {
      const made = await writeKit(post.id, part);
      await lab.change(post.id, now => { if (now.mode !== post.mode) return {}; const k = workOf(now).kit;
        return rework(now, () => ({ kit: !k || part === "all" ? made : part === "caption" ? { ...k, caption: made.caption, tags: made.tags } : { ...k, keyword: made.keyword, freebie: made.freebie, set: false } })); });
    } catch (e) { setWrong(e instanceof Error ? e.message : "That didn't work. Try again."); }
    working.current = false; setBusy("");
  }
  useEffect(() => { if (!kit && !wrong && post.stage === "approved") void write("all"); }, [kit]); // eslint-disable-line react-hooks/exhaustive-deps
  const blank: Kit = { caption: "", tags: [], cover: "", still: 0, keyword: "", freebie: null, set: false };
  const copy = (text: string) => void navigator.clipboard.writeText(text).then(() => lab.tell("Copied."), () => lab.tell("This browser wouldn't copy it. Press and hold the words instead."));
  const left = needs(kit, post.postDate), free = dayFor(lab.posts, lab.pillars, post, lab.today);
  const again = (part: KitPart, label: string) => <button className="r-text" disabled={!!busy} onClick={() => void write(part)}>{busy === part ? "Writing" : label}</button>;
  return <div className="bench watching ready">
    <Stage className="r-cut"><video src={cut.url} controls playsInline preload="metadata" /></Stage>
    <section className="step" aria-busy={!!busy}><h2>{out ? "It's out" : "Get it ready"}</h2>
      {post.mode === "cinematic" && w.clips ? <ColorInspector key={cut.index+cut.at} postId={post.id} videoId={w.clips.id} cut={cut.index} at={cut.at} /> : null}
      <div className="pair r-parts" role="group" aria-label="What goes with it">{tabs.map(([id, name]) => <button key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>{name}</button>)}</div>
      {wrong ? <div className="paper" role="alert"><p>{wrong}</p>{kit ? null : <div className="r-row"><button className="line-btn" onClick={() => void write("all")}>Try again</button><button className="r-text" onClick={() => { setWrong(""); void lab.change(post.id, now => rework(now, w => w.kit ? {} : { kit: blank })); }}>Write it myself</button></div>}</div> : null}
      {tab === "results" ? <Debrief lab={lab} post={post} w={w} /> : tab === "slides" ? <Slides lab={lab} post={post} w={w} /> : tab === "trial" ? <Trial lab={lab} post={post} w={w} />
      : !kit ? busy ? <p className="r-wait" role="status">Writing your caption, cover and freebie</p> : wrong ? null : <button className="gold big" onClick={() => void write("all")}>Write it for me</button>
      : tab === "caption" ? <>
        <Words key={"cap" + kit.caption.length} id={post.id + ".kit.caption"} saved={kit.caption} name="Caption" hint="What goes under the video" rows={9} save={caption => set(() => ({ caption }))} lab={lab} />
        {wordMissing(kit) ? <button className="line-btn left" onClick={() => void set(k => ({ caption: [k.caption, askLine(k)].filter(Boolean).join("\n\n") }))}>Add "Comment {kit.keyword}"</button> : null}
        <Words id={post.id + ".kit.tags"} saved={kit.tags.map(t => "#" + t).join(" ")} name="Hashtags" hint="Hashtags, up to 5" rows={2} mic={false} save={t => set(() => ({ tags: cleanTags(t.split(/[\s,#]+/)) }))} lab={lab} />
        <div className="r-row"><button className="line-btn" onClick={() => copy(fullText(kit))}>Copy it</button>{again("caption", "Write it again")}</div></>
      : tab === "cover" ? <Cover lab={lab} post={post} kit={kit} set={set} url={cut.url} fresh={fresh} stills={stills} setStills={setStills} />
      : tab === "freebie" ? kit.freebie ? <Gift lab={lab} post={post} kit={kit} set={set} again={again("freebie", "Make another")} />
        : <><p>No freebie on this one. It has one ask already.</p><button className="line-btn left" disabled={!!busy} onClick={() => void write("freebie")}>{busy ? "Writing it" : "Make one"}</button></>
      : <><div className="needs" role="status">{left.length ? <ul>{left.map(x => <li key={x.text}><span>{x.text}</span>{x.tab !== "post" ? <button className="r-text" onClick={() => setTab(x.tab)}>{x.soft ? "Look" : "Fix"}</button> : <button className="line-btn" onClick={() => void lab.change(post.id, () => ({ postDate: free }), `It posts ${dayName(free)}.`)}>{dayName(free)}</button>}</li>)}</ul> : <p className="r-now">Ready to post.</p>}</div>
        <div className="r-row"><SaveVideo url={cut.url} title={post.title} version="" className="line-btn save" label="Save the video" fresh={fresh} /><button className="line-btn" onClick={() => setTab("cover")}>Get the cover</button><button className="line-btn" onClick={() => copy(fullText(kit))}>Copy the caption</button></div>
        <p>The Lab doesn't post for you yet.</p>{date}{posted}{more}</>}
      {kit && !out && tab !== "post" ? <div className="r-row end"><button className="gold" onClick={() => setTab(tabs[n + 1][0])}>Next</button></div> : null}
    </section></div>;
}

type Part = { lab: Lab; post: Post; kit: Kit; set: (how: (k: Kit) => Partial<Kit>, done?: string) => Promise<boolean> };
/** Eight pictures from his video, the first one already chosen, and the title on top. */
function Cover({ lab, post, kit, set, url, fresh, stills, setStills }: Part & { url: string; fresh: () => Promise<string>; stills: Blob[] | null; setStills: (b: Blob[]) => void }) {
  const [bad, setBad] = useState(false), [small, setSmall] = useState<string[]>([]), [made, setMade] = useState<{ blob: Blob; url: string } | null>(null), pick = stills ? Math.min(kit.still, stills.length - 1) : 0;
  useEffect(() => { if (stills || bad) return; let on = true; grabFrames(url, 8, 1920).catch(async () => grabFrames(await fresh(), 8, 1920)).then(r => { if (on) setStills(r.frames); }, () => { if (on) setBad(true); }); return () => { on = false; }; }, [stills, bad]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const l = (stills || []).map(b => URL.createObjectURL(b)); setSmall(l); return () => l.forEach(u => URL.revokeObjectURL(u)); }, [stills]);
  useEffect(() => { if (!stills) return; let on = true, u = ""; drawCover(stills[pick], kit.cover).then(blob => { if (on) setMade({ blob, url: u = URL.createObjectURL(blob) }); }, () => { if (on) setBad(true); }); return () => { on = false; if (u) setTimeout(() => URL.revokeObjectURL(u), 1000); }; }, [stills, pick, kit.cover]);
  if (bad) return <div className="paper" role="alert"><p>The pictures from your video didn't load.</p><button className="line-btn" onClick={() => setBad(false)}>Try again</button></div>;
  if (!stills) return <p className="r-wait" role="status">Getting pictures from your video</p>;
  return <>
    <Words id={post.id + ".kit.cover"} saved={kit.cover} name="Cover title" hint="Title on the cover" rows={1} save={t => set(() => ({ cover: t.replace(/\s+/g, " ").slice(0, 60) }))} lab={lab} />
    <div className="r-cover">{made ? <img src={made.url} alt={"Cover: " + kit.cover} /> : <span />}
    <div className="stills" role="radiogroup" aria-label="Picture">{small.map((u, i) => <button key={u} role="radio" aria-checked={i === pick} aria-label={`Picture ${i + 1}`} onClick={() => void set(() => ({ still: i }))}><img src={u} alt="" /></button>)}</div></div>
    <button className="line-btn left" disabled={!made} onClick={() => made && void handOver(made.blob, fileName(post.title, "cover.jpg"))}>Save the cover</button></>;
}

function Gift({ lab, post, kit, set, again }: Part & { again: ReactNode }) {
  const f = kit.freebie!, [pdf, setPdf] = useState<Blob | null>(null), words = JSON.stringify(f), list = f.items.join("\n");
  useEffect(() => { let on = true; setPdf(null); drawFreebie(f).then(b => { if (on) setPdf(b); }, () => undefined); return () => { on = false; }; }, [words]); // eslint-disable-line react-hooks/exhaustive-deps
  const change = (p: Partial<typeof f>) => set(k => k.freebie ? { freebie: { ...k.freebie, ...p } } : {});
  return <><p className="keyword">People comment <b>{kit.keyword || "a word"}</b> and get this.</p>
    <Words id={post.id + ".kit.word"} saved={kit.keyword} name="Word to comment" hint="One easy word" rows={1} mic={false} save={t => set(() => ({ keyword: cleanWord(t), set: false }))} lab={lab} />
    <Words id={post.id + ".kit.gift"} saved={f.title} name="Freebie title" rows={1} mic={false} save={t => t ? change({ title: t.slice(0, 80) }) : Promise.resolve(false)} lab={lab} />
    <Words key={list.length} id={post.id + ".kit.items"} saved={list} name="Checklist, one thing a line" rows={Math.min(14, f.items.length * 2)} mic={false} save={t => { const items = t.split("\n").map(x => x.trim().slice(0, 300)).filter(Boolean).slice(0, 12); return items.length ? change({ items }) : Promise.resolve(false); }} lab={lab} />
    <div className="r-row"><button className="line-btn" disabled={!pdf} onClick={() => pdf && void handOver(pdf, fileName(f.title, "freebie.pdf"))}>Save the freebie</button>{again}<button className="r-text" onClick={() => void set(() => ({ freebie: null, keyword: "", set: false }))}>No freebie</button></div>
    <label className="tick"><input type="checkbox" checked={kit.set} onChange={e => { const on = e.target.checked; void set(() => ({ set: on })); }} />{kit.keyword || "The word"} is set up to send it</label>
    {kit.set ? null : <p>The Lab can't send it yet. Set the word up wherever your comments get answered.</p>}</>;
}
