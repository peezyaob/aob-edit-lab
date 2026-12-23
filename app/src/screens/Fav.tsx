import { useState } from "react";
import { favorites, isFavorite, toggleFavorite, type FavKind, type Favorite } from "../lib/library.ts";
import { Icon } from "./icons";
import "./library.css";

/** The favorites on this browser, and one way to change them. */
export function useFavorites() {
  const [list, setList] = useState(favorites), [full, setFull] = useState(false);
  return { list, full, flip: (f: Omit<Favorite, "at">) => { setFull(!toggleFavorite(f)); setList(favorites()); } };
}
export type Favs = ReturnType<typeof useFavorites>;
export function Fav({ favs, kind, id, name }: { favs: Favs; kind: FavKind; id: string; name: string }) {
  const on = isFavorite(favs.list, kind, id);
  return <button className="icon-btn fav" aria-pressed={on} aria-label={`Favorite ${name}`} onClick={() => favs.flip({ kind, id, name })}><Icon n="marker" size={20} /></button>;
}
export const FavFull = ({ favs }: { favs: Favs }) => favs.full ? <p className="warn" role="alert">This browser would not keep that favorite. Its storage may be full or turned off.</p> : null;
