import { useEffect, useState, useRef } from "react";
import { addDoc, loadDoc } from "../lib/studioDocs";
import { patchScript, scriptText, type Script } from "../lib/scripts";

// The classic Scripts "Create" tools (index.html renderSB, renderPL, renderKit, fillHooks, #precheck).
// Writes, same as the classic page:
// - Script builder "Save to my scripts": adds a `scripts` document with the classic fields.
// - Script builder "Send to Don to polish": adds an `ideas` document {text, from: "script builder", status: "new", createdAt}.
// - Plan the shoot "Save my filming plan": updates `scripts/<id>` {plan, shots, filming, updatedAt}.
// Shoot day kit, Hook starters and Five checks only read.

type Voice = { samples?: string; uses?: string; never?: string; spots?: string } | null;
type Tell = (msg: string) => void;

const SB_STEPS = ["Find the point", "Build the bones", "Write it your way", "Make them stay", "Say it to the camera"];
const STRUCT: [string, string, string[]][] = [
  ["fix", "Problem, then fix", ["Name the problem and who has it", "Why it keeps happening", "The fix, one step at a time", "What changes when they do it", "What to do next"]],
  ["mistake", "The mistake", ["The mistake most people make", "What they think it does", "What it really does", "Do this instead", "What to do next"]],
  ["story", "Story", ["Tease the ending", "Where it started", "How it got worse", "The turn", "What it means for them"]],
  ["myth", "Myth vs fact", ["The myth, the way people say it", "Why people believe it", "The fact", "How to use it", "What to do next"]],
  ["list", "The list", ["Promise the list (3 things that...)", "Thing 1", "Thing 2", "Thing 3, the best one last", "What to do next"]],
  ["question", "The question", ["The question they're scared to ask", "The short answer", "The detail that matters", "A quick example", "What to do next"]]];
const words = (t: string) => { const s = String(t || "").trim(); return s ? s.split(/\s+/).length : 0; };
const EMPTY_SB = { step: 0, who: "", point: "", st: "fix", beats: ["", "", "", "", ""], loop: "", title: "" };

export function Create({ write = 0, onWritten, scripts, voice: voiceIn, onTp, onSaved }: { write?: number; onWritten?: () => void; scripts: Script[]; voice?: Voice; onTp: (l: Script[]) => void; onSaved: () => void }) {
  const [voice, setVoice] = useState<Voice>(voiceIn ?? null);
  const [say, setSay] = useState("");
  useEffect(() => { if (voiceIn !== undefined) return; loadDoc("profile", "voice").then(v => setVoice(v as Voice), () => setVoice(null)); }, [voiceIn]);
  // Opened from the Create button: the writer is open and in view.
  const writer = useRef<HTMLDetailsElement>(null);
  useEffect(() => { if (!write || !writer.current) return; writer.current.open = true; const t = setTimeout(() => { writer.current?.scrollIntoView({ block: "start" }); onWritten?.(); }, 60); return () => clearTimeout(t); }, [write]);
  return <div className="create">
    <h2>Create</h2>
    {say ? <p className="say" role="status">{say}</p> : null}
    <details ref={writer} className="opt"><summary>Write a script from your idea</summary><Builder voice={voice} tell={setSay} onTp={onTp} onSaved={onSaved} /></details>
    <details className="opt"><summary>Plan the shoot for a script</summary><Planner scripts={scripts} voice={voice} tell={setSay} onSaved={onSaved} /></details>
    <details className="opt"><summary>Shoot day kit</summary><Kit /></details>
    <details className="opt"><summary>Hook starters</summary><Hooks tell={setSay} /></details>
    <details className="opt"><summary>Five checks before you film</summary><Precheck /></details>
  </div>;
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return <label className="field"><span>{label}</span>{children}{hint ? <span className="meta">{hint}</span> : null}</label>;
}
function Dots({ n, of }: { n: number; of: number }) {
  return <div className="dots" aria-hidden="true">{Array.from({ length: of }, (_, i) => <i key={i} className={i <= n ? "on" : ""} />)}</div>;
}

