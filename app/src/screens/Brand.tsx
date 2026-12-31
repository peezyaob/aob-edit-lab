import { useEffect, useState, type ReactNode } from "react";
// The Lab's signature: a play mark cut into a waveform. The bars are decoration, never real audio data.
const BARS = [5, 11, 18, 9, 22, 14, 6];
export function Mark({ size = 30 }: { size?: number }) {
  return <svg className="mark" width={size} height={size} viewBox="0 0 30 30" aria-hidden="true">
    {BARS.map((h, i) => <rect key={i} x={1.5 + i * 4} y={15 - h / 2} width="2.6" height={h} rx="1.3" fill={i === 4 ? "#B89A55" : "#6B2438"} />)}</svg>;
}
/** The name, as Peezy approved it: a gold bar, the Lab, and Creator Vault under it. */
export const Wordmark = () => <span className="wordmark"><i aria-hidden="true" /><b>AOB Edit Lab</b><small>Creator Vault</small></span>;
/** Good news, once: the Lab's wave plays as the words appear. */
export function Done({ children }: { children: ReactNode }) {
  return <p className="say done" role="status"><i aria-hidden="true">{BARS.map((h, i) => <b key={i} style={{ height: h + 3, animationDelay: Math.abs(i - 3) * 40 + "ms" }} />)}</i><span>{children}</span></p>;
}
const WAVE = [14, 30, 52, 24, 76, 44, 96, 60, 34, 88, 50, 100, 66, 38, 82, 46, 70, 28, 56, 32, 16];
/** Plays once per visit, never blocks a tap, and stays only as long as sign-in needs. */
export function Opening({ ready }: { ready: boolean }) {
  const [seen] = useState(() => { try { const s = sessionStorage.getItem("studio.opened"); sessionStorage.setItem("studio.opened", "1"); return !!s; } catch { return true; } });
  const [least, setLeast] = useState(seen), [gone, setGone] = useState(false);
  useEffect(() => { const t = setTimeout(() => setLeast(true), matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 1300); return () => clearTimeout(t); }, []);
  const out = ready && least;
  useEffect(() => { if (!out) return; const t = setTimeout(() => setGone(true), seen ? 0 : 480); return () => clearTimeout(t); }, [out, seen]);
  if (gone) return null;
  return <div className={"opening" + (out ? " out" : "") + (seen ? " quick" : "")} role="status">
    <div className="op-wave" aria-hidden="true">{WAVE.map((h, i) => <i key={i} style={{ height: h + "%", animationDelay: Math.abs(i - 10) * 38 + "ms" }} />)}</div>
    {seen ? null : <p aria-hidden="true"><b>AOB</b><span>Edit Lab</span></p>}<span className="sr-only">Opening your Lab</span>
  </div>;
}
