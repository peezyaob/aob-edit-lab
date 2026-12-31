import { sendSong, useSending } from "./clips";
import { SHOWS, type Song, type Work } from "./modes";
import { NAMELESS, Words } from "./parts";
import type { Post } from "./posts";
import type { Lab } from "./Room";

// What only a music video has (Peezy's answers, 2026-12-31): the finished song, whose it is, and which lyrics go on screen.
const minutes = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const songOf = (post: Post, w: Work): Song => w.song || { artist: "", title: post.title === NAMELESS ? "" : post.title.slice(0, 80), words: "", show: "all" };
export const songKey = (id: string) => id + ".song";

export function SongDesk({ lab, post, w, set }: { lab: Lab; post: Post; w: Work; set: (how: (w: Work) => Partial<Work>) => Promise<boolean> }) {
  const song = songOf(post, w), sending = useSending(songKey(post.id)), put = (p: Partial<Song>) => set(now => ({ song: { ...songOf(post, now), ...p } }));
  const pick = (label: string, className: string) => <label className={className}>{label}<input type="file" accept="audio/*,.mp3,.m4a,.wav,.aac" onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void sendSong(songKey(post.id), f, put); }} /></label>;
  return <>
    {sending?.wrong ? <div className="paper" role="alert"><p>{sending.wrong}</p>{pick("Pick the song", "line-btn r-file")}</div>
      : sending ? <div className="sending"><p role="status">{sending.text}, {Math.floor(sending.part * 100)}%. Keep the Lab open.</p><progress max={1} value={sending.part} aria-label="Upload" /></div>
      : song.path ? <p className="sending">{song.name || "Your song"}{song.secs ? `, ${minutes(song.secs)}` : ""} {pick("Change it", "r-text r-file")}</p> : pick("Add the finished song", "gold r-file")}
    <div className="whose"><Words id={post.id + ".song.artist"} saved={song.artist} name="Artist" hint="Artist" rows={1} mic={false} save={artist => put({ artist: artist.replace(/\s+/g, " ").slice(0, 80) })} lab={lab} />
      <Words id={post.id + ".song.title"} saved={song.title} name="Song title" hint="Song title" rows={1} mic={false} save={title => put({ title: title.replace(/\s+/g, " ").slice(0, 80) })} lab={lab} /></div>
    <div className="r-own"><b>Lyrics on screen</b><div className="pair" role="group" aria-label="Lyrics on screen">{SHOWS.map(s => <button key={s.id} aria-pressed={song.show === s.id} onClick={() => void put({ show: s.id })}>{s.name}</button>)}</div></div>
    <Words id={post.id + ".song.words"} saved={song.words} name="Lyrics" hint="Paste the lyrics, one line for each bar" rows={5} mic={false} save={words => put({ words })} lab={lab} /></>;
}
/** The few things that decide if a music video can be cut well at all. */
export const FilmTips = () => <p className="tips">Play the song loud, right next to the camera but out of the shot. Do the whole song every take, camera sideways. Film B-roll at 60 frames a second if you can, for slow motion.</p>;