function Builder({ voice, tell, onTp, onSaved }: { voice: Voice; tell: Tell; onTp: (l: Script[]) => void; onSaved: () => void }) {
  const [sb, setSb] = useState(EMPTY_SB);
  const [saved, setSaved] = useState(false), [sent, setSent] = useState(false), [busy, setBusy] = useState(false);
  const up = (p: Partial<typeof EMPTY_SB>) => setSb(s => ({ ...s, ...p }));
  const S = STRUCT.find(x => x[0] === sb.st) || STRUCT[0], n = sb.step;
  const B = sb.beats.map(x => String(x || "").trim());
  const sc = { title: sb.title.trim() || sb.point.trim().slice(0, 60) || "My script", hook: B[0], body: B.slice(1, 4).filter(Boolean), cta: B[4] };
  const voiceText = () => { if (!voice) return ""; const o: string[] = []; if (voice.samples) o.push("Lines he wrote himself: " + voice.samples); if (voice.uses) o.push("Words he uses: " + voice.uses); if (voice.never) o.push("Words he never uses: " + voice.never); return o.join(" | "); };

  async function save() {
    if (!sc.hook) { tell("Write your first line in step 3 first."); return; }
    setBusy(true); const now = new Date().toISOString();
    try {
      await addDoc("scripts", { title: sc.title, kind: sb.st === "story" ? "storytime" : "straight", status: "new", hook: sc.hook, body: sc.body, cta: sc.cta || "", onScreenHook: "",
        angle: (sb.who && sb.point) ? "For " + sb.who.trim() + ": " + sb.point.trim() : "", setup: "Any spot", source: "you", structure: S[1], openLoop: sb.loop.trim(), createdAt: now, updatedAt: now });
      setSaved(true); tell("Saved. It is in your To film list."); onSaved();
    } catch { tell("That did not save. Check your connection and try again."); } finally { setBusy(false); }
  }
  async function send() {
    if (!sc.hook) { tell("Write your first line in step 3 first."); return; }
    setBusy(true);
    const t = "POLISH MY SCRIPT, keep my words and my voice. For: " + sb.who.trim() + ". Point: " + sb.point.trim() + ". Structure: " + S[1] + ". Open question held to the end: " + sb.loop.trim()
      + ". My draft, part by part: " + sb.beats.map((x, i) => (i + 1) + ") " + String(x || "").trim()).join(" ") + (voiceText() ? " VOICE: " + voiceText() : "");
    try { await addDoc("ideas", { text: t.slice(0, 3800), from: "script builder", status: "new", createdAt: new Date().toISOString() }); setSent(true); }
    catch { tell("That did not send. Check your connection and try again."); } finally { setBusy(false); }
  }

  const total = sb.beats.reduce((a, b) => a + words(b), 0), secs = Math.round(total / 2.6), warns: string[] = [];
  if (n === 3) {
    if (words(sb.beats[0]) > 14) warns.push("Your first line is " + words(sb.beats[0]) + " words. Get it under 14 so it lands in 3 seconds.");
    if (!words(sb.beats[0])) warns.push("Your first line is empty. Go back to step 3.");
    sb.beats.forEach((b, i) => { if (words(b) > 40) warns.push("Part " + (i + 1) + " is " + words(b) + " words. Cut it to one idea."); });
    if (secs > 75) warns.push("About " + secs + " seconds when spoken. Aim for under 60.");
    if (!words(sb.beats[4])) warns.push("There is no next step at the end. Tell them one thing to do.");
  }
  return <div className="sbw">
    <Dots n={n} of={5} />
    <p className="meta">Step {n + 1} of 5: {SB_STEPS[n]}</p>
    {n === 0 ? <>
      <Field label="Who is this for?" hint="One kind of person, not everybody."><input maxLength={80} placeholder="people who keep getting denied for apartments" value={sb.who} onChange={e => up({ who: e.target.value })} /></Field>
      <Field label="What is the one thing they should walk away knowing?" hint="If you need the word and, it is two Reels."><input maxLength={140} placeholder="the landlord sees collections before your score" value={sb.point} onChange={e => up({ point: e.target.value })} /></Field>
      <p className="say">{sb.who.trim() && sb.point.trim() ? "This Reel shows " + sb.who.trim() + " that " + sb.point.trim().replace(/\.$/, "") + "." : "Fill both boxes to see your one sentence."}</p>
    </> : null}
    {n === 1 ? <>
      <Field label="Pick a structure" hint="Six shapes that keep people watching. Pick the one that fits your point.">
        <select aria-label="Structure" value={sb.st} onChange={e => up({ st: e.target.value })}>{STRUCT.map(x => <option key={x[0]} value={x[0]}>{x[1]}</option>)}</select></Field>
      <ol>{S[2].map(b => <li key={b}>{b}</li>)}</ol>
    </> : null}
    {n === 2 ? <>
      <p className="meta">Write each part the way you would say it to a friend. Messy is fine. Don't make it pretty.</p>
      {S[2].map((b, i) => <Field key={i} label={(i + 1) + ". " + b}><textarea maxLength={400} placeholder={b} value={sb.beats[i] || ""}
        onChange={e => { const v = e.target.value; setSb(s => ({ ...s, beats: s.beats.map((x, j) => j === i ? v : x) })); }} /></Field>)}
    </> : null}
    {n === 3 ? <>
      <p className="say">{total} words, about {secs} seconds out loud.</p>
      {warns.length ? warns.map(w => <p key={w} className="warn">{w}</p>) : <p className="meta">Length and first line look good.</p>}
      <Field label="What question stays open until the end?" hint="Raise it in your first line. Answer it in part 4, not before.">
        <input maxLength={140} placeholder="what the landlord actually looks at" value={sb.loop} onChange={e => up({ loop: e.target.value })} /></Field>
      <ul>{["Cut any sentence that repeats the one before it.", "Move your best line earlier. Never save it for the end.", "End each part on something that makes the next part necessary."].map(t => <li key={t}>{t}</li>)}</ul>
    </> : null}
    {n === 4 ? <>
      <Field label="Name this script"><input maxLength={80} placeholder="What landlords really check" value={sb.title} onChange={e => up({ title: e.target.value })} /></Field>
      <ul>{["Read it out loud once. Change every line you trip on.", "Swap any word you would never say for one you would.", "Short sentences. One breath each.", "Learn the first line by heart so your eyes are on the lens."].map(t => <li key={t}>{t}</li>)}</ul>
      <div className="msg-actions">
        <button className="btn" onClick={() => { if (!sc.hook) { tell("Write your first line in step 3 first."); return; } onTp([{ id: "builder", ...sc } as Script]); }}>Practice in the teleprompter</button>
        <button className="btn ghost" disabled={busy || saved} onClick={() => void save()}>{saved ? "Saved to To film" : "Save to my scripts"}</button>
        <button className="btn ghost" disabled={busy || sent} onClick={() => void send()}>{sent ? "Sent to Don" : "Send to Don to polish"}</button>
      </div>
      <p className="meta">Finish line: a script that sounds like you and gives the viewer a reason to stay to the last line.</p>
    </> : null}
    <div className="msg-actions">
      {n > 0 ? <button className="btn ghost" onClick={() => up({ step: n - 1 })}>Back</button> : null}
      {n < 4 ? <button className="btn" onClick={() => up({ step: n + 1 })}>Next: {SB_STEPS[n + 1]}</button>
        : <button className="btn ghost" onClick={() => { setSb(EMPTY_SB); setSaved(false); setSent(false); }}>Start a new one</button>}
    </div>
  </div>;
}

