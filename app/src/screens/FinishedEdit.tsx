import { useRef, useState } from "react";

/** The Editor's finished video. It is the video on the page when the AI Director has none to watch; otherwise it waits under
 *  "Try another style" as an earlier edit, so the page never shows two players at once (owner, 2027-01-01). */
export function FinishedEdit({ url, earlier }: { url: string; earlier?: boolean }) {
  const [bad, setBad] = useState(false), rested = useRef(false);
  return <section className="finished-edit" id="finished-edit" aria-label={earlier ? "Earlier edit" : "Your finished edit"}>
    {earlier ? null : <h3>Your finished edit</h3>}
    {bad ? <div className="play-err"><p role="alert">This video didn't load. Check your connection and try again.</p><button className="btn ghost" onClick={() => { rested.current = false; setBad(false); }}>Reload video</button></div>
      // An iPhone shows a black box until a video is moved, so it rests a moment in and still plays from the start.
      : <video src={url} controls playsInline preload="metadata" onError={() => setBad(true)}
        onLoadedMetadata={e => { const v = e.currentTarget; if (v.duration > 0) { rested.current = true; v.currentTime = Math.min(1, v.duration * 0.2); } }}
        onPlay={e => { document.querySelectorAll<HTMLVideoElement>("#watch video").forEach(v => v.pause()); if (rested.current) { rested.current = false; e.currentTarget.currentTime = 0; } }} />}
  </section>;
}
