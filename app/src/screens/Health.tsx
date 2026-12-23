import "./health.css";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "./icons";
import { forget } from "../lib/cache";
import { loadRenderReview, loadVideos, renderLine, type Video } from "../lib/labDocs";
import { loadCollection, loadDoc, type Doc } from "../lib/studioDocs";
import { sb, SUPABASE_URL } from "../lib/supabase";
import { candidates, checkIns, readClip, readPlan, readRender, type Check, type Reading, type Row } from "../lib/health";

// Health (Intelligence): what is rendering, waiting, stuck or failed, and why. It reads the same render-status
// the video page reads and writes nothing. "Render again" shows only when aob-director-render answers
// owner-check with canRetry; a server without it refuses, and the button stays hidden.
const BATCH = 6, AT_ONCE = 2, POLL = 30000, IDLE = 120000;
type Seen = { rows?: Row[]; checks?: Check[]; err?: string };
type Line = { key: string; v: Video; version: string; r: Reading; row?: Row; check?: Check };
type Kit = "loading" | "yes" | "no" | "unknown";

async function owner<T>(body: Record<string, unknown>): Promise<T> {
  // Plain fetch: the live server's browser rules refuse the extra header the Supabase client adds, and a
  // refusal like that can't be told apart from no connection.
  const { data: { session } } = await sb.auth.getSession(), stop = new AbortController(), timer = setTimeout(() => stop.abort(), 30000);
  let res: Response | undefined, data: (T & { error?: string }) | null = null;
  try {
    res = await fetch(SUPABASE_URL + "/functions/v1/aob-director-render", { method: "POST", signal: stop.signal, headers: { Authorization: "Bearer " + (session?.access_token || ""), "Content-Type": "application/json" }, body: JSON.stringify(body) });
    data = await res.json();
  } catch { /* no answer, or one that can't be read */ } finally { clearTimeout(timer); }
  if (!res?.ok || !data) throw Object.assign(new Error(data?.error || "The render queue did not answer. Try again."), { status: res?.status });
  return data;
}
const active = (rows?: Row[]) => !!rows?.some(r => r.status === "queued" || r.status === "rendering");
const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