const PL_STEPS = ["Break it into beats", "On camera or B-roll", "How you say it and where", "On-screen text and visuals"];
const TONES: [string, string][] = [["calm", "Calm, matter of fact"], ["serious", "Serious, slow down"], ["hype", "Hype, speed up"], ["joke", "Joking, smile"], ["quiet", "Quiet, lean in"]];
const SEQ: [string, string][] = [["The letter", "Wide: mail on the counter. Medium: your hands open the envelope. Close: your finger on one line."], ["The phone check", "Over the shoulder: phone in hand. Close: thumb scrolling. Your face reacting."],
  ["The paperwork", "Top down: papers spread on a table. Close: pen circling a number. Hands stacking them neat."], ["The walk in", "Wide: you walk to the door. Medium: hand on the handle. Close: you sit down and look at the lens."],
  ["The car", "Outside: car pulling up. Inside: hands on the wheel. Close: keys held up."], ["The laptop", "Wide: you at the desk. Over the shoulder: screen blurred. Close: fingers typing."]];
type Beat = { text: string; mode: string; tone: string; spot: string; screen: string; visual: string };
/** Classic plSplit: the script's spoken lines, one sentence per beat, at most 24. */
export function plSplit(s: Script): Beat[] {
  const out: Beat[] = [];
  scriptText(s).forEach(par => String(par).replace(/^Hook \d+: /, "").replace(/([.!?])\s+/g, "$1\u0001").split("\u0001").forEach(t => { t = t.trim(); if (t) out.push({ text: t, mode: "cam", tone: "calm", spot: "Any spot", screen: "", visual: "" }); }));
  return out.slice(0, 24);
}
/** Classic savePlan: shots grouped by spot in first-seen order, the gather list and the filming line. */
export function planPatch(beats: Beat[]) {
  const B = beats.filter(b => String(b.text || "").trim()), order: string[] = [], by: Record<string, Beat[]> = {};
  B.forEach(b => { const k = b.spot || "Any spot"; if (!by[k]) { by[k] = []; order.push(k); } by[k].push(b); });
  const shots: { what: string; where: string }[] = [];
  order.forEach(k => by[k].forEach(b => { const tone = (TONES.find(t => t[0] === b.tone) || TONES[0])[1];
    shots.push({ what: (b.mode === "broll" ? "B-roll: " + (b.visual || b.text) : "Say: " + b.text + " (" + tone + ")") + (b.screen ? " | Text: " + b.screen : ""), where: k }); }));
  const gather = B.filter(b => b.visual).map(b => b.visual);
  const now = new Date().toISOString();
  return { plan: { beats: B, gather, madeAt: now }, shots, filming: order.length + (order.length === 1 ? " spot" : " spots") + ", " + shots.length + " shots. " + (gather.length ? "Have ready: " + gather.join(", ") + "." : "Nothing extra to bring."), updatedAt: now };
}

