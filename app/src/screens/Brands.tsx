import { useEffect, useRef, useState } from "react";
import { activeBrand, brandRows, loadBrands, logos, removeBrand, restoreBrand, saveBrand, setActiveBrand, setLogo } from "../lib/brandStore";
import { COLORS, FONTS, applied, blank, changed, cleanHex, contrast, isBuiltIn, paletteOf, problems, type Brand, type ColorKey, type Taken } from "../lib/brands";
import { keepPicture, loadPic, plainError } from "../lib/designDraw";
import { newId } from "../lib/studioDocs";
import { Icon } from "./icons";
import "./design.css";

// Brand profiles: AOB Capital Group, Born Peezy and Peezy's clients. Saved in one Lab document
// (profile/brands); the logo and which brand is in use stay on this device.
// What was typed but not saved yet, and what it was typed over. Kept while the app is open.
const typed = new Map<string, { was: Brand; now: Brand }>();
const odd = (e: unknown) => e instanceof Error && e.message.startsWith("The saved brands") ? e.message : "";
const same = (a: Brand, b: Brand) => !Object.keys(changed(a, b)).length;

export function Brands() {
  const [list, setList] = useState<Brand[] | null>(null), [kept, setKept] = useState<string[]>([]), [err, setErr] = useState(""), [say, setSay] = useState(""), [on, setOn] = useState(activeBrand), [open, setOpen] = useState(""), [gone, setGone] = useState<{ name: string; taken: Taken } | null>(null);
  const load = () => { setErr(""); Promise.all([loadBrands(), brandRows()]).then(([l, ids]) => { setKept(ids); setList(l); }, e => setErr(odd(e) || "Your brands didn't load. Check your connection and try again.")); };
  useEffect(load, []);
  useEffect(() => { if (!gone) return; const t = setTimeout(() => setGone(null), 30000); return () => clearTimeout(t); }, [gone]);
  const fresh = [...typed.values()].map(x => x.now).filter(b => list && !list.some(x => x.id === b.id)), all = [...(list || []), ...fresh];
  const use = (b: Brand) => { const kept = setActiveBrand(b.id); setOn(b.id); setSay(kept ? `New designs on this device use ${b.name || "this brand"}.` : "This browser can't remember that choice."); };
  const add = () => { const id = "brand-" + newId().slice(0, 10); typed.set(id, { was: blank(id), now: blank(id) }); setOpen(id); setSay(""); };
  const back = async () => { const b = gone; if (!b) return; try { setList(await restoreBrand(b.taken)); setGone(null); setSay(`${b.name} is back.`); } catch { setSay("That did not save. Check your connection and tap Undo again."); } };
  return <section className="brands"><h2>Brands</h2>
    <p className="meta">Who each design is for. Pick one to use on this device. Its colors, fonts, logo and handle go into new designs.</p>
    {err ? <div className="say" role="alert"><p>{err}</p><button className="btn ghost" onClick={load}>Try again</button></div> : null}
    {say || gone ? <p className="say undo-row" role="status"><span>{gone ? `${gone.name} was removed.` : say}{gone && say.startsWith("That did not") ? " " + say : ""}</span>{gone ? <button className="btn ghost" onClick={() => void back()}>Undo</button> : null}</p> : null}
    {!list ? err ? null : <div className="skel" aria-label="Loading"><i /><i /></div> : <>
      <ul className="brand-list">{all.map(b => <li key={b.id} className={on === b.id ? "on" : ""}>
        <div className="brand-row"><button className="brand-open" aria-expanded={open === b.id} onClick={() => setOpen(open === b.id ? "" : b.id)}>
          <span className="brand-dots" aria-hidden="true">{COLORS.map(([k]) => <i key={k} style={{ background: cleanHex(b.colors[k]) || "transparent" }} />)}</span>
          <span><b>{b.name || "New brand"}</b><small>{b.handle || (typed.has(b.id) && !list.includes(b) ? "Not saved yet" : "Tap to fill in")}</small></span></button>
          <button className={"chip" + (on === b.id ? " on" : "")} aria-pressed={on === b.id} disabled={!list.includes(b)} onClick={() => use(b)}>{on === b.id ? "In use" : "Use"}</button></div>
        {open === b.id ? <Form key={b.id} saved={b} isNew={!list.includes(b)} kept={kept.includes(b.id)} done={(l, m) => { setKept(k => [...k, b.id]); setList(l); setSay(m); }} removed={(l, taken) => { setList(l); setOpen(""); setGone(taken && { name: b.name, taken }); setSay(taken ? "" : `${b.name} was already removed.`); if (on === b.id) { setActiveBrand("aob"); setOn("aob"); } }} drop={() => { typed.delete(b.id); setOpen(""); setSay(""); }} /> : null}
      </li>)}</ul>
      <button className="btn ghost wide" onClick={add}><Icon n="plus" size={20} />Add a client brand</button></>}
  </section>;
}

