import { Assistant } from "./screens/Assistant";
import type { Where } from "./lib/assistant";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { sb } from "./lib/supabase";
import { SignIn } from "./screens/SignIn";
import { Projects, type LibraryFilter } from "./screens/Projects";
import { Home, type Go } from "./vault/Home";
import { at, DOCK, hashOf, partsOf, placeName, readHash, spotFor, spotOf, videoIn, type Part as Screen, type Place, type Spot } from "./vault/place";
import { useRoom } from "./room/Room";
import type { DesignAsk } from "./screens/Campaign";
import type { DesignStart } from "./screens/Design";
import type { Part } from "./screens/ScriptStudio";
import { dropStills } from "./lib/stills";
import { Icon } from "./screens/icons";
import { CreateSheet } from "./screens/CreateSheet";
import { PhoneFiles, type PhoneClip } from "./screens/PhoneEdits";
import { Opening, Wordmark } from "./screens/Brand";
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
const lazyOf = <T extends string>(get: () => Promise<Record<T, React.ComponentType<any>>>, name: T) => lazy(() => get().then(m => ({ default: m[name] })).catch(() => ({ default: ScreenUnavailable })));
const Library = lazyOf(() => import("./vault/Library"), "Library"), Deals = lazyOf(() => import("./vault/Deals"), "Deals"), RoomCalendar = lazyOf(() => import("./vault/Calendar"), "Calendar"), RoomFilm = lazyOf(() => import("./room/Film"), "Film"), RoomEdit = lazyOf(() => import("./room/Edit"), "Edit"), RoomTalk = lazyOf(() => import("./room/Talk"), "Talk"), RoomBrain = lazyOf(() => import("./room/Brain"), "Brain");
const Works = lazyOf(() => import("./vault/Works"), "Works"), RoomProjects = lazyOf(() => import("./vault/RoomProjects"), "RoomProjects"), NewVideo = lazyOf(() => import("./vault/NewVideo"), "NewVideo"), Hooks = lazyOf(() => import("./vault/Hooks"), "Hooks"), Niche = lazyOf(() => import("./vault/Niche"), "Niche"), Ads = lazyOf(() => import("./vault/Ads"), "Ads");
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

/** Screens that name themselves, so the shell doesn't name them twice. */
const OWN_NAME: (Screen | "")[] = ["month", "footage"];

