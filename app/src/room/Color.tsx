import { useEffect, useRef, useState } from "react";
import { grabFrames } from "../lib/upload";
import { blankGrade, cubeText, design, faded, GRADE_CONTROLS, looksLog, madeForLog, manualGrade, measure, mix, paint, readCube, type GradeSettings, type Side, type Table } from "./color";
import { openLink } from "./director";
import { fileName, handOver } from "./draw";
import { changeLook, dropLook, keepLook, loadLooks, setCamera, setConversion, tableOf, type Camera, type OwnLook } from "./looks";
import type { Lab } from "./Room";

export const DJI = "https://www.dji.com/downloads/softwares/osmo-pocket-3-dlog-to-rec709";
/** Something being made: not saved until he taps Keep. The slider is `part`. */
type Draft = { from: "mix" | "copy"; name: string; part: number; make: (part: number) => Side; ends: [string, string]; mixed: string }
  | { from: "manual"; name: string; part: number; settings: GradeSettings; base?: Side; baseName?: string };
const draftSide = (d: Draft): Side => d.from === "manual" ? manualGrade(d.settings, d.part, d.base) : d.make(d.part);
type Picture = { px: ImageData; log: boolean; own: boolean };
/** A color chart drawn here, for before he adds his own picture: skin tones, sky, leaves and greys. */
function chart(): ImageData {
  const c = document.createElement("canvas"); c.width = 480; c.height = 300; const x = c.getContext("2d", { willReadFrequently: true })!, ink = ["#F0C9A8", "#C68A5E", "#8D5637", "#4A2A1C", "#6FA3D0", "#2C5C8A", "#7D9B4E", "#36532A", "#C23B32", "#E2B33C", "#7A3F8C", "#D9D3C8"];
  ink.forEach((k, i) => { x.fillStyle = k; x.fillRect(i % 4 * 120, Math.floor(i / 4) * 80, 120, 80); });
  const g = x.createLinearGradient(0, 0, 480, 0); g.addColorStop(0, "#000"); g.addColorStop(1, "#fff"); x.fillStyle = g; x.fillRect(0, 240, 480, 60); return x.getImageData(0, 0, 480, 300);
}
let shown: Picture | null = null; // his own picture stays while he moves around the Lab

async function pixels(from: Blob | string, most: number): Promise<ImageData> {
  const url = typeof from === "string" ? from : URL.createObjectURL(from), i = new Image();
  try {
    await new Promise((ok, no) => { i.onload = ok; i.onerror = () => no(new Error("This browser can't open that picture. Try a JPG or a screenshot.")); i.src = url; });
    const k = Math.min(1, most / Math.max(i.naturalWidth, i.naturalHeight)), c = document.createElement("canvas"); c.width = Math.max(1, Math.round(i.naturalWidth * k)); c.height = Math.max(1, Math.round(i.naturalHeight * k));
    const x = c.getContext("2d", { willReadFrequently: true })!; x.drawImage(i, 0, 0, c.width, c.height); return x.getImageData(0, 0, c.width, c.height);
  } finally { if (typeof from !== "string") URL.revokeObjectURL(url); }
}
const picturesOf = async (f: File, n: number): Promise<Blob[]> => f.type.startsWith("image/") ? [f] : (await grabFrames(f, n)).frames;
const says = (e: unknown) => e instanceof Error ? e.message : "That didn't work. Try again.";

