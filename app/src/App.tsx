import { Assistant } from "./screens/Assistant";
import type { Where } from "./lib/assistant";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { sb } from "./lib/supabase";
import { SignIn } from "./screens/SignIn";
import { Projects, type LibraryFilter } from "./screens/Projects";
import { Today, type Go } from "./screens/Today";
import type { DesignAsk } from "./screens/Campaign";
import type { DesignStart } from "./screens/Design";
import type { Part } from "./screens/ScriptStudio";
import { dropStills } from "./lib/stills";
import { Icon } from "./screens/icons";
import { CreateSheet } from "./screens/CreateSheet";
import { PhoneFiles, type PhoneClip } from "./screens/PhoneEdits";
import { Mark, Opening } from "./screens/Brand";
import { loadInbox } from "./lib/inbox";
import { decisionsOf } from "./lib/decide";
import { loadCollection } from "./lib/studioDocs";
import { forget } from "./lib/cache";
import { loadVideos, type Video } from "./lib/labDocs";

function ScreenUnavailable() {
  return <div role="alert"><p>Couldn’t load this screen. Check your connection and reload.</p>
    <button className="btn wide" onClick={() => location.reload()}>Reload Lab</button></div>;
}

const Editor = lazy(() => import("./screens/Editor").then(m => ({ default: m.Editor })).catch(() => ({ default: ScreenUnavailable })));
const Designs = lazy(() => import("./screens/Designs").then(m => ({ default: m.Designs })).catch(() => ({ default: ScreenUnavailable })));
const Favorites = lazy(() => import("./screens/Favorites").then(m => ({ default: m.Favorites })).catch(() => ({ default: ScreenUnavailable })));
const Templates = lazy(() => import("./screens/Templates").then(m => ({ default: m.Templates })).catch(() => ({ default: ScreenUnavailable })));
const Presets = lazy(() => import("./screens/Presets").then(m => ({ default: m.Presets })).catch(() => ({ default: ScreenUnavailable })));
const Fonts = lazy(() => import("./screens/Fonts").then(m => ({ default: m.Fonts })).catch(() => ({ default: ScreenUnavailable })));
const Effects = lazy(() => import("./screens/Effects").then(m => ({ default: m.Effects })).catch(() => ({ default: ScreenUnavailable })));
const Profile = lazy(() => import("./screens/Profile").then(m => ({ default: m.Profile })).catch(() => ({ default: ScreenUnavailable })));
const Project = lazy(() => import("./screens/Project").then(m => ({ default: m.Project })).catch(() => ({ default: ScreenUnavailable })));
const Upload = lazy(() => import("./screens/Upload").then(m => ({ default: m.Upload })).catch(() => ({ default: ScreenUnavailable })));
const Scripts = lazy(() => import("./screens/Scripts").then(m => ({ default: m.Scripts })).catch(() => ({ default: ScreenUnavailable })));
const YourStudio = lazy(() => import("./screens/YourStudio").then(m => ({ default: m.YourStudio })).catch(() => ({ default: ScreenUnavailable })));
const Ideas = lazy(() => import("./screens/Ideas").then(m => ({ default: m.Ideas })).catch(() => ({ default: ScreenUnavailable })));
const Plan = lazy(() => import("./screens/Plan").then(m => ({ default: m.Plan })).catch(() => ({ default: ScreenUnavailable })));
const PostKit = lazy(() => import("./screens/PostKit").then(m => ({ default: m.PostKit })).catch(() => ({ default: ScreenUnavailable })));
const Sounds = lazy(() => import("./screens/Sounds").then(m => ({ default: m.Sounds })).catch(() => ({ default: ScreenUnavailable })));
const Results = lazy(() => import("./screens/Results").then(m => ({ default: m.Results })).catch(() => ({ default: ScreenUnavailable })));
const Inbox = lazy(() => import("./screens/Inbox").then(m => ({ default: m.Inbox })).catch(() => ({ default: ScreenUnavailable })));
const Design = lazy(() => import("./screens/Design").then(m => ({ default: m.Design })).catch(() => ({ default: ScreenUnavailable })));
const Brands = lazy(() => import("./screens/Brands").then(m => ({ default: m.Brands })).catch(() => ({ default: ScreenUnavailable })));
const StartProject = lazy(() => import("./screens/StartProject").then(m => ({ default: m.StartProject })).catch(() => ({ default: ScreenUnavailable })));
const Health = lazy(() => import("./screens/Health").then(m => ({ default: m.Health })).catch(() => ({ default: ScreenUnavailable })));
const TellTeam = lazy(() => import("./screens/TellTeam").then(m => ({ default: m.TellTeam })).catch(() => ({ default: ScreenUnavailable })));

