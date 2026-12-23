import { useEffect, useRef, useState } from "react";
import { Icon } from "./icons";

const FILM = /\.(mp4|mov|m4v|webm)$/i;
const isFilm = (url: string) => { try { return FILM.test(new URL(url).pathname); } catch { return false; } };

/** A link to a video file plays it here. Opening the file itself takes a phone out of the Lab, and coming back can show an old
 *  copy of the page (2026-12-23). Any other link opens as before. */
export function WatchLink({ url, className = "btn ghost", children }: { url: string; className?: string; children: string }) {
  const [on, setOn] = useState(false);
  if (!isFilm(url)) return <a className={className} href={url} target="_blank" rel="noopener">{children}</a>;
  return <><button type="button" className={className} onClick={() => setOn(true)}>{children}</button>
    {on ? <Film url={url} name={children} onClose={() => setOn(false)} /> : null}</>;
}

function Film({ url, name, onClose }: { url: string; name: string; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null), [bad, setBad] = useState(false);
  useEffect(() => { const d = box.current; if (d && !d.open) d.showModal(); }, []);
  return <dialog ref={box} className="film" aria-label={name} onClose={onClose}>
    <button type="button" className="icon-btn" aria-label="Close video" onClick={() => box.current?.close()}><Icon n="close" /></button>
    {bad ? <p role="status">This video didn't load. Check your connection, then close this and try again.</p>
      : <video src={url} controls autoPlay playsInline onError={() => setBad(true)} />}
  </dialog>;
}