/** His own color: what he films in, the LUTs he drops in, mixes of them, and looks copied from a video. */
export function Color({ lab }: { lab: Lab }) {
  const [all, setAll] = useState<{ camera: Camera; looks: OwnLook[] } | null>(null), [bad, setBad] = useState(false), [on, setOn] = useState(""), [draft, setDraft] = useState<Draft | null>(null), [picture, setPicture] = useState<Picture | null>(shown), [before, setBefore] = useState(false), [busy, setBusy] = useState(""), [wrong, setWrong] = useState(""), [link, setLink] = useState("");
  const load = () => { setBad(false); return loadLooks().then(setAll, () => setBad(true)); };
  useEffect(() => { void load(); if (!shown) setPicture(p => p || { px: chart(), log: false, own: false }); }, []);
  async function run(says0: string, f: () => Promise<void>) { if (busy) return; setBusy(says0); setWrong(""); try { await f(); } catch (e) { setWrong(says(e)); } setBusy(""); }
  if (bad) return <div role="alert"><p>Your looks didn't load.</p><button className="line-btn" onClick={() => void load()}>Try again</button></div>;
  if (!all) return <p role="status">Loading</p>;
  const { camera, looks } = all, look = looks.find(l => l.id === on), missing = camera.profile === "dlogm" && !camera.lut;

  const show = (files: File[]) => files[0] && run("Opening it", async () => { const px = await pixels((await picturesOf(files[0], 1))[0], 480); shown = { px, log: looksLog(px.data), own: true }; setPicture(shown); });
  const dji = (files: File[]) => files[0] && run("Adding it", async () => { const c = readCube(await files[0].text()); if ("error" in c) throw new Error("That isn't a LUT the Lab can read. It needs the file that ends in .cube."); await setConversion(files[0].name, c.table); await load(); lab.tell("Your D-Log M clips turn into normal color by themselves now."); });
  const add = (files: File[]) => files.length && run("Adding it", async () => {
    const kept: OwnLook[] = [], failed: string[] = [];
    for (const f of files) { const c = readCube(await f.text().catch(() => "")); if ("error" in c) { failed.push(f.name); continue; } const name = f.name.replace(/\.cube$/i, "").replace(/_+/g, " "); kept.push(await keepLook(name, "file", { table: c.table, log: madeForLog(c.table, name + " " + c.title) })); }
    await load(); if (kept.length) { setDraft(null); setOn(kept[0].id); lab.tell(kept.length === 1 ? `Added ${kept[0].name}.` : `Added ${kept.length} looks.`, () => void Promise.all(kept.map(dropLook)).then(load, () => lab.tell("That didn't undo. Try again."))); }
    if (failed.length) throw new Error(`The Lab can't read ${failed.join(", ")}. It needs 3D LUTs that end in .cube.`);
  });
  async function copy(clip: File) { setBusy("Reading the color"); const px = await Promise.all((await picturesOf(clip, 8)).map(b => pixels(b, 240))), t = design(measure(px.map(p => p.data))); setOn(""); setDraft({ from: "copy", name: "", part: 1, make: part => ({ table: faded(t, part), log: false }), ends: ["Light", "Full"], mixed: "" }); }
  const mixWith = (a: OwnLook, id: string) => run("Mixing", async () => { const b = looks.find(l => l.id === id)!, x = { table: await tableOf(a.id), log: a.log }, y = { table: await tableOf(b.id), log: b.log }; setDraft({ from: "mix", name: "", part: 0.5, make: part => mix(x, y, part), ends: [a.name, b.name], mixed: id }); });
  const createGrade = (base?: OwnLook) => run("Opening grade", async () => {
    const source = base ? { table: await tableOf(base.id), log: base.log } : undefined;
    setBefore(false); setOn(""); setDraft({ from: "manual", name: base ? (base.name + " variation").slice(0, 60) : "", part: 1, settings: blankGrade(), base: source, baseName: base?.name });
  });
  const keep = () => draft && run("Saving", async () => { const l = await keepLook(draft.name.trim() || (draft.from === "manual" ? "My custom grade" : draft.from === "mix" ? "My mix" : "Copied look"), draft.from, draftSide(draft)); await load(); setDraft(null); setLink(""); setBefore(false); setOn(l.id); lab.tell(`Kept ${l.name}. Pick it in the Look step of any Cinematic.`); });
  const drop = (l: OwnLook) => run("Deleting", async () => { const undo = await dropLook(l); setOn(""); await load(); lab.tell(`Deleted ${l.name}.`, () => void undo().then(load, () => lab.tell("That didn't come back. Try again."))); });

  return <div className="grade"><section className="view"><Preview picture={picture} camera={camera} look={draft ? null : look || null} draft={draft} before={before} fail={setWrong} />
      <div className="r-row"><Pick label={picture?.own ? "Change picture" : "Use my own clip"} accept="video/*,image/*" pick={show} /><button className="line-btn" aria-pressed={before} disabled={!look && !draft} onClick={() => setBefore(!before)}>{before ? "Show the look" : "Show without"}</button></div>
      {picture?.own ? <label className="r-preview-profile">Preview footage profile<select aria-label="Preview footage profile" value={picture.log ? "dlogm" : "normal"} onChange={e => { shown = { ...picture, log: e.target.value === "dlogm" }; setPicture(shown); }}><option value="dlogm">D-Log M</option><option value="normal">Normal / Rec.709</option></select><small>Adjust if the automatic preview guess is wrong. This does not change the video's render profile.</small></label> : null}</section>
    <section aria-busy={!!busy}>
      {busy ? <p role="status">{busy}</p> : null}{wrong ? <div className="paper" role="alert"><p>{wrong}</p></div> : null}
      {draft ? <div className="paper"><b>{draft.from === "manual" ? "Create your grade" : draft.from === "mix" ? "Your mix" : "Close to that color"}</b>{draft.from === "manual" ? <>
        <p>{draft.baseName ? `Based on ${draft.baseName}. Save a new look without changing the original.` : "Start with normal color. The camera conversion stays separate."}</p>
        <div className="r-grade-controls">{GRADE_CONTROLS.map(({ key, label, min, max, step }) => <label key={key}><span>{label}<output>{Math.round(draft.settings[key] * 100)}</output></span><input type="range" aria-label={label} min={min} max={max} step={step} value={draft.settings[key]} disabled={!!busy} onChange={e => setDraft({ ...draft, settings: { ...draft.settings, [key]: Number(e.target.value) } })} /></label>)}</div>
        <button className="r-text" disabled={!!busy} onClick={() => setDraft({ ...draft, settings: blankGrade(), part: 1 })}>Reset adjustments</button>
        </> : null}{draft.from === "copy" ? <p>It copies the contrast and the tint. The light in the room is still yours to set.</p> : null}
        <label className="slide"><span>{draft.from === "manual" ? "Light" : draft.ends[0]}</span><input type="range" min={0} max={1} step={0.05} value={draft.part} disabled={!!busy} aria-label={draft.from === "mix" ? "How much of each" : "How strong"} onChange={e => setDraft({ ...draft, part: Number(e.target.value) })} /><span>{draft.from === "manual" ? "Full" : draft.ends[1]}</span></label>
        <input aria-label="Name it" placeholder="Name it" maxLength={60} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} />
        <div className="r-row"><button className="gold" disabled={!!busy} onClick={() => void keep()}>Keep</button><button className="line-btn" disabled={!!busy} onClick={() => { setDraft(null); setBefore(false); }}>Cancel</button></div></div> : <>
        <div><h2>You film in</h2><div className="pair" role="group" aria-label="You film in">{(["dlogm", "normal"] as const).map(p => <button key={p} aria-pressed={camera.profile === p} onClick={() => void run("Saving", async () => { await setCamera({ profile: p }); await load(); })}>{p === "dlogm" ? "D-Log M" : "Normal color"}</button>)}</div></div>
        {missing ? <div className="paper"><p>One file is missing, so D-Log M clips would come out flat. Get DJI's free D-Log M to Rec.709 LUT, then add it here.</p><div className="r-row"><Pick label="Add DJI's file" className="gold" accept=".cube" pick={dji} /><a className="r-text r-file" href={DJI} target="_blank" rel="noreferrer">Get it from DJI</a></div></div>
          : camera.profile === "dlogm" ? <div className="r-row"><p>D-Log M turns into normal color by itself.</p><Pick label="Change the file" className="r-text" accept=".cube" pick={dji} /></div> : null}
        <div><h2>Your looks</h2>{looks.length ? <ul className="known">{looks.map(l => <li key={l.id}><button className="r-open" aria-expanded={l.id === on} onClick={() => { setBefore(false); setOn(l.id === on ? "" : l.id); }}><b>{l.name}</b><small>{l.log ? "For D-Log M" : ""}</small></button>
          {l.id === on ? <Own l={l} others={looks.filter(x => x.id !== l.id)} load={load} lab={lab} mix={id => void mixWith(l, id)} variation={() => void createGrade(l)} drop={() => void drop(l)} /> : null}</li>)}</ul> : <p>None yet. The Director picks the color until you add one.</p>}</div>
        <div className="r-row"><button className="gold" disabled={!!busy} onClick={() => void createGrade()}>Create a grade</button><Pick label="Add a LUT" pick={add} many /></div>
        <div><h2>Copy a look</h2><form className="r-line" onSubmit={e => { e.preventDefault(); const url = link.trim(); if (!url) return lab.tell("Paste a link first."); void run("Opening the link", async () => copy((await openLink(url, setBusy)).clip)); }}><input aria-label="Instagram or TikTok link" placeholder="Paste a Reel link" value={link} onChange={e => setLink(e.target.value)} /><button className="line-btn" disabled={!!busy}>Copy it</button></form>
          <Pick label="Or use a video or picture" className="r-text" accept="video/*,image/*" pick={f => f[0] && run("Reading the color", () => copy(f[0]))} /></div></>}
    </section></div>;
}

