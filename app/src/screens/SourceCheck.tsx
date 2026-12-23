import { useState } from "react";
import { loadSourceUrl } from "../lib/labDocs";

export function SourceCheck({ id, checked, confirm }: { id: string; checked: boolean; confirm: (ok: boolean) => void }) {
  const [src, setSrc] = useState("");
  const [error, setError] = useState(false);
  const [ready, setReady] = useState(false);
  function fail() { setError(true); setReady(false); setSrc(""); confirm(false); }
  return <div className="stack">
    {src ? <video src={src} controls playsInline preload="metadata" style={{ width: "100%", maxHeight: "42vh" }}
      onPlaying={() => setReady(true)} onError={fail} /> :
      <button type="button" className="btn ghost" onClick={() => void loadSourceUrl(id).then(setSrc).catch(fail)}>
        {error ? "Retry original video" : "Preview original video"}
      </button>}
    {ready && <label><input type="checkbox" checked={checked} onChange={e => confirm(e.target.checked)} /> I checked the original performer and timing.</label>}
  </div>;
}