function Form({ saved, isNew, kept, done, removed, drop }: { saved: Brand; isNew: boolean; /** Has a row in the Lab. */ kept: boolean; done: (l: Brand[], m: string) => void; removed: (l: Brand[], taken: Taken | null) => void; drop: () => void }) {
  const [b, setB] = useState(() => typed.get(saved.id)?.now || saved), [busy, setBusy] = useState(false), [bad, setBad] = useState(""), [arm, setArm] = useState(false);
  const base = useRef(typed.get(saved.id)?.was || saved), dirty = isNew || !kept || !same(base.current, b), title = (k: string) => `${saved.id}-${k}`;
  const set = (p: Partial<Brand>) => { const n = { ...b, ...p }; setB(n); if (!isNew && same(base.current, n)) typed.delete(b.id); else typed.set(b.id, { was: base.current, now: n }); setBad(""); };
  async function save() {
    const wrong = problems(b); if (wrong.length) { setBad(wrong.join(" ")); return; } if (busy) return; setBusy(true); setBad("");
    const clean: Brand = { ...b, name: b.name.trim(), handle: b.handle.trim() && !/^[@#]|\s|\./.test(b.handle.trim()) ? "@" + b.handle.trim() : b.handle.trim(), colors: Object.fromEntries(COLORS.map(([k]) => [k, cleanHex(b.colors[k]) || ""])) };
    try { const l = await saveBrand(clean, changed(base.current, clean)); const now = l.find(x => x.id === b.id) || clean, later = typed.get(b.id)?.now; base.current = now; typed.delete(b.id);
      // Words typed while the save was on its way stay, and still need saving.
      const more = later && later !== b ? applied(now, changed(b, later)) : now; if (!same(now, more)) typed.set(b.id, { was: now, now: more }); setB(more); done(l, `Saved ${now.name}.${more === now ? "" : " You typed more since then, so save again."}`); }
    catch (e) { setBad(odd(e) || "That did not save. What you typed is still here. Check your connection and tap Save again."); }
    setBusy(false);
  }
  async function remove() {
    if (!arm) { setArm(true); return; } setArm(false); setBusy(true);
    try { const { list, taken } = await removeBrand(b.id); typed.delete(b.id); removed(list, taken); } catch { setBad("That did not work. Check your connection and try again."); setBusy(false); }
  }
  const p = paletteOf(b), bare = !Object.values(b.colors).some(Boolean), read = contrast(p.text, p.bg);
  const area = (k: "tone" | "use" | "avoid" | "audience" | "cta" | "disclaimers", label: string, hint: string, rows = 2) => <label>{label}<textarea rows={rows} maxLength={1200} value={b[k]} placeholder={hint} onChange={e => set({ [k]: e.target.value })} /></label>;
  return <div className="brand-form stack">
    <label>Name<input maxLength={60} value={b.name} onChange={e => set({ name: e.target.value })} /></label>
    <label>Handle<input maxLength={60} value={b.handle} placeholder="@name" autoCapitalize="none" autoCorrect="off" onChange={e => set({ handle: e.target.value })} /></label>
    <fieldset><legend>Colors</legend><div className="brand-colors">{COLORS.map(([k, name]) => <div key={k}><input type="color" aria-label={name + " color"} value={cleanHex(b.colors[k]) || p[k]} onChange={e => set({ colors: { ...b.colors, [k]: e.target.value.toUpperCase() } })} />
      <label htmlFor={title(k)}>{name}</label><input id={title(k)} value={b.colors[k] || ""} maxLength={7} placeholder="Not set" autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={e => set({ colors: { ...b.colors, [k as ColorKey]: e.target.value } })} /></div>)}</div>
      <p className={"meta" + (!bare && read < 4.5 ? " warn" : "")}>{bare ? "No colors yet, so designs start in black and white." : read < 4.5 ? `Words on the background are hard to read (${read.toFixed(1)} to 1, small words need 4.5).` : `Words on the background are easy to read (${read.toFixed(1)} to 1).`}</p></fieldset>
    <div className="duo">{(["title", "body"] as const).map(k => <label key={k}>{k === "title" ? "Headline font" : "Body font"}<select value={b.fonts[k] || ""} onChange={e => set({ fonts: { ...b.fonts, [k]: (e.target.value || undefined) as Brand["fonts"]["title"] } })}><option value="">Not set</option>{FONTS.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>)}</div>
    <Logo brand={b.id} name={b.name || "this brand"} />
    {area("tone", "Tone", "How this brand talks")}{area("use", "Words to use", "Separate them with commas")}{area("avoid", "Words to avoid", "Separate them with commas")}
    {area("audience", "Audience", "Who this is for")}{area("cta", "Usual call to action", "What you ask people to do")}{area("disclaimers", "Required disclaimers", "One per line, word for word")}
    <p className="meta">Everything here but the logo is saved to the Lab, so your other devices see it too. Designs warn you about words to avoid and missing disclaimers.</p>
    {!isNew && !kept ? <p className="meta">Not saved to the Lab yet. Tap Save so the AI team can read these words too.</p> : null}
    {bad ? <p className="say bad" role="alert">{bad}</p> : null}
    <div className="duo"><button className="btn" disabled={busy || !dirty} onClick={() => void save()}>{busy ? "Saving…" : dirty ? "Save" : "Saved"}</button>
      {isNew ? <button className="btn ghost" onClick={drop}>Cancel</button> : isBuiltIn(b.id) ? null : <button className="btn ghost" disabled={busy} onClick={() => void remove()}>{arm ? "Tap again to remove" : "Remove"}</button>}</div>
  </div>;
}

function Logo({ brand, name }: { brand: string; name: string }) {
  const [id, setId] = useState(() => logos()[brand] || ""), [src, setSrc] = useState(""), [say, setSay] = useState(""), box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let live = true; setSrc(""); if (!id) return;
    void loadPic(id).then(p => { if (!live) return; if (!p) { setSay("The logo is no longer on this device. Add it again."); return; }
      const c = document.createElement("canvas"), k = Math.min(1, 320 / Math.max(p.naturalWidth, p.naturalHeight)); c.width = Math.max(1, p.naturalWidth * k); c.height = Math.max(1, p.naturalHeight * k); c.getContext("2d")!.drawImage(p, 0, 0, c.width, c.height); setSrc(c.toDataURL()); }).catch(e => { if (live) setSay(plainError(e)); });
    return () => { live = false; };
  }, [id]);
  const pick = async (f?: File) => { if (!f) return; setSay(""); try { const { asset } = await keepPicture(f); setLogo(brand, asset.id); setId(asset.id); } catch (e) { setSay(plainError(e)); } };
  return <div className="brand-logo"><span className="brand-logo-pic">{src ? <img src={src} alt={`Logo for ${name}`} /> : <Icon n="image" />}</span>
    <div><b>Logo</b><p className="meta">Stays on this device and is not backed up. Add it again on your other devices.</p>
      <div className="st-row"><button className="btn ghost" onClick={() => box.current?.click()}>{id ? "Change" : "Add a logo"}</button>{id ? <button className="btn ghost" onClick={() => { try { setLogo(brand, null); setId(""); setSay(""); } catch (e) { setSay(plainError(e)); } }}>Take off</button> : null}</div>
      {say ? <p className="warn" role="alert">{say}</p> : null}</div>
    <input ref={box} type="file" hidden accept="image/*" aria-label={`Logo file for ${name}`} onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; void pick(f); }} /></div>;
}
