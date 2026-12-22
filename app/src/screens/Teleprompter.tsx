import { useEffect, useRef, useState } from "react";
import { scriptText, type Script } from "../lib/scripts";

// The classic teleprompter (index.html openTp / tpTick / tpStart): full screen, a 3-second count-in,
// speed 10-160 (start 40), text 22-62 px (start 34). With several scripts (Film day) it stops at
// each new script so he can reset, then "Start next script". Reads only; it saves nothing.
const LINE = 230;

export function Teleprompter({ list, onClose }: { list: Script[]; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const go = useRef<HTMLButtonElement>(null);
  const [on, setOn] = useState(false);
  const [count, setCount] = useState(0);
  const [atBreak, setAtBreak] = useState(false);
  const [speed, setSpeed] = useState(40);
  const [size, setSize] = useState(34);
  const st = useRef({ pos: 0, last: 0, raf: 0, cd: 0, hit: new Set<number>([0]), speed: 40 });
  st.current.speed = speed;

  function stop() {
    const s = st.current; cancelAnimationFrame(s.raf); window.clearInterval(s.cd);
    setCount(0); setOn(false);
  }
  function run() {
    const s = st.current, el = box.current; if (!el) return;
    s.pos = el.scrollTop; s.last = performance.now(); setOn(true); setAtBreak(false);
    const tick = (t: number) => {
      const dt = Math.min(0.1, (t - s.last) / 1000); s.last = t; s.pos += s.speed * dt; el.scrollTop = s.pos;
      const br = el.querySelectorAll<HTMLElement>(".tp-break");
      for (let i = 0; i < br.length; i++) {
        if (!s.hit.has(i) && br[i].offsetTop - el.scrollTop <= LINE) { s.hit.add(i); setOn(false); setAtBreak(true); return; }
      }
      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 1) { setOn(false); return; }
      s.raf = requestAnimationFrame(tick);
    };
    s.raf = requestAnimationFrame(tick);
  }
  function start() {
    const s = st.current; let n = 3; window.clearInterval(s.cd); setCount(n);
    s.cd = window.setInterval(() => { n--; if (n <= 0) { window.clearInterval(s.cd); setCount(0); run(); } else setCount(n); }, 1000);
  }
  const toggle = () => { if (on || count) stop(); else start(); };
  const close = () => { stop(); onClose(); };

  useEffect(() => {
    go.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", key);
    const s = st.current;
    return () => { document.removeEventListener("keydown", key); cancelAnimationFrame(s.raf); window.clearInterval(s.cd); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const label = count ? "Cancel" : on ? "Pause" : atBreak ? "Start next script" : "Start";
  return (
    <div className="tp" role="dialog" aria-modal="true" aria-label="Teleprompter">
      <div className="tp-line" />
      {count ? <div className="tp-count" aria-live="assertive">{count}</div> : null}
      <div className="tp-scroll" ref={box} tabIndex={0} style={{ fontSize: size + "px" }} onClick={toggle}>
        {list.map((sc, n) => <div key={sc.id}>
          {list.length > 1 ? <p className={"tp-break" + (n === 0 ? " first" : "")}>Script {n + 1} of {list.length}: {String(sc.title || "")}</p> : null}
          {scriptText(sc).map((p, i) => <p key={i} className={i === 0 && sc.hook ? "tp-hook" : ""}>{p}</p>)}
        </div>)}
      </div>
      <div className="tp-bar">
        <button type="button" onClick={() => setSpeed(v => Math.max(10, v - 10))}>Slower</button>
        <button type="button" className="tp-go" ref={go} onClick={toggle}>{label}</button>
        <button type="button" onClick={() => setSpeed(v => Math.min(160, v + 10))}>Faster</button>
        <button type="button" onClick={() => setSize(v => Math.max(22, v - 4))}>Smaller text</button>
        <button type="button" onClick={close}>Close</button>
        <button type="button" onClick={() => setSize(v => Math.min(62, v + 4))}>Bigger text</button>
        <span className="rd">Speed {speed} · Text {size}</span>
      </div>
    </div>
  );
}