export function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined), was = useRef(false);
  if (session) was.current = true; // signed in earlier on this page, so the sign-in screen says why it is back

  useEffect(() => {
    sb.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = sb.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  // Stills of private footage belong to one person: a different sign-in on this browser starts clean.
  const uid = session?.user.id;
  useEffect(() => { if (!uid) return; try { const was = localStorage.getItem("studio.lastUser"); if (was && was !== uid) void dropStills(); localStorage.setItem("studio.lastUser", uid); } catch { /* private mode */ } }, [uid]);
  return <><Opening ready={session !== undefined} />{session === undefined ? null : session ? <AccountWorkspace key={session.user.id} /> : <SignIn ended={was.current} />}</>;
}

function Offline() {
  const [off, setOff] = useState(() => typeof navigator !== "undefined" && !navigator.onLine);
  useEffect(() => {
    const on = () => setOff(false), down = () => setOff(true);
    addEventListener("online", on); addEventListener("offline", down);
    return () => { removeEventListener("online", on); removeEventListener("offline", down); };
  }, []);
  return off ? <p className="banner" role="alert">You're offline. Your drafts are kept on this device.</p> : null;
}

type Place = "home" | "projects" | "assets" | "mind";
type ProjectsPart = "videos" | "designs" | "scripts" | "postkit" | "carousels" | "calendar";
type AssetsPart = "brand" | "library" | "effects" | "sounds" | "favorites" | "templates" | "presets" | "fonts" | "phone";
type MindPart = "decide" | "results" | "team" | "spend" | "health";
const PARTS = {
  projects: [["videos", "Videos"], ["scripts", "Scripts"], ["postkit", "Post kit"], ["carousels", "Carousels"], ["designs", "Designs"], ["calendar", "Calendar"]],
  assets: [["brand", "Brand"], ["library", "Library"], ["effects", "Effects"], ["sounds", "Sounds"], ["favorites", "Favorites"], ["templates", "Templates"], ["presets", "Presets"], ["fonts", "Fonts"], ["phone", "This device"]],
  mind: [["decide", "Decisions"], ["results", "Results"], ["team", "Team"], ["spend", "AI clips"], ["health", "Health"]],
} as const;
/** The name over each screen. The second word is set in gold italics. */
const TITLES: Record<string, [string, string]> = { postkit: ["Post", "kit"], phone: ["This", "device"], decide: ["Your", "decisions"], spend: ["AI", "clips"], health: ["Lab", "health"] };
const DOCK: [Place, string, string][] = [["home", "Home", "home"], ["projects", "Projects", "projects"], ["assets", "Assets", "assets"], ["mind", "Intelligence", "mind"]];
/** Old links and home-screen shortcuts keep working. */
function fromHash(): { place: Place; projects?: ProjectsPart; assets?: AssetsPart; mind?: MindPart } {
  switch (location.hash) {
    case "#videos": return { place: "projects", projects: "videos" };
    case "#scripts": return { place: "projects", projects: "scripts" };
    case "#plan": return { place: "projects", projects: "calendar" };
    case "#inbox": return { place: "mind", mind: "decide" };
    case "#studio": return { place: "assets", assets: "brand" };
    default: return { place: "home" };
  }
}

function AccountWorkspace() {
  const [first] = useState(fromHash);
  const [place, setPlace] = useState<Place>(first.place);
  const [projects, setProjects] = useState<ProjectsPart>(first.projects || "videos"), [assets, setAssets] = useState<AssetsPart>(first.assets || "brand"), [mind, setMind] = useState<MindPart>(first.mind || "decide");
  const [open, setOpenRaw] = useState<Video | null>(null);
  const [results, setResults] = useState<Video[] | null>(null);
  const [uploading, setUploading] = useState<"" | "clip" | "music">(() => location.hash === "#upload" ? "clip" : ""), [into, setInto] = useState<Video | null>(null); // into: the project this upload is for
  const [designing, setDesigning] = useState<{ ask?: DesignAsk; start?: DesignStart } | null>(null);
  const [phone, setPhone] = useState<PhoneClip | null>(null);
  const [creating, setCreating] = useState(false), [starting, setStarting] = useState<"" | "project" | "scenes">(""), [finding, setFinding] = useState(false), [asked, setAsked] = useState(""); // asked: the search to come back to
  const [campaign, setCampaign] = useState(false); // the open project comes back on its campaign
  const [wish, setWish] = useState(""); // words for the change box of the project being opened
  const scroll = useRef(0), findBtn = useRef<HTMLButtonElement>(null), makeBtn = useRef<HTMLButtonElement>(null);
  // Remember the list position and the last project, and come back to the same place.
  const setOpen = (v: Video | null) => {
    setWish(""); setCampaign(false);
    if (v) { scroll.current = window.scrollY; try { localStorage.setItem("studio.lastOpen", v.id); } catch { /* private mode */ } window.scrollTo(0, 0); }
    setOpenRaw(v);
    if (!v) requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, scroll.current)));
  };
  const toProjects = (p: ProjectsPart) => { setPlace("projects"); setProjects(p); };
  const [again, setAgain] = useState(0); // opening the project that is already open shows its newest copy
  async function openById(id: string) {
    forget();
    const v = (await loadVideos().catch(() => [])).find(x => x.id === id);
    if (!v) return false;
    setUploading(""); setDesigning(null); toProjects("videos"); setOpen(v); setAgain(n => n + 1);
    return true;
  }
  const [filter, setFilter] = useState<LibraryFilter>({ query: "", status: "" });
  const [unread, setUnread] = useState(0);
  const onUnread = useCallback((n: number) => setUnread(n), []);
  // Decisions badge: unread messages plus decisions waiting on you. Later-hidden cards count once the tab opens.
  useEffect(() => {
    Promise.all([loadInbox(), loadVideos(), loadCollection("carousels"), loadCollection("scripts")])
      .then(([m, v, c, s]) => setUnread(m.filter(x => !x.read).length + decisionsOf(v as never, c, s).length), () => {});
  }, []);
  useEffect(() => { window.scrollTo(0, 0); }, [place, projects, assets, mind]);
  const [resultsErr, setResultsErr] = useState(false), [tries, setTries] = useState(0);
  useEffect(() => {
    if (place !== "mind" || mind !== "results") return; let live = true; setResultsErr(false);
    loadVideos().then(v => { if (live) setResults(v); }, () => { if (live) setResultsErr(true); });
    return () => { live = false; };
  }, [place, mind, tries]);
  const shell = !uploading && !open && !designing;
  // On a computer the menu sits at the side, so it can stay while a project is open.
  const wide = useWide(), menu = shell || (wide && !!open && !uploading && !designing);
  const visit = (p: Place) => { if (open) { setOpen(null); scroll.current = 0; } setPlace(p); };
  useEffect(() => {
    if (!shell || phone) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || (e.target as Element).closest?.("input,textarea,select,[contenteditable]") || document.querySelector("dialog[open],[aria-modal=true]")) return;
      e.preventDefault(); setFinding(true);
    };
    addEventListener("keydown", key); return () => removeEventListener("keydown", key);
  }, [shell, phone]);
  const [focus, setFocus] = useState<{ id: string; filmed: boolean; n: number; part?: Part } | null>(null);
  const [write, setWrite] = useState(0);
  const [carFocus, setCarFocus] = useState<{ id: string; n: number } | null>(null);
  const toCarousel = (id?: string) => { toProjects("carousels"); if (id) setCarFocus(f => ({ id, n: (f?.n || 0) + 1 })); };
  const toScript = (id: string, filmed = false, part?: Part) => { setWrite(0); toProjects("scripts"); setFocus(f => ({ id, filmed, part, n: (f?.n || 0) + 1 })); };
  const toScenes = (id: string, filmed: boolean) => { setOpenRaw(null); toScript(id, filmed, "scenes"); };
  const upload = (kind: "clip" | "music", to?: Video) => { window.scrollTo(0, 0); setInto(to || null); setOpenRaw(null); setUploading(kind); };
  const under = useRef(0), endDesign = () => { setDesigning(null); requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, under.current))); };
  const design = (ask?: DesignAsk, start?: DesignStart) => { under.current = window.scrollY; window.scrollTo(0, 0); setWish(""); setUploading(""); setDesigning({ ask, start }); }, designAt = (start?: DesignStart) => design(undefined, start);
  const go: Go = (t, v, c) => { if (t === "plan") toCarousel(c); else if (t === "calendar" || t === "postkit") toProjects(t); else if (t === "scripts") toProjects("scripts"); else if (t === "inbox") { setPlace("mind"); setMind("decide"); } else if (t === "studio" || t === "team") { setPlace("mind"); setMind("team"); } else toProjects("videos"); if (v) setOpen(v); };
  const sending = useRef(false); // a note or idea on its way from the search: closing it now would lose the words if it fails
  const endFind = () => { setAsked(""); setFinding(false); findBtn.current?.focus(); };
  function goTo(to: Where) {
    setAsked(""); setFinding(false);
    if (to === "home") setPlace("home");
    else if (to === "upload" || to === "music") upload(to === "music" ? "music" : "clip");
    else if (to === "script") { toProjects("scripts"); setWrite(n => n + 1); }
    else if (to === "design") design(); else if (to === "start") setStarting("project"); else if (to === "scenes") setStarting("scenes"); else if (to === "thumbnail") designAt({ kind: "thumbnail" }); else if (to === "create") setCreating(true);
    else if (PARTS.projects.some(x => x[0] === to)) { if (to === "scripts") setWrite(0); toProjects(to as ProjectsPart); }
    else if (PARTS.assets.some(x => x[0] === to)) { setPlace("assets"); setAssets(to as AssetsPart); }
    else { setPlace("mind"); setMind(to as MindPart); }
  }
  // Moving to another screen: a screen reader and the keyboard start at its top, unless something there took focus.
  const spot = uploading || (designing ? "design" : open ? "open" + open.id : place + (place === "home" ? "" : place === "projects" ? projects : place === "assets" ? assets : mind)), screen = useRef<HTMLDivElement>(null), lastSpot = useRef(spot);
  useEffect(() => { if (lastSpot.current === spot) return; lastSpot.current = spot; if (document.activeElement === document.body) screen.current?.focus({ preventScroll: true }); }, [spot]);
  // Create can hand over to Start a project; when both are closed, focus goes back to the button that opened them.
  const sheets = creating || !!starting, had = useRef(false);
  useEffect(() => { if (had.current && !sheets && menu && document.activeElement === document.body) makeBtn.current?.focus(); had.current = sheets; }, [sheets, menu]);
  const part = place === "projects" ? projects : place === "assets" ? assets : mind;
  const titled = uploading || designing || open || place === "home" ? null : TITLES[part] || ["Your", part];
  const setPart = (id: string) => { if (place === "projects") setProjects(id as ProjectsPart); else if (place === "assets") setAssets(id as AssetsPart); else setMind(id as MindPart); };

  const make = <button ref={makeBtn} className="make" aria-label="Create" aria-haspopup="dialog" onClick={() => setCreating(true)}><Icon n="plus" size={28} /><span aria-hidden="true">Create</span></button>;

  if (phone) return <Suspense fallback={<Loading />}><Editor local videoId={"phone-" + phone.id} versionIndex={0} versionName={phone.name} renderId={"phone-" + phone.id} url={phone.url}
    onBack={() => { URL.revokeObjectURL(phone.url); setPhone(null); }} /></Suspense>;
  return (
    <main className={"shell at-" + (shell ? place : "work")}>
      {shell ? <header className="bar">
        <button className="brand" aria-label="Home" onClick={() => setPlace("home")}><Mark /><span>AOB <b>Edit Lab</b></span></button>
        <button ref={findBtn} className="icon-btn" aria-label="Search your Lab" title="Search your Lab ( / )" aria-expanded={finding} onClick={() => { if (finding && sending.current) return; setAsked(""); setFinding(!finding); }}><Icon n={finding ? "close" : "search"} /></button>
        <span className="av" aria-hidden="true">P</span>
      </header> : null}
      <Offline />
      {shell && finding ? <Assistant sending={sending} words={asked} onClose={endFind} onGo={goTo} onDesign={(id, q) => { setAsked(q); designAt({ open: id }); }} onVideo={(v, words) => { setFinding(false); toProjects("videos"); setOpen(v); setWish(words || ""); }}
        onScript={(id, filmed) => { setFinding(false); toScript(id, filmed); }} onCarousel={id => { setFinding(false); toCarousel(id); }} /> : null}
      {shell && place !== "home" ? <nav className="parts" aria-label={DOCK.find(d => d[0] === place)![1]}>{PARTS[place].map(([id, label]) =>
        <button key={id} aria-current={part === id ? "page" : undefined} onClick={() => setPart(id)} ref={el => { if (el && part === id) el.parentElement!.scrollTo({ left: el.offsetLeft - 60 }); }}>{label}{id === "decide" && unread ? <small aria-label={unread + " waiting"}>{unread > 99 ? "99+" : unread}</small> : null}</button>)}</nav> : null}
      <Suspense fallback={<Loading />}>
        <div className="screen" key={spot} ref={screen} tabIndex={-1}>
        {titled ? <p className="kick at">{DOCK.find(d => d[0] === place)![1]}</p> : null}
        <h1 className={titled ? "page-h" : "sr-only"}>{titled ? <>{titled[0]} <i>{titled[1]}</i></> : uploading ? "Upload" : designing ? "Design" : open ? open.title || "Project" : place === "home" ? "Home" : ""}</h1>
        {uploading ? <Upload music={uploading === "music"} into={into} onBack={() => { setUploading(""); if (into) setOpen(into); }} onDone={openById} />
          : designing ? <Design ask={designing.ask} start={designing.start} onBack={endDesign} />
          : open ? <Project key={again} video={open} words={wish} campaign={campaign} onBack={() => setOpen(null)} onUpload={v => upload("clip", v)} onHealth={() => { setOpenRaw(null); setPlace("mind"); setMind("health"); }} onDesign={(ask, now) => { setOpenRaw(now); setCampaign(true); if (ask.open) designAt({ open: ask.open }); else design(ask); }} onCarousel={id => { setOpenRaw(null); toCarousel(id); }} onScript={(id, filmed) => { setOpenRaw(null); toScript(id, filmed); }} />
          : place === "home" ? <Today waiting={unread} onUpload={() => upload("clip")} go={go} />
          : place === "projects" ? projects === "videos" ? <Projects onScript={id => id ? toScript(id) : toProjects("scripts")} onOpen={setOpen} onUpload={() => upload("clip")} filter={filter} onFilter={setFilter} onResults={() => { setPlace("mind"); setMind("results"); }} />
            : projects === "scripts" ? <><Scripts focus={focus} write={write} onWritten={() => setWrite(0)} /><Ideas /></>
            : projects === "postkit" ? <PostKit />
            : projects === "designs" ? <Designs onDesign={designAt} />
            : <Plan key={projects} part={projects} focus={carFocus} />
          : place === "assets" ? assets === "brand" ? <><YourStudio only={["house", "rot", "guides"]} title="Your brand" note="A rule you change here applies from the next video." /><Brands /><Profile /></>
            : assets === "library" ? <Plan key="library" part="library" /> : assets === "effects" ? <Effects /> : assets === "sounds" ? <Sounds />
            : assets === "favorites" ? <Favorites onDesign={designAt} onPhone={setPhone} onPart={setAssets} /> : assets === "templates" ? <Templates onDesign={designAt} onBrand={() => setAssets("brand")} onVideos={() => toProjects("videos")} />
            : assets === "presets" ? <Presets onDesign={designAt} /> : assets === "fonts" ? <Fonts /> : <PhoneFiles onEdit={setPhone} />
          : mind === "decide" ? <><Inbox onUnread={onUnread} onOpen={d => { if (d.videoId) void openById(d.videoId); else if (d.kind === "scripts") toProjects("scripts"); else toCarousel(d.carouselId); }} /><TellTeam /></>
          : mind === "results" ? resultsErr ? <section><p className="warn">Results didn't load. Check your connection.</p><button className="btn ghost" onClick={() => setTries(n => n + 1)}>Try again</button></section> : results ? <Results videos={results} onOpen={setOpen} /> : <Loading />
          : mind === "health" ? <Health onOpen={id => void openById(id)} />
          : mind === "team" ? <><Plan key="team" part="team" /><YourStudio only={["team", "learn"]} title="Your team" note="" /></>
          : <YourStudio only={["ai"]} title="AI clips" note="Nothing is made or charged until you approve its price." />}
        </div>
      </Suspense>
      {menu ? <nav className={shell ? "dockbar" : "dockbar beside"} aria-label="Sections">
        {wide ? make : null}
        {DOCK.slice(0, 2).map(d => <DockTab key={d[0]} d={d} on={place === d[0]} go={visit} />)}
        {wide ? null : make}
        {DOCK.slice(2).map(d => <DockTab key={d[0]} d={d} on={place === d[0]} go={visit} badge={d[0] === "mind" ? unread : 0} />)}
      </nav> : null}
      {creating ? <CreateSheet onClose={() => setCreating(false)} onUpload={upload} onPhone={setPhone}
        onScript={() => { setOpenRaw(null); toProjects("scripts"); setWrite(n => n + 1); }} onRead={() => { setOpenRaw(null); setWrite(0); toProjects("scripts"); }} onClip={() => { setOpenRaw(null); setPlace("mind"); setMind("spend"); }} onDesign={() => { setOpenRaw(null); design(); }}
        onThumbnail={() => { setOpenRaw(null); designAt({ kind: "thumbnail" }); }} onStoryboard={() => setStarting("scenes")} onStart={() => setStarting("project")} /> : null}
      {starting ? <Suspense fallback={null}><StartProject key={starting} onScenes={starting === "scenes" ? toScenes : undefined} onClose={() => setStarting("")} onOpen={openById} onUpload={upload} onScript={() => { setOpenRaw(null); toProjects("scripts"); setWrite(n => n + 1); }} /></Suspense> : null}
    </main>
  );
}
const WIDE = "(min-width:1024px) and (min-height:501px)";
function useWide() {
  const [on, setOn] = useState(() => matchMedia(WIDE).matches);
  useEffect(() => { const m = matchMedia(WIDE), see = () => setOn(m.matches); see(); m.addEventListener("change", see); return () => m.removeEventListener("change", see); }, []);
  return on;
}
const Loading = () => <div className="skel" role="status"><span className="sr-only">Loading</span><i /><i /><i /></div>;
function DockTab({ d, on, go, badge = 0 }: { d: [Place, string, string]; on: boolean; go: (p: Place) => void; badge?: number }) {
  return <button className={on ? "on" : ""} aria-current={on ? "page" : undefined} onClick={() => go(d[0])}><Icon n={d[2]} size={23} /><span>{d[1]}</span>
    {badge ? <small aria-label={badge + " waiting"}>{badge > 99 ? "99+" : badge}</small> : null}</button>;
}