function Planner({ scripts, voice, tell, onSaved }: { scripts: Script[]; voice: Voice; tell: Tell; onSaved: () => void }) {
  const live = scripts.filter(x => x.status !== "filmed" && x.status !== "skipped");
  const [sid, setSid] = useState(""), [step, setStep] = useState(0), [beats, setBeats] = useState<Beat[]>([]), [busy, setBusy] = useState(false);
  if (!live.length) return <p className="meta">No scripts to plan yet. Save one from the builder above, or wait for Don's next five.</p>;
  const sc = live.find(x => x.id === sid);
  const spots = ["Any spot"]; String(voice?.spots || "").split(",").forEach(x => { x = x.trim(); if (x && !spots.includes(x)) spots.push(x); });
  const setB = (i: number, p: Partial<Beat>) => setBeats(bs => bs.map((b, j) => j === i ? { ...b, ...p } : b));
  function pick(v: string) {
    setSid(v); setStep(0);
    const c = live.find(x => x.id === v), pl = c?.plan as { beats?: Beat[] } | undefined;
    setBeats(c ? (pl && Array.isArray(pl.beats) && pl.beats.length ? pl.beats.map(b => ({ ...b })) : plSplit(c)) : []);
  }
  async function save() {
    if (!sc) return; setBusy(true);
    try { await patchScript(sc.id, planPatch(beats)); tell("Saved. Your shot list is on the script, grouped by spot."); onSaved(); }
    catch { tell("That did not save. Check your connection and try again."); } finally { setBusy(false); }
  }
  const gather = beats.filter(b => b.visual).map(b => b.visual);
  return <div className="sbw">
    <Field label="Which script?"><select aria-label="Script" value={sid} onChange={e => pick(e.target.value)}>
      <option value="">Choose a script</option>{live.map(x => <option key={x.id} value={x.id}>{String(x.title || "Untitled")}</option>)}</select></Field>
    {sc ? <>
      <Dots n={step} of={4} />
      <p className="meta">Step {step + 1} of 4: {PL_STEPS[step]}</p>
      {step === 0 ? <p className="meta">One thought per beat. Fix any beat that holds two thoughts, or clear a beat to drop it.</p> : null}
      {step === 1 ? <p className="meta">Stay on camera for the hook, the point and the ask. Use B-roll where you describe a thing people can see.</p> : null}
      {beats.map((b, i) => <div key={i} className="pb">
        {step === 0 ? <input maxLength={240} aria-label={"Beat " + (i + 1)} value={b.text} onChange={e => setB(i, { text: e.target.value })} /> : <span>{(i + 1) + ". " + b.text}</span>}
        {step === 1 ? <div className="hookpick filmhook" role="group" aria-label={"Beat " + (i + 1) + " shot"}>
          {[["cam", "On camera"], ["broll", "B-roll"]].map(([k, l]) => <button key={k} className="cut" aria-pressed={b.mode === k} onClick={() => setB(i, { mode: k })}>{l}</button>)}</div> : null}
        {step === 2 ? <>
          <select aria-label={"How you say beat " + (i + 1)} value={b.tone} onChange={e => setB(i, { tone: e.target.value })}>{TONES.map(t => <option key={t[0]} value={t[0]}>{t[1]}</option>)}</select>
          <select aria-label={"Where for beat " + (i + 1)} value={b.spot} onChange={e => setB(i, { spot: e.target.value })}>{(spots.includes(b.spot) ? spots : [...spots, b.spot]).map(t => <option key={t} value={t}>{t}</option>)}</select>
        </> : null}
        {step === 3 ? <>
          <input maxLength={80} placeholder="On-screen text (optional)" aria-label={"On-screen text for beat " + (i + 1)} value={b.screen || ""} onChange={e => setB(i, { screen: e.target.value })} />
          <input maxLength={120} placeholder={b.mode === "broll" ? "What the B-roll shows" : "Prop or screenshot to have ready (optional)"} aria-label={"Visual for beat " + (i + 1)} value={b.visual || ""} onChange={e => setB(i, { visual: e.target.value })} />
        </> : null}
      </div>)}
      {step === 1 ? <><p className="label">Sequence bank</p><ul>{SEQ.map(q => <li key={q[0]}>{q[0]}. {q[1]}</li>)}</ul></> : null}
      {step === 3 ? <p className="meta">{gather.length ? "Gather before you film: " + gather.join(", ") + "." : "Add a visual to any beat and it lands on your gather list."}</p> : null}
      <div className="msg-actions">
        {step > 0 ? <button className="btn ghost" onClick={() => setStep(step - 1)}>Back</button> : null}
        {step < 3 ? <button className="btn" onClick={() => { if (step === 0) setBeats(bs => bs.filter(b => String(b.text || "").trim())); setStep(step + 1); }}>Next: {PL_STEPS[step + 1]}</button>
          : <button className="btn" disabled={busy} onClick={() => void save()}>Save my filming plan</button>}
      </div>
    </> : null}
  </div>;
}