function AccountWorkspace() {
  const room = useRoom(), lab = { ...room.lab, edit: (c: PhoneClip) => setPhone(c) };
  const [spot, setSpot] = useState<Spot>(() => readHash(location.hash)), { place, part, id } = spot;
  const [open, setOpenRaw] = useState<Video | null>(null);
  const [results, setResults] = useState<Video[] | null>(null);
  const [uploading, setUploading] = useState<"" | "clip" | "music">(() => location.hash === "#upload" ? "clip" : ""), [into, setInto] = useState<Video | null>(null); // into: the project this upload is for
  const [designing, setDesigning] = useState<{ ask?: DesignAsk; start?: DesignStart } | null>(null);
  const [phone, setPhone] = useState<PhoneClip | null>(null);
  const [creating, setCreating] = useState(false), [starting, setStarting] = useState<"" | "project" | "scenes">(""), [finding, setFinding] = useState(false), [asked, setAsked] = useState(""); // asked: the search to come back to
  const [campaign, setCampaign] = useState(false); // the open project comes back on its campaign
  const [wish, setWish] = useState(""); // words for the change box of the project being opened
  const scroll = useRef(0), findBtn = useRef<HTMLButtonElement>(null), makeBtn = useRef<HTMLButtonElement>(null);
  /** Every move writes the address, so Back and a saved link both work. */
  const visit = (to: Spot) => { setOpenRaw(null); setSpot(to); if (location.hash !== hashOf(to)) history.pushState(null, "", hashOf(to)); };
  const show = (screen: Screen, id = "") => visit(spotOf(screen, id));
  // Remember the list position and the last project, and come back to the same place.
  const setOpen = (v: Video | null) => {
    setWish(""); setCampaign(false);
    if (v) { scroll.current = window.scrollY; try { localStorage.setItem("studio.lastOpen", v.id); } catch { /* private mode */ } window.scrollTo(0, 0); }
    setOpenRaw(v);
    if (v) { if (videoIn(location.hash) !== v.id) history.pushState(null, "", "#video/" + v.id); } else if (location.hash !== hashOf(spot)) history.replaceState(null, "", hashOf(spot));
    if (!v) requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, scroll.current)));
  };
  const [again, setAgain] = useState(0); // opening the project that is already open shows its newest copy
  async function openById(id: string) {
    forget();
    const v = (await loadVideos().catch(() => [])).find(x => x.id === id);
    if (!v) return false;
    setUploading(""); setDesigning(null); setSpot(at("create")); setOpen(v); setAgain(n => n + 1);
    return true;
  }
  const openRef = useRef(openById); openRef.current = openById;
  const openNow = useRef(open); openNow.current = open;
  useEffect(() => {
    const moved = () => { const v = videoIn(location.hash); if (v) { if (openNow.current?.id !== v) void openRef.current(v).then(ok => { if (!ok) setSpot(at("create")); }); return; } setUploading(""); setDesigning(null); setOpenRaw(null); setSpot(readHash(location.hash)); };
    if (videoIn(location.hash)) moved();
    addEventListener("hashchange", moved); addEventListener("popstate", moved);
    return () => { removeEventListener("hashchange", moved); removeEventListener("popstate", moved); };
  }, []);
  const [filter, setFilter] = useState<LibraryFilter>({ query: "", status: "" });
  const [unread, setUnread] = useState(0);
  const onUnread = useCallback((n: number) => setUnread(n), []);
  // Decisions badge: unread messages plus decisions waiting on you. Later-hidden cards count once the tab opens.
  useEffect(() => {
    Promise.all([loadInbox(), loadVideos(), loadCollection("carousels"), loadCollection("scripts")])
      .then(([m, v, c, s]) => setUnread(m.filter(x => !x.read).length + decisionsOf(v as never, c, s).length), () => {});
  }, []);
  useEffect(() => { window.scrollTo(0, 0); }, [place, part, id]);
  const [resultsErr, setResultsErr] = useState(false), [tries, setTries] = useState(0);
  useEffect(() => {
    if (part !== "growth" && part !== "works") return; let live = true; setResultsErr(false);
    loadVideos().then(v => { if (live) setResults(v); }, () => { if (live) setResultsErr(true); });
    return () => { live = false; };
  }, [part, tries]);
  const shell = !uploading && !open && !designing;
  // On a computer the menu sits at the side, so it can stay while a project is open.
  const wide = useWide(), menu = shell || (wide && !!open && !uploading && !designing);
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
  const toCarousel = (id?: string) => { show("carousels"); if (id) setCarFocus(f => ({ id, n: (f?.n || 0) + 1 })); };
  const toScript = (id: string, filmed = false, part?: Part) => { setWrite(0); show("scripts"); setFocus(f => ({ id, filmed, part, n: (f?.n || 0) + 1 })); };
  const toScenes = (id: string, filmed: boolean) => { setOpenRaw(null); toScript(id, filmed, "scenes"); };
  /** A new video always starts on the New video screen. `to`: a card already waiting for its footage keeps the older upload. */
  const upload = (kind: "clip" | "music", to?: Video) => { window.scrollTo(0, 0); setInto(to || null); setOpenRaw(null); setUploading(kind); };
  const under = useRef(0), endDesign = () => { setDesigning(null); requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, under.current))); };
  const design = (ask?: DesignAsk, start?: DesignStart) => { under.current = window.scrollY; window.scrollTo(0, 0); setWish(""); setUploading(""); setDesigning({ ask, start }); }, designAt = (start?: DesignStart) => design(undefined, start);
  const go: Go = (t, v, c) => { if (t === "plan") toCarousel(c); else if (t === "calendar") show("plan"); else if (t === "postkit" || t === "scripts") show(t); else if (t === "inbox") show("decide"); else if (t === "studio" || t === "team") show("team"); else if (v) setOpen(v); else show("projects"); };
  const sending = useRef(false); // a note or idea on its way from the search: closing it now would lose the words if it fails
  const endFind = () => { setAsked(""); setFinding(false); findBtn.current?.focus(); };
  function goTo(to: Where) {
    setAsked(""); setFinding(false);
    const there = spotFor(to);
    if (there) { if (to === "scripts") setWrite(0); visit(there); }
    else if (to === "upload" || to === "music") upload(to === "music" ? "music" : "clip");
    else if (to === "script") { show("scripts"); setWrite(n => n + 1); }
    else if (to === "design") design(); else if (to === "start") setStarting("project"); else if (to === "scenes") setStarting("scenes"); else if (to === "thumbnail") designAt({ kind: "thumbnail" }); else if (to === "create") setCreating(true);
  }
  // Moving to another screen: a screen reader and the keyboard start at its top, unless something there took focus.
  const here = uploading || (designing ? "design" : open ? "open" + open.id : place + part + id), screen = useRef<HTMLDivElement>(null), lastSpot = useRef(here);
  useEffect(() => { if (lastSpot.current === here) return; lastSpot.current = here; if (document.activeElement === document.body) screen.current?.focus({ preventScroll: true }); }, [here]);
  // Create can hand over to Start a project; when both are closed, focus goes back to the button that opened them.
  const sheets = creating || !!starting, had = useRef(false);
  useEffect(() => { if (had.current && !sheets && menu && document.activeElement === document.body) makeBtn.current?.focus(); had.current = sheets; }, [sheets, menu]);
  const working = place === "create" && part === "projects" && !!id; // one Cinematic, Yap or Music project is open
  const name = partsOf(place).find(x => x[0] === part)?.[1] || "", titled = !shell || place === "home" || working || OWN_NAME.includes(part) || part === "talk" && id ? "" : name;
  useEffect(() => { document.title = (open ? open.title || "Project" : working ? lab.posts.find(p => p.id === id)?.title || "Project" : name || "Home") + " | AOB Edit Lab"; }, [open, working, name, id, lab.posts]);
  /** The Cinematic records load once for the whole app. A failure is said where they are needed, never shown as empty. */
  const inRoom = (screen: React.ReactNode) => <div className="room">{room.state === "ready" ? screen : room.state === "bad" ? <div className="r-empty" role="alert"><h2>Your projects didn't load</h2><p>Check your connection.</p><button className="gold" onClick={room.load}>Try again</button></div> : <Loading />}</div>;
  const tools = <><button ref={findBtn} className="icon-btn" aria-label="Search your Lab" title="Search your Lab ( / )" aria-expanded={finding} onClick={() => { if (finding && sending.current) return; setAsked(""); if (!shell) visit(spot); setFinding(!finding); }}><Icon n={finding ? "close" : "search"} /></button>
    <button className="icon-btn bell" aria-label={unread ? `Decisions and messages, ${unread} waiting` : "Decisions and messages"} onClick={() => show("decide")}><Icon n="bell" />{unread ? <i aria-hidden="true" /> : null}</button>
    <button className="av" aria-label="Voice and preferences" onClick={() => show("prefs")}>P</button></>;

  if (phone) return <Suspense fallback={<Loading />}><Editor local fx={phone.fx} sound={phone.sound} videoId={"phone-" + phone.id} versionIndex={0} versionName={phone.name} renderId={"phone-" + phone.id} url={phone.url}
    onBack={() => { URL.revokeObjectURL(phone.url); setPhone(null); }} /></Suspense>;
  return (
    <main className={"shell at-" + (shell ? place : "work")}>
      {shell && !wide ? <header className="bar"><button className="brand" aria-label="Home" onClick={() => visit(at("home"))}><Wordmark /></button>{tools}</header> : null}
      <Offline />
      {shell && finding ? <Assistant sending={sending} words={asked} onClose={endFind} onGo={goTo} onDesign={(id, q) => { setAsked(q); designAt({ open: id }); }} onVideo={(v, words) => { setFinding(false); setSpot(at("create")); setOpen(v); setWish(words || ""); }}
        onScript={(id, filmed) => { setFinding(false); toScript(id, filmed); }} onCarousel={id => { setFinding(false); toCarousel(id); }} /> : null}
      {shell && place !== "home" && !working ? <nav className="parts" aria-label={placeName(place)}>{partsOf(place).map(([x, label]) =>
        <button key={x} aria-current={part === x ? "page" : undefined} onClick={() => show(x)} ref={el => { if (el && part === x) el.parentElement!.scrollTo({ left: el.offsetLeft - 60 }); }}>{label}{x === "decide" && unread ? <small aria-label={unread + " waiting"}>{unread > 99 ? "99+" : unread}</small> : null}</button>)}</nav> : null}
      <Suspense fallback={<Loading />}>
        <div className="screen" key={here} ref={screen} tabIndex={-1}>
        {titled ? <div className="page-top"><h1 className="page-h">{titled}</h1>{place === "create" ? <button ref={makeBtn} className="make" aria-haspopup="dialog" onClick={() => setCreating(true)}><Icon n="plus" size={22} />New</button> : null}</div>
          : shell && place !== "home" ? null : <h1 className="sr-only">{uploading ? into ? "Upload" : "New video" : designing ? "Design" : open ? open.title || "Project" : "Home"}</h1>}
        {uploading && !into ? inRoom(<NewVideo lab={lab} kind={uploading === "music" ? "music" : "cinematic"} onBack={() => setUploading("")} onOpen={(x: string) => { setUploading(""); show("projects", x); }} />)
          : uploading ? <Upload music={uploading === "music"} into={into} onBack={() => { setUploading(""); if (into) setOpen(into); }} onDone={openById} />
          : designing ? <Design ask={designing.ask} start={designing.start} onBack={endDesign} />
          : open ? <Project key={again} video={open} words={wish} campaign={campaign} onBack={() => setOpen(null)} onUpload={v => upload("clip", v)} onHealth={() => show("health")} onDesign={(ask, now) => { setOpenRaw(now); setCampaign(true); if (ask.open) designAt({ open: ask.open }); else design(ask); }} onCarousel={id => { setOpenRaw(null); toCarousel(id); }} onScript={(id, filmed) => { setOpenRaw(null); toScript(id, filmed); }} />
          : place === "home" ? <Home room={room} go={go} onUpload={() => upload("clip")} onNew={() => setCreating(true)} onRoom={x => show("projects", x)} onTalk={() => show("talk")} onGrowth={() => show("growth")} onMonth={() => show("month")} />
          : part === "projects" ? id ? <><button className="back" onClick={() => show("projects")}><Icon n="left" size={20} />All projects</button>{inRoom(<RoomEdit key={id} lab={lab} id={id} />)}</> : <>{inRoom(<RoomProjects lab={lab} onOpen={(x: string) => show("projects", x)} />)}<h2 className="rp-h">Earlier uploads</h2><Projects onScript={x => x ? toScript(x) : show("scripts")} onOpen={setOpen} onUpload={() => upload("clip")} filter={filter} onFilter={setFilter} onResults={() => show("growth")} /></>
          : part === "talk" ? inRoom(<RoomTalk key={id} lab={lab} id={id} />)
          : part === "scripts" ? <><Scripts focus={focus} write={write} onWritten={() => setWrite(0)} /><Ideas /></>
          : part === "hooks" ? inRoom(<Hooks lab={lab} onOpen={(x: string) => show("projects", x)} />)
          : part === "postkit" ? <PostKit /> : part === "designs" ? <Designs onDesign={designAt} />
          : part === "templates" ? <Templates onDesign={designAt} onBrand={() => show("prefs")} onVideos={() => show("projects")} />
          : part === "month" ? inRoom(<RoomCalendar lab={lab} />) : part === "film" ? inRoom(<RoomFilm lab={lab} />)
          : part === "carousels" ? <Plan key="carousels" part="carousels" focus={carFocus} /> : part === "plan" ? <Plan key="calendar" part="calendar" /> : part === "footage" ? inRoom(<Library lab={lab} onOpen={setOpen} onAdd={() => upload("clip")} />)
          : part === "effects" ? <Effects onPhone={setPhone} /> : part === "sounds" ? <Sounds onPhone={setPhone} /> : part === "presets" ? <Presets onDesign={designAt} /> : part === "fonts" ? <Fonts /> : part === "phone" ? <PhoneFiles onEdit={setPhone} />
          : part === "favorites" ? <Favorites onDesign={designAt} onPhone={setPhone} onPart={(x: string) => { const to = spotFor(x as Where); if (to) visit(to); }} />
          : part === "mine" ? inRoom(<RoomBrain lab={lab} id={id} />) : part === "color" ? inRoom(<RoomBrain lab={lab} id="color" />)
          : part === "prefs" ? <><YourStudio only={["house", "rot", "guides"]} title="Your brand" note="A rule you change here applies from the next video." /><Brands /><Profile /></>
          : part === "decide" ? <><Inbox onUnread={onUnread} onOpen={d => { if (d.videoId) void openById(d.videoId); else if (d.kind === "scripts") show("scripts"); else toCarousel(d.carouselId); }} /><TellTeam /></>
          : part === "growth" || part === "works" ? resultsErr ? <section><p className="warn">Results didn't load. Check your connection.</p><button className="btn ghost" onClick={() => setTries(n => n + 1)}>Try again</button></section> : !results ? <Loading /> : part === "growth" ? <><Results videos={results} onOpen={setOpen} /><Deals lab={lab} /></> : <Works videos={results} lab={lab} onOpen={setOpen} />
          : part === "niche" ? inRoom(<Niche lab={lab} />) : part === "ads" ? <Ads tell={lab.tell} />
          : part === "health" ? <Health onOpen={x => void openById(x)} />
          : part === "team" ? <><Plan key="team" part="team" /><YourStudio only={["team", "learn"]} title="Your team" note="" /></>
          : <YourStudio only={["ai"]} clip={id} title="" note="Nothing is made or charged until you approve its price." />}
        </div>
      </Suspense>
      {menu ? <nav className={shell ? "dockbar" : "dockbar beside"} aria-label="Sections">
        {wide ? <button className="brand" aria-label="Home" onClick={() => visit(at("home"))}><Wordmark /></button> : null}
        {DOCK.map(d => <button key={d[0]} className={"tab" + (place === d[0] ? " on" : "")} aria-current={place === d[0] ? "page" : undefined} onClick={() => visit(at(d[0]))}><Icon n={d[2]} size={24} /><span>{d[1]}</span></button>)}
        {wide ? <div className="dock-end">{tools}</div> : null}
      </nav> : null}
      {room.toast}
      {creating ? <CreateSheet onClose={() => setCreating(false)} onUpload={upload} onPhone={setPhone}
        onScript={() => { show("scripts"); setWrite(n => n + 1); }} onRead={() => { setWrite(0); show("scripts"); }} onClip={() => show("spend")} onDesign={() => { setOpenRaw(null); design(); }}
        onThumbnail={() => { setOpenRaw(null); designAt({ kind: "thumbnail" }); }} onStoryboard={() => setStarting("scenes")} onStart={() => setStarting("project")} onNew={() => show("projects")} /> : null}
      {starting ? <Suspense fallback={null}><StartProject key={starting} onScenes={starting === "scenes" ? toScenes : undefined} onClose={() => setStarting("")} onOpen={openById} onUpload={upload} onScript={() => { show("scripts"); setWrite(n => n + 1); }} /></Suspense> : null}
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