export function Health({ onOpen }: { onOpen: (videoId: string) => void }) {
  const [videos, setVideos] = useState<Video[] | null>(null), [err, setErr] = useState("");
  const [seen, setSeen] = useState<Record<string, Seen>>({}), [upTo, setUpTo] = useState(BATCH);
  const [checking, setChecking] = useState(false), [at, setAt] = useState(0), [now, setNow] = useState(Date.now);
  const [kit, setKit] = useState<Kit>("loading"), [sent, setSent] = useState<Record<string, string>>({});
  const [team, setTeam] = useState<Doc[] | null | "err">(null), [clips, setClips] = useState<{ list: Doc[]; balance: number | null } | null | "err">(null);
  const run = useRef(0), live = useRef<Record<string, Seen>>({}), can = useRef<Kit>("loading"), [idleSince, setIdleSince] = useState(0), [readAt, setReadAt] = useState(0), gone = useRef(false), going = useRef(new Set<string>());
  const stop = () => { run.current++; setChecking(false); if (!videos) setErr("Stopped before your videos loaded."); };

  // One video at a time per lane, two lanes. Leaving the screen, Stop or a new check drops whatever is still out.
  const check = useCallback(async (list: Video[], quiet = false) => {
    const mine = ++run.current, todo = list.slice(), alive = () => mine === run.current;
    if (!quiet) setChecking(true);
    const lane = async () => {
      for (let v = todo.shift(); v && alive(); v = todo.shift()) {
        const id = v.upload!.id!, old = live.current[v.id]; let next: Seen;
        try {
          const rows = (await loadRenderReview(id)).renders as Row[];
          next = { rows, checks: old?.checks };
          const wants = rows.some(r => r.status === "queued" || (r.status === "failed" && !/^removed by owner/i.test(r.error || "")));
          if (wants && alive() && can.current !== "no") try {
            const c = await owner<{ canRetry?: boolean; jobs?: Check[] }>({ action: "owner-check", contentVideoId: id });
            can.current = c?.canRetry === true && Array.isArray(c.jobs) ? "yes" : "no"; next.checks = can.current === "yes" ? c.jobs : undefined;
          } catch (e) {
            // An older server refuses the action (401) or doesn't know it (400). Anything else says nothing either way.
            const s = (e as { status?: number }).status; next.checks = undefined;
            if (s === 400 || s === 401 || s === 403) can.current = "no"; else if (can.current === "loading") can.current = "unknown";
          }
        } catch (e) { next = { ...old, err: e instanceof Error ? e.message : "No answer." }; }
        if (!alive()) return;
        live.current = { ...live.current, [v.id]: next }; setSeen(live.current); setKit(can.current); setNow(Date.now());
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, lane));
    if (alive()) { setChecking(false); setAt(Date.now()); setNow(Date.now()); }
  }, []);

  const start = useCallback(async (fresh: boolean) => {
    if (fresh) forget();
    const mine = ++run.current; setErr(""); setChecking(true); setSent({}); can.current = "loading";
    loadCollection("health").then(setTeam, () => setTeam("err"));
    Promise.all([loadCollection("higgsfield"), loadDoc("profile", "higgsfield").catch(() => null)]).then(([list, p]) => {
      const n = (p?.status as { credits?: unknown } | null | undefined)?.credits;
      setClips({ list: list.sort((a, b) => String(b.updatedAt || b.at || "").localeCompare(String(a.updatedAt || a.at || ""))), balance: typeof n === "number" ? n : null });
    }, () => setClips("err"));
    try {
      const list = candidates(await loadVideos());
      if (mine !== run.current) return;
      live.current = {}; setSeen({}); setUpTo(BATCH); setVideos(list); setReadAt(Date.now());
      await check(list.slice(0, BATCH));
    } catch { if (mine === run.current) { setErr("Couldn't load your videos. Check your connection and try again."); setChecking(false); } }
  }, [check]);
  useEffect(() => { gone.current = false; void start(false); return () => { gone.current = true; run.current++; }; }, [start]);

  const shown = (videos || []).slice(0, upTo), moving = shown.filter(v => active(seen[v.id]?.rows)), rest = (videos || []).filter(v => !seen[v.id]);
  // Look again only at videos with something moving, every 30 s, and never while the screen is hidden.
  const key = moving.map(v => v.id).join();
  useEffect(() => {
    if (!key || checking || !at) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const plan = () => { clearTimeout(timer); if (!document.hidden) timer = setTimeout(() => void check(moving, true), Math.max(0, at + POLL - Date.now())); };
    plan(); document.addEventListener("visibilitychange", plan);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", plan); };
  }, [key, checking, at, check]); // eslint-disable-line react-hooks/exhaustive-deps

  const lines: Line[] = shown.flatMap(v => {
    const s = seen[v.id], read = readPlan(v, readAt), plan = read?.state === "unsure" && s?.rows?.length ? null : read, // the card is only as fresh as its last read
       out: Line[] = [];
    if (plan && s) out.push({ key: v.id + "-plan", v, version: "", r: plan });
    for (const row of s?.rows || []) { const c = s!.checks?.find(x => x.id === row.id); out.push({ key: row.id, v, version: row.version_name || `Version ${row.version_index + 1}`, r: readRender(row, now, renderLine(row as never), c), row, check: c }); }
    if (s?.rows && !s.rows.length && !plan && v.directorPlan?.versions?.length) out.push({ key: v.id + "-none", v, version: "", r: { state: "unsure", head: "It has a plan but nothing was put in line to render", detail: "The Lab can't tell why from the record." } });
    return out;
  });
  const of = (...x: Reading["state"][]) => lines.filter(l => x.includes(l.r.state));
  const failed = of("failed"), stuck = of("stuck"), unsure = of("unsure"), rendering = of("rendering"), waiting = of("waiting"), removed = of("removed");
  const missed = shown.filter(v => seen[v.id]?.err), checked = shown.filter(v => seen[v.id] && !seen[v.id].err).length;
  // Something is in line and nothing at all is being worked on: only this screen's own watching can say for how long.
  const idle = lines.some(l => l.row?.status === "queued") && !lines.some(l => l.row?.status === "rendering");
  useEffect(() => { setIdleSince(t => idle ? t || Date.now() : 0); }, [idle]);

  function more() {
    const next = rest.slice(0, BATCH);
    setUpTo(n => Math.max(n, videos!.indexOf(next[next.length - 1]) + 1)); void check(next);
  }
  async function again(l: Line) {
    if (going.current.has(l.key)) return;
    going.current.add(l.key);
    setSent(s => ({ ...s, [l.key]: "sending" }));
    try {
      const r = await owner<{ queued?: boolean }>({ action: "owner-retry", contentVideoId: l.v.upload!.id, jobId: l.row!.id });
      if (!r?.queued) throw new Error("The render queue did not confirm it. Check again.");
      if (gone.current) return;
      setSent(s => ({ ...s, [l.key]: "" })); await check([l.v], true);
    } catch (e) { setSent(s => ({ ...s, [l.key]: e instanceof Error ? e.message : "That didn't go through. Try again." })); }
    finally { going.current.delete(l.key); }
  }
  const item = (l: Line) => {
    const busy = sent[l.key] === "sending", retry = l.r.state === "failed" && !!l.row && l.check?.retry === true;
    return <li key={l.key} className={"hl-item " + l.r.state}>
      <b>{l.v.title || l.v.upload?.name || "Untitled video"}{l.version ? <small>{l.version}</small> : null}</b>
      <p className="hl-head">{l.r.head}</p>
      {l.r.detail ? <p>{l.r.detail}</p> : null}
      {l.r.raw ? <p className="hl-raw">{l.r.raw}</p> : null}
      {l.r.next ? <p>{l.r.next}</p> : null}
      {l.r.state === "failed" && l.row && !retry ? <p>{l.check?.why || (kit === "no" ? "Rendering it again from here needs a server update that isn't live yet. You can tell the team under Decisions." : "The Lab couldn't ask whether it can render again. Check again in a moment.")}</p> : null}
      {retry ? <p>Rendering again uses the same plan and the saved footage. No AI credits are used.</p> : null}
      {sent[l.key] && !busy ? <p role="alert" className="warn">{sent[l.key]}</p> : null}
      <div className="hl-row">{retry ? <button className="btn" disabled={busy || checking} onClick={() => void again(l)}>{busy ? "Sending…" : "Render again"}</button> : null}
        <button className="btn ghost" onClick={() => onOpen(l.v.id)}>Open the video</button></div>
    </li>;
  };
  const group = (title: string, list: Line[], note?: ReactNode) => list.length ? <section className="hl-group"><h3>{title} <span className="count">{list.length}</span></h3>{note}<ul>{list.map(item)}</ul></section> : null;

  return <section className="health">
    <h2>Health</h2>
    <p className="meta" role="status">{videos === null ? err ? "" : "Loading your videos…" : !videos.length ? "No uploaded videos are waiting on a render." :
      checking ? `Checking… ${checked} of ${videos.length} done.` : `Checked ${checked} of ${videos.length} videos that aren't posted${at ? ` at ${clock(at)}` : ""}.`}</p>
    {err ? <p className="warn" role="alert">{err}</p> : null}
    {lines.length ? <dl className="hl-sum">{([["Rendering", rendering, "mind"], ["Waiting", waiting, "speed"], ["Stuck", stuck, "undo"], ["Failed", failed, "close"]] as const).map(([k, list, icon]) =>
      <div key={k} className={list.length && (k === "Stuck" || k === "Failed") ? "bad" : ""}><dt><Icon n={icon} size={18} />{k}</dt><dd>{list.length}</dd></div>)}</dl> : null}
    <div className="hl-row">
      {checking ? <button className="btn ghost" onClick={stop}>Stop checking</button> : <button className="btn ghost" onClick={() => void start(true)}>Check again</button>}
      {!checking && rest.length && videos ? <button className="btn ghost" onClick={more}>Check {Math.min(BATCH, rest.length)} more</button> : null}
    </div>
    {idle && idleSince && now - idleSince >= IDLE ? <p className="say">Nothing in line has been picked up since {clock(idleSince)}. The worker looks for work about every 20 seconds, so it may be off, or busy with a video not checked here.</p> : null}
    {missed.length ? <section className="hl-group"><h3>Couldn't check <span className="count">{missed.length}</span></h3><ul>{missed.map(v => <li key={v.id} className="hl-item unsure"><b>{v.title || "Untitled video"}</b><p>{seen[v.id].rows ? "The last look didn't get an answer, so what's shown here may be old." : "The Lab couldn't get this one's renders."}</p><p className="hl-raw">{seen[v.id].err}</p>
      <div className="hl-row"><button className="btn ghost" disabled={checking} onClick={() => void check([v])}>Try this one again</button></div></li>)}</ul></section> : null}
    {group("Failed", failed)}{group("Stuck", stuck)}{group("Can't tell", unsure)}{group("Rendering now", rendering)}{group("Waiting", waiting)}
    {videos?.length && !checking && at && !failed.length && !stuck.length && !unsure.length && !missed.length ? <p className="hl-none">{checked < videos.length ? `Nothing failed or stuck in the ${checked} checked so far.` : `Nothing failed or stuck in ${checked === 1 ? "the 1 video" : `the ${checked} videos`} checked.`}</p> : null}
    {removed.length ? <p className="meta">{removed.length} {removed.length === 1 ? "version was" : "versions were"} removed on purpose. Nothing to fix.</p> : null}

    {checking && !at ? <p className="meta wait">Team check-ins and AI clips show once this is done.</p> : null}
    <section className="hl-group"><h3>Team check-ins</h3>
      {team === "err" ? <p className="warn">Couldn't load the check-ins.</p> : !team ? <p className="meta">Loading…</p> : <ul className="hl-list">{checkIns(team, now).map(t => <li key={t.id}><span><b>{t.name}</b>{t.note ? <small>{t.note}</small> : null}</span><i className={"hl-tag " + t.tone}>{t.word}</i></li>)}</ul>}
    </section>
    <section className="hl-group"><h3>AI clip requests</h3>
      {clips === "err" ? <p className="warn">Couldn't load the AI clips.</p> : !clips ? <p className="meta">Loading…</p> : <>
        <p className="meta">{clips.balance === null ? "No credit balance recorded." : `Last recorded balance: ${clips.balance} credits.`} Prices and approvals are under AI clips.</p>
        {clips.list.length ? <ul className="hl-list">{clips.list.slice(0, 12).map(d => readClip(d, now)).map(c => <li key={c.id}><span><b>{c.title}</b><small>{c.cost}</small>{c.detail ? <small>{c.detail}</small> : null}</span><i className={"hl-tag " + c.tone}>{c.word}</i></li>)}</ul> : <p className="meta">No clips asked for yet.</p>}
        {clips.list.length > 12 ? <p className="meta">Showing the newest 12 of {clips.list.length}.</p> : null}</>}
    </section>
  </section>;
}
