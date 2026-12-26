import { useEffect, useRef, useState } from "react";
import type { Script } from "../lib/scripts";
import { stressParts } from "../lib/scenes.ts";
import { hasBeats, pageOf } from "../lib/scriptDoc.ts";

// The classic teleprompter (index.html openTp / tpTick / tpStart): full screen, a 3-second count-in,
// speed 10-160 (start 40), text 22-62 px (start 34). With several scripts (Film day) it stops at
// each new script so he can reset, then "Start next script". Reads only; it saves nothing.
// It can start from any scene (`at`, or the Start from list), and stressed words are boxed in gold.

export function Teleprompter({ list, at = 0, onClose }: { list: Script[]; at?: number; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const go = useRef<HTMLButtonElement>(null);
  const [on, setOn] = useState(false);
  const [count, setCount] = useState(0);
  const [index, setIndex] = useState(0);
  const [finished, setFinished] = useState(false);
  const sc = list[index], scenes = pageOf(sc), cues = hasBeats(sc);
  const [scene, setScene] = useState(at);
  const [speed, setSpeed] = useState(40);
  const [size, setSize] = useState(34);
  const st = useRef({ pos: 0, last: 0, raf: 0, cd: 0, speed: 40 });
  st.current.speed = speed;

  function stop() {
    const s = st.current; cancelAnimationFrame(s.raf); window.clearInterval(s.cd);
    setCount(0); setOn(false);
  }
  function run() {
    const s = st.current, el = box.current; if (!el) return;
    s.pos = el.scrollTop; s.last = performance.now(); setOn(true);
    const tick = (t: number) => {
      const dt = Math.min(0.1, (t - s.last) / 1000); s.last = t; s.pos += s.speed * dt; el.scrollTop = s.pos;
      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 1) {
        setOn(false);
        if (index + 1 < list.length) jump(index + 1);
        else setFinished(true);
        return;
      }
      s.raf = requestAnimationFrame(tick);
    };
    s.raf = requestAnimationFrame(tick);
  }
  function jump(to: number) {
    stop(); setIndex(to); setFinished(false); setScene(0);
    if (box.current) box.current.scrollTop = 0;
  }
  /** Puts a scene's first line on the reading line. */
  function seek(i: number) {
    stop(); setFinished(false); setScene(i);
    const el = box.current, p = el?.querySelectorAll<HTMLElement>(".tp-copy>p")[i]; if (!el || !p) return;
    el.scrollTop += p.getBoundingClientRect().top - el.getBoundingClientRect().top - el.clientHeight * 0.3;
  }
  function start() {
    if (finished) jump(index);
    const s = st.current; let n = 3; window.clearInterval(s.cd); setCount(n);
    s.cd = window.setInterval(() => { n--; if (n <= 0) { window.clearInterval(s.cd); setCount(0); run(); } else setCount(n); }, 1000);
  }
  const toggle = () => { if (on || count) stop(); else start(); };
  const close = () => { stop(); onClose(); };

  useEffect(() => {
    const from = document.activeElement as HTMLElement | null; go.current?.focus(); if (at) seek(at);
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", key);
    const s = st.current;
    return () => { from?.focus?.(); document.removeEventListener("keydown", key); cancelAnimationFrame(s.raf); window.clearInterval(s.cd); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Tab stays inside, like a real dialog.
  const wrap = useRef<HTMLDivElement>(null);
  function keep(e: React.KeyboardEvent) {
    if (e.key !== "Tab") return;
    const l = [...wrap.current!.querySelectorAll<HTMLElement>("button:not(:disabled),select,[tabindex='0']")], end = e.shiftKey ? l[0] : l[l.length - 1];
    if (document.activeElement === end) { e.preventDefault(); (e.shiftKey ? l[l.length - 1] : l[0]).focus(); }
  }
  const label = count ? "Cancel" : on ? "Pause" : finished ? "Replay" : "Start";
  return (
    <div className="tp" role="dialog" aria-modal="true" aria-label="Teleprompter" ref={wrap} onKeyDown={keep}>
      <div className="tp-nav">
        {list.length > 1 ? <button aria-label="Previous script" disabled={!index} onClick={() => jump(index - 1)}>‹</button> : null}
        <div aria-live="polite"><strong>{index + 1} / {list.length} · {String(sc.title || "Script")}</strong></div>
        <button onClick={() => jump(index)}>Restart</button>
        {list.length > 1 ? <button aria-label="Next script" disabled={index === list.length - 1} onClick={() => jump(index + 1)}>›</button> : null}
      </div>
      <div className="tp-stage">
        <div className="tp-line" />
        {count ? <div className="tp-count" aria-live="assertive">{count}</div> : null}
        <div className="tp-scroll" ref={box} tabIndex={0} style={{ fontSize: size + "px" }} onClick={toggle}>
          <div className="tp-copy">
            {scenes.map((x, i) => <p key={i} className={i === 0 && sc.hook ? "tp-hook" : ""}>{cues ? x.cues.filter(c => c.k !== "section").map((c, j) => <small key={"c" + j} className={"tp-cue " + (c.k === "do" ? "ss-do" : "ss-move")}>{c.t}</small>) : null}{stressParts(x.line, sc.stressWords).map((p, j) => p.on ? <mark key={j} className="tp-stress">{p.t}</mark> : p.t)}</p>)}
          </div>
        </div>
      </div>
      <div className="tp-bar">
        <button type="button" onClick={() => setSpeed(v => Math.max(10, v - 10))}>Slower</button>
        <button type="button" className="tp-go" ref={go} onClick={toggle}>{label}</button>
        <button type="button" onClick={() => setSpeed(v => Math.min(160, v + 10))}>Faster</button>
        <button type="button" onClick={() => setSize(v => Math.max(22, v - 4))}>Smaller text</button>
        <button type="button" onClick={close}>Close</button>
        <button type="button" onClick={() => setSize(v => Math.min(62, v + 4))}>Bigger text</button>
        {scenes.length > 1 ? <select className="tp-from" aria-label="Start from" value={scene} onChange={e => seek(Number(e.target.value))}>{scenes.map((x, i) => <option key={i} value={i}>From: {x.label}</option>)}</select> : null}
        <span className="rd">Speed {speed} · Text {size}</span>
      </div>
    </div>
  );
}