const KIT: [string, string[]][] = [["Make a talking video feel like a show", ["Pick one set and dress it: one lamp on, one plant or frame behind you, nothing messy in frame.", "Film the same script three ways if you can: wide, medium and close. The Editor cuts between them.", "Keep your eyes on the lens, not on yourself on the screen.", "Leave empty space above or beside your head for text."]],
  ["Before you hit record", ["Light: face the window or a lamp. Never have the window behind you.", "Sound: turn off fans and the TV. Clap once and listen back for echo.", "Camera: wipe the lens. Use the back camera if you can.", "Framing: phone at eye level, straight, with your eyes in the top third.", "Phone on Do Not Disturb, and check you have storage."]],
  ["Cinematic phone settings", ["Film in 4K at 30 frames a second.", "Tap and hold on your face to lock focus and exposure, then drag the sun icon down a touch.", "Use the 1x lens for talking. Use 0.5x only for wide or moving shots.", "Hold the phone with two hands or use a tripod. Move slow."]],
  ["B-roll emergency kit (film these once and reuse)", ["Your hands opening mail.", "A letter pulled out of an envelope.", "Scrolling a credit app on your phone, screen angled away.", "Keys dropped on a table.", "Walking up to a front door.", "Typing on a laptop from over your shoulder.", "A pen circling a date on a calendar.", "A card slid across a table.", "Your face reacting, no words, 3 seconds.", "A slow pan across your desk."]]];
