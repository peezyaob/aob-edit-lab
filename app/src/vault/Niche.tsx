import { useEffect, useState, type FormEvent } from "react";
import { useKept } from "../room/parts";
import type { Lab } from "../room/Room";
import { makeOnce } from "./again";
import { changeRef, dropRef, keepHook, keepRef, loadRefs } from "./bank";
import { ENOUGH, guess, link, outlier, whole, type Ref } from "./hookKinds";

const n = (x: number) => x.toLocaleString("en-US");
/** Videos he wants to learn from. The numbers are the ones he typed: the Lab isn't connected to Instagram, so it never guesses them. */
export function Niche({ lab }: { lab: Lab }) {
  const [all, setAll] = useState<Ref[] | null>(null), [bad, setBad] = useState(false), [url, setUrl] = useKept("vault.ref.url"), [who, setWho] = useKept("vault.ref.who"), [hook, setHook] = useKept("vault.ref.hook"), [note, setNote] = useKept("vault.ref.note");
  const [nums, setNums] = useState({ views: "", usual: "", sample: "" }), [busy, setBusy] = useState(false), [wrong, setWrong] = useState("");
  const load = () => { setBad(false); return loadRefs().then(setAll, () => setBad(true)); };
  useEffect(() => { void load(); }, []);
  const fail = (what: string) => () => lab.tell(`That didn't ${what}. Try again.`);
  async function add(e: FormEvent) {
    e.preventDefault(); if (busy) return; setWrong("");
    if (!link(url)) return setWrong("Paste the full link, starting with https.");
    const odd = Object.values(nums).find(x => x.trim() && whole(x) === null); if (odd) return setWrong(`“${odd}” isn't a number the Lab can read. Try 12,500 or 12.5k.`);
    setBusy(true);
    try { const fresh = await keepRef({ url: link(url), who: who.trim(), hook: hook.trim(), note: note.trim(), views: whole(nums.views), usual: whole(nums.usual), sample: whole(nums.sample), seen: lab.today });
      setUrl(""); setWho(""); setHook(""); setNote(""); setNums({ views: "", usual: "", sample: "" }); await load(); lab.tell(fresh ? "Saved." : "You already saved that one."); } catch { fail("save")(); }
    setBusy(false);
  }
  const make = (r: Ref) => makeOnce(lab, r.id, r.post, r.hook || `Like ${r.who || "the one I saved"}`, `My own take on the idea in ${r.url}. ${r.note} Use the idea and the shape only, never their words, clips or story.`, id => changeRef(r.id, { post: id })).then(id => { if (id) location.hash = "edit/" + id; }, fail("start"));
  if (bad) return <div className="r-empty" role="alert"><p>Your research didn't load.</p><button className="gold" onClick={() => void load()}>Try again</button></div>;
  if (!all) return <p role="status">Loading</p>;
  return <section className="nr">
    <form className="nr-add" onSubmit={add}><div className="r-line"><input aria-label="Link to the video" type="url" inputMode="url" placeholder="Paste a video link" value={url} onChange={e => setUrl(e.target.value)} /><button className="gold" disabled={busy || !url.trim()}>Save</button></div>
      {url.trim() ? <div className="nr-more"><input aria-label="Account" placeholder="Account" maxLength={80} value={who} onChange={e => setWho(e.target.value)} /><input aria-label="First line" placeholder="Their first line" maxLength={300} value={hook} onChange={e => setHook(e.target.value)} />
        <input aria-label="Views" inputMode="decimal" placeholder="Views" value={nums.views} onChange={e => setNums({ ...nums, views: e.target.value })} /><input aria-label="Views they usually get" inputMode="decimal" placeholder="What they usually get" value={nums.usual} onChange={e => setNums({ ...nums, usual: e.target.value })} /><input aria-label="How many of their videos you checked" inputMode="numeric" placeholder="Videos you checked" value={nums.sample} onChange={e => setNums({ ...nums, sample: e.target.value })} />
        <input aria-label="Why it works" placeholder="Why you think it works" maxLength={600} value={note} onChange={e => setNote(e.target.value)} /></div> : null}
      {wrong ? <p role="alert">{wrong}</p> : null}</form>
    {all.length ? <ul className="hb-list">{all.map(r => { const o = outlier(r); return <li key={r.id}><p><b>{r.hook || r.who || "Saved video"}</b></p>
      <small>{[r.hook && r.who, r.views !== null ? `${n(r.views)} views` : "", o ? `${o.times.toFixed(1)} times their usual, over ${r.sample} videos` : r.views !== null ? `Check ${ENOUGH} of their videos to compare` : "", r.seen ? "seen " + r.seen : ""].filter(Boolean).join(", ")}</small>{o?.big ? <span className="tag">Stands out</span> : null}{r.note ? <p>{r.note}</p> : null}
      <div className="r-row"><a className="r-text" href={r.url} target="_blank" rel="noreferrer noopener">Watch it</a>{r.hook ? <button className="r-text" onClick={() => void keepHook({ text: r.hook, type: guess(r.hook), from: r.who }).then(f => lab.tell(f ? "Hook saved to your bank, to rewrite your way." : "You already have that hook."), fail("save"))}>Save the hook</button> : null}
        <button className="r-text" onClick={() => void dropRef(r).then(undo => { void load(); lab.tell("Deleted.", () => void undo().then(load, fail("come back"))); }, fail("delete"))}>Delete</button><button className="line-btn" onClick={() => void make(r)}>{lab.posts.some(p => p.id === r.post) ? "Open my version" : "Make my version"}</button></div></li>; })}</ul>
      : <p>Save videos that did better than that account usually does. Then make your own version.</p>}
  </section>;
}
