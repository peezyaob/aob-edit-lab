import { useEffect, useRef, useState, type FormEvent } from "react";
import { isDay, near } from "./dates";
import { clock, modeOf, QUICK, startIn, type ModeId } from "./modes";
import { comingUp, NEXT, STAGE_SAYS, STAGES, waiting, type Ask, type Post } from "./posts";
import { Icon, ModeKeys, NewIdea, Stage, Still, useKept } from "./parts";
import type { Lab } from "./Room";

export function Edit({ lab, id }: { lab: Lab; id: string }) {
  const post = lab.posts.find(p => p.id === id);
  return post ? <Desk lab={lab} post={post} /> : <Pick lab={lab} missing={!!id} />;
}

function Pick({ lab, missing }: { lab: Lab; missing: boolean }) {
  const [mode, setMode] = useState<ModeId>("cinematic"), all = [...comingUp(lab.posts), ...waiting(lab.posts), ...lab.posts.filter(p => p.stage === "posted")];
  return <div className="house choose"><h1>{missing ? "That video isn't here anymore" : "Pick a video"}</h1>
    <NewIdea lab={lab} mode={mode} setMode={setMode} button="Start" done={p => { location.hash = "edit/" + p.id; }} />
    <ul className="reel">{all.map(p => <li key={p.id}><a href={"#edit/" + p.id}><span className="frame"><Still mode={p.mode} /></span><span><b>{p.title}</b><small>{modeOf(p.mode).name}, {STAGE_SAYS[p.stage]}{p.postDate ? `, ${near(p.postDate, lab.today)}` : ""}</small></span></a></li>)}</ul></div>;
}