function Kit() {
  return <div className="kit">
    {KIT.map(([h, items]) => <div key={h}><h3>{h}</h3>{items.map(t => <label key={t} className="kitrow"><input type="checkbox" /><span>{t}</span></label>)}</div>)}
    <p className="meta">Blur or keep out of frame anything with a real name, address or account number. Note BROLL in the Drop Box to add clips to your B-roll library.</p>
  </div>;
}

const HOOKBANK: [string, string[]][] = [["That's me", ["Can we talk about what goes through your head when [the exact moment, like your card gets declined at the register]?", "Please tell me I'm not the only one who ever [thing people don't admit, like stopped opening the mail].", "Nobody warns you about the part of [fixing your credit] where you [what really happens].", "If you've ever [situation], told yourself [the worry], and then [what you did next], we need to talk."]],
  ["My opinion", ["I'm going to say something a lot of credit people won't like, but somebody has to.", "Who decided [popular advice] was a good idea, and have they ever [done it themselves]?", "If your whole plan for [problem] is [overused advice], I need you to hear this.", "Some of you are so locked in on [surface goal, like the score] that you forgot about [what really matters, like what the lender sees]."]],
  ["Story", ["I need to tell you about the time I [specific mistake], because of how much it taught me.", "I thought [what I expected] was going to happen. What really happened was [the surprise].", "Let me tell you about the moment I found out [a thing I believed for years] was wrong.", "This whole thing started with [one small decision]. I had no idea what was coming."]],
  ["Problem and fix", ["If you've been [doing this] for [how long] and you're still [stuck result], listen to this.", "Before you spend another [amount] on [thing], can we talk about what you're missing?", "If I had [time frame] to help someone go from [problem] to [goal], here is where I'd start.", "You could spend the next six months [common approach], or you could deal with what's really holding you back."]]];
function Hooks({ tell }: { tell: Tell }) {
  async function copy(t: string) { try { await navigator.clipboard.writeText(t); tell("Copied. Paste it into your script."); } catch { tell("Copy did not work here. Press and hold the text instead."); } }
  return <div className="hookpick">
    <p className="meta">Fill in the brackets with something real from your world. Tap one to copy it.</p>
    {HOOKBANK.map(([g, list]) => <div key={g} className="hookpick"><p className="label">{g}</p>{list.map(t => <button key={t} className="cut" onClick={() => void copy(t)}>{t}</button>)}</div>)}
    <p className="meta">Only fill these with things that are true for you. Never a made-up client or a promised result.</p>
  </div>;
}

function Precheck() {
  return <div>
    <ul>
      <li><b>One clear topic.</b> Can you say what this video is about in one line? If not, it is two videos.</li>
      <li><b>Specific words.</b> Swap "fix your credit" for the exact thing: "get a paid collection off your report".</li>
      <li><b>Problem, insight, takeaway.</b> What is going wrong, what most people miss, what to do about it. In that order.</li>
      <li><b>Something they can do today.</b> One step, not a pep talk.</li>
      <li><b>A strong last line.</b> End on the point or the ask. Never trail off.</li>
    </ul>
    <p className="meta"><b>Camera angles tell part of the story.</b> Before you set the phone down, ask what you want them to feel.</p>
    <ul>
      <li><b>Eye level:</b> your normal spot. Feels like a straight conversation.</li>
      <li><b>Depth shot:</b> set the phone back with something close to the lens in front (a plant, a doorway). Feels like they walked in on a real moment. Good for storytimes.</li>
      <li><b>Wide, standing:</b> shows the room and your whole body. Good for the opening line or a big statement.</li>
      <li><b>Close:</b> step in for the one line that matters most.</li>
    </ul>
    <p className="meta">Two spots is enough. A second angle also unlocks more of your saved styles.</p>
  </div>;
}
