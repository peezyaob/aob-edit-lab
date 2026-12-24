import { useEffect, useRef, useState } from "react";
import { canHandOver, downloadLink, getFile, videoName } from "../lib/saveFile.ts";

type Props = { url: string; title: string; version: string; className: string; label: string; hint?: string;
  /** Asks for a new link. Signed links stop working after an hour. */
  fresh?: () => Promise<string> };
/** Saves a finished video. On a phone it takes two taps: an iPhone opens its share sheet only right after a tap, and the file
 *  takes longer than that to arrive. */
export function SaveVideo(x: Props) {
  const name = videoName(x.title, x.version, x.url), [phone] = useState(() => canHandOver(name));
  const [at, setAt] = useState<"" | "getting" | "ready" | "saved" | "failed">(""), [part, setPart] = useState(0);
  const file = useRef<File | null>(null), stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  async function get() {
    const s = stop.current = new AbortController(); setAt("getting"); setPart(0);
    const load = (u: string) => getFile(u, name, setPart, s.signal);
    try {
      file.current = await load(x.url).catch(async e => { if (s.signal.aborted || !x.fresh) throw e; return load(await x.fresh()); });
      if (!s.signal.aborted) await hand();
    } catch { if (!s.signal.aborted) setAt("failed"); }
  }
  async function hand() {
    try { await navigator.share({ files: [file.current!] }); setAt("saved"); }
    catch { setAt("ready"); } // closed without saving, or the phone wants a new tap first: the file is here either way
  }
  if (!phone) return <a className={x.className} href={downloadLink(x.url, name)} download={name}><b>{x.label}</b>{x.hint ? <small>{x.hint}</small> : null}</a>;
  const pct = part ? ` ${Math.floor(part * 100)}%` : "", [head, line] = at === "getting" ? [`Getting the video…${pct}`, "Keep this screen open. Tap to stop."]
    : at === "ready" ? ["Save it now", "Tap, then choose Save Video."] : at === "saved" ? ["Save it again", "Sent to your share sheet. Save Video puts it in Photos."]
    : at === "failed" ? ["Try again", "The video didn't load. Check your connection."] : [x.label, x.hint];
  return <><button type="button" className={x.className} onClick={() => { if (at === "getting") { stop.current?.abort(); setAt(""); } else if (file.current) void hand(); else void get(); }}>
    <b>{head}</b>{line ? <small>{line}</small> : null}</button>
    {at === "failed" ? <a className="link" href={downloadLink(x.url, name)}>Download to Files instead</a> : null}
    <span className="sr-only" role="status">{at === "getting" ? "Getting the video" : at === "ready" ? "The video is ready. Tap Save it now, then choose Save Video." : ""}</span></>;
}
