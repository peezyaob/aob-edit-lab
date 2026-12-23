import { APP_FONTS, VIDEO_FONTS } from "../lib/library.ts";
import "./library.css";

/** Assets, Fonts: what can really be drawn, and where. */
export function Fonts() {
  return <section className="lib"><h2>Fonts</h2>
    <p className="meta">These are all the fonts you can pick in the app. You can't add one here yet.</p>
    <ul className="lib-rows">{APP_FONTS.map(f => <li key={f.id}><p className="lib-font" style={{ font: f.css.replace("$", "26") }}>Your credit is your street rep 720</p><b>{f.name}</b><p>{f.where.join(". ")}.</p></li>)}</ul>
    <h2>In videos the AI Director makes</h2>
    <p className="meta">Those are made on a server with its own fonts, so your brand fonts don't reach them. The app doesn't have these two, so there is no sample here.</p>
    <ul className="lib-rows">{VIDEO_FONTS.map(f => <li key={f.name}><b>{f.name}</b><p>{f.where}.</p></li>)}</ul>
  </section>;
}