/** iPhones gray out .cube files when a page asks for them by name, so a LUT button takes any file and checks it after. */
const Pick = ({ label, pick, accept, className = "line-btn", many }: { label: string; pick: (f: File[]) => unknown; accept?: string; className?: string; many?: boolean }) => <label className={className + " r-file"}>{label}<input type="file" accept={accept === ".cube" ? undefined : accept} multiple={many} onChange={e => { const l = [...e.target.files || []]; e.target.value = ""; void pick(l); }} /></label>;

function Own({ l, others, load, lab, mix, variation, drop }: { l: OwnLook; others: OwnLook[]; load: () => Promise<void>; lab: Lab; mix: (id: string) => void; variation: () => void; drop: () => void }) {
  const [name, setName] = useState(l.name), [sure, setSure] = useState(false); useEffect(() => setName(l.name), [l.name]);
  const change = (c: Parameters<typeof changeLook>[1]) => changeLook(l.id, c).then(load, () => { setName(l.name); lab.tell("That didn't save. Try again."); });
  return <div><input aria-label="Name" maxLength={60} value={name} onChange={e => setName(e.target.value)} onBlur={() => { const n = name.trim(); if (!n) setName(l.name); else if (n !== l.name) void change({ name: n }); }} />
    <label className="tick"><input type="checkbox" checked={l.log} onChange={e => void change({ log: e.target.checked })} />Made for D-Log M footage</label>
    {others.length ? <select aria-label="Mix with another look" value="" onChange={e => mix(e.target.value)}><option value="" disabled>Mix it with another</option>{others.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</select> : null}
    <div className="r-row"><button className="line-btn" onClick={variation}>Create variation</button><button className="line-btn" onClick={() => void tableOf(l.id).then(t => handOver(new Blob([cubeText(t, l.name)], { type: "text/plain" }), fileName(l.name, "lut.cube"))).catch(() => lab.tell("That look didn't load. Try again."))}>Download</button>
      <button className="r-text r-danger" onBlur={() => setSure(false)} onClick={() => sure ? drop() : setSure(true)}>{sure ? "Tap again to delete" : "Delete"}</button></div></div>;
}

/** The picture with the color on it, in the same order the finished video gets it. */
function Preview({ picture, camera, look, draft, before, fail }: { picture: Picture | null; camera: Camera; look: OwnLook | null; draft: Draft | null; before: boolean; fail: (s: string) => void }) {
  const at = useRef<HTMLCanvasElement>(null), [note, setNote] = useState("");
  useEffect(() => {
    if (!picture) return; let live = true;
    const wait = setTimeout(() => void (async () => {
      const side: Side | null = before ? null : draft ? draftSide(draft) : look ? { table: await tableOf(look.id), log: look.log } : null, log = picture.log, tables: Table[] = [];
      if (side?.log && log) tables.push(side.table); else { if (log && camera.profile === "dlogm" && camera.lut) tables.push(await tableOf(camera.lut)); if (side && !side.log) tables.push(side.table); }
      if (!live || !at.current) return; const { px } = picture, copy = new ImageData(new Uint8ClampedArray(px.data), px.width, px.height); paint(copy.data, tables);
      at.current.width = px.width; at.current.height = px.height; at.current.getContext("2d")!.putImageData(copy, 0, 0);
      setNote(side?.log && !log ? "This look is made for D-Log M. Use one of your own clips to see it." : "");
    })().catch(() => { if (live) fail("That look didn't load. Try again."); }), 30);
    return () => { live = false; clearTimeout(wait); };
  }, [picture, camera, look, draft, before]); // eslint-disable-line react-hooks/exhaustive-deps
  return <><canvas ref={at} role="img" aria-label={before ? "Without the look" : "With the look"} />{note ? <p role="status">{note}</p> : null}</>;
}