function Desk({ lab, post }: { lab: Lab; post: Post }) {
  const mode = modeOf(post.mode), [partId, setPart] = useState(mode.parts[0].id), part = mode.parts.find(p => p.id === partId) || mode.parts[0];
  const [say, setSay] = useKept("room.note." + post.id), [title, setTitle] = useState(post.title), [sure, setSure] = useState(false);
  const [file, setFile] = useState<{ url: string; name: string } | null>(null), [length, setLength] = useState(0), [unplayable, setUnplayable] = useState(false), video = useRef<HTMLVideoElement>(null);
  useEffect(() => () => { if (file) URL.revokeObjectURL(file.url); }, [file]);
  useEffect(() => setTitle(post.title), [post.title]);
  const step = NEXT[post.stage], back = STAGES[STAGES.indexOf(post.stage) - 1], mine = post.asks.filter(a => a.mode === post.mode), here = mine.filter(a => a.part === part.id);
  const same = (a: Ask, text: string) => a.mode === mode.id && a.part === part.id && a.text === text;
  const drop = (gone: Ask) => lab.change(post.id, now => ({ asks: now.asks.filter(a => !(a.mode === gone.mode && a.part === gone.part && a.text === gone.text)) }));
  const add = (text: string) => lab.change(post.id, now => now.asks.some(a => same(a, text)) ? {} : { asks: [...now.asks, { mode: mode.id, part: part.id, text, at: new Date().toISOString() }] });
  async function note(e: FormEvent) { e.preventDefault(); const t = say.trim(); if (!t) return lab.tell("Type the change first."); if (await add(t)) setSay(""); }
  function open(id: string) { setPart(id); const v = video.current, p = mode.parts.find(x => x.id === id)!; if (v && length) v.currentTime = startIn(mode, p, length); }
  async function rename() { const t = title.trim(); if (!t) return setTitle(post.title); if (t !== post.title && !await lab.change(post.id, () => ({ title: t }), "Renamed.")) setTitle(t); }
  const total = length || mode.length;
  return <div className="desk">
    <h1 data-title={title}><textarea aria-label="Title" rows={1} value={title} maxLength={200} onChange={e => setTitle(e.target.value.replace(/\n/g, " "))} onBlur={() => void rename()} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }} /></h1>
    <div className="screen">
      <ModeKeys value={post.mode} pick={m => { if (m !== post.mode) void lab.change(post.id, () => ({ mode: m })).then(ok => { if (ok) setPart(modeOf(m).parts[0].id); }); }} />
      <Stage className="cut">{file && !unplayable ? <video ref={video} src={file.url} controls playsInline onLoadedMetadata={e => setLength(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)} onError={() => setUnplayable(true)} />
        : <div className="poster"><Still mode={post.mode} /><div><h2>{part.name}</h2><p>{part.what}</p></div></div>}</Stage>
      <div className="watch"><label className="line-btn">{file ? "Watch another video" : "Watch a video from this device"}<input type="file" accept="video/*" onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; if (f) { setLength(0); setUnplayable(false); setFile({ url: URL.createObjectURL(f), name: f.name }); } }} /></label>
        <p role="status">{unplayable ? "This browser can't play that video. Try an .mp4." : file ? `${file.name}. It stays on this device.` : "It plays here only. Nothing uploads."}</p></div>
      <p className="locked"><Icon name="lock" />{mode.name} order, locked. {length ? clock(length) + " long." : "About " + clock(mode.length) + "."}</p>
      <ol className="parts">{mode.parts.map((p, i) => <li key={p.id} style={{ flexGrow: (mode.parts[i + 1]?.at ?? mode.length) - p.at }}>
        <button aria-pressed={p.id === part.id} onClick={() => open(p.id)}><b>{p.name}</b><span>{clock(startIn(mode, p, total))}</span><small>{p.what}</small>{mine.some(a => a.part === p.id) ? <em>{mine.filter(a => a.part === p.id).length} to change</em> : null}</button></li>)}</ol>
    </div>
    <aside>
      <p className="now">Now: {STAGE_SAYS[post.stage]}{back ? <button className="text" onClick={() => void lab.change(post.id, () => ({ stage: back }), `Back to ${STAGE_SAYS[back]}.`)}>Back a step</button> : null}</p>
      {step ? <button className="gold big" onClick={() => void lab.change(post.id, now => now.stage === post.stage ? { stage: step.to } : {}, `${post.title} is now ${STAGE_SAYS[step.to]}.`)}>{step.label}</button> : null}
      <PostDate lab={lab} post={post} />
      <section><h2>Change {part.name.toLowerCase()}</h2><p>Everything else stays the same.</p>
        <div className="quick">{QUICK.map(q => { const a = here.find(x => x.text === q); return <button key={q} aria-pressed={!!a} onClick={() => void (a ? drop(a) : add(q))}>{q}</button>; })}</div>
        <form className="idea" onSubmit={note}><label htmlFor="note">Or say it your way</label><div className="line"><input id="note" value={say} maxLength={400} placeholder="Hold on my face longer" onChange={e => setSay(e.target.value)} /><button className="line-btn">Add</button></div></form>
        <div className="asks">{mine.length ? <><h3>Your changes</h3><ul>{mode.parts.flatMap(p => mine.filter(a => a.part === p.id).map(a => <li key={p.id + a.text}><span><b>{p.name}</b> {a.text}</span><button aria-label={`Remove: ${p.name}, ${a.text}`} onClick={() => void drop(a)}>Remove</button></li>))}</ul></> : null}
          <p>{mine.length ? "Saved with this video. " : ""}The Director isn't connected to the new Lab yet, so it won't recut from these.</p></div></section>
      <button className="text danger" onBlur={() => setSure(false)} onClick={() => sure ? void lab.remove(post) : setSure(true)}>{sure ? "Tap again to delete" : "Delete this video"}</button>
    </aside>
  </div>;
}

/** Typing a date passes through half-typed ones, so it saves a moment after the last change, or on leaving. */
function PostDate({ lab, post }: { lab: Lab; post: Post }) {
  const [date, setDate] = useState(post.postDate), wait = useRef<ReturnType<typeof setTimeout>>(undefined), save = useRef<(() => void) | null>(null);
  useEffect(() => { if (!save.current) setDate(post.postDate); }, [post.postDate]);
  useEffect(() => () => { clearTimeout(wait.current); save.current?.(); }, []);
  function change(d: string) {
    setDate(d); clearTimeout(wait.current); save.current = null;
    if ((d && !isDay(d)) || d === post.postDate) return;
    save.current = () => { save.current = null; void lab.change(post.id, () => ({ postDate: d }), d ? "Date saved." : "Back with your ideas, no date.").then(ok => { if (!ok) setDate(post.postDate); }); };
    wait.current = setTimeout(() => save.current?.(), 700);
  }
  return <label className="date">Post date<input type="date" value={date} onChange={e => change(e.target.value)} onBlur={() => { clearTimeout(wait.current); save.current?.(); if (date && !isDay(date)) setDate(post.postDate); }} /></label>;
}
