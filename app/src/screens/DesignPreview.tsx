import { useEffect, useReducer, useRef, useState } from "react";
import { activeBrand, loadBrands, logos } from "../lib/brandStore";
import { SEEDS, type Brand } from "../lib/brands";
import { lookOf, type Design } from "../lib/design";
import { loadPic, picIds, readyFonts, type Pic, type Pics } from "../lib/designDraw";
import { Sheet } from "./DesignBoard";
import "./design.css";

/** The first page of a design, drawn by the same code as the finished picture. */
export function Preview({ d }: { d: Design }) {
  const [ver, bump] = useReducer((n: number) => n + 1, 0), held = useRef(new Map<string, Pic | null>()), first = { ...d, pages: d.pages.slice(0, 1) };
  useEffect(() => {
    let live = true; const again = () => { if (live) bump(); };
    void readyFonts(first).then(again);
    for (const id of picIds(first)) void loadPic(id).then(p => { held.current.set(id, p); again(); }, () => { /* the preview keeps its empty picture spot */ });
    return () => { live = false; };
  }, [d]); // eslint-disable-line react-hooks/exhaustive-deps
  const pics: Pics = id => held.current.get(id) || null;
  return <span style={{ aspectRatio: `${d.w} / ${d.h}` }}><Sheet d={first} i={0} pics={pics} ver={ver} scale={Math.min(1, 420 / Math.max(d.w, d.h))} /></span>;
}

/** Peezy's brands and the one in use on this device. The built-in ones stand in until the saved ones load. Never waits more than 8 seconds; brands that turn up later are still used. */
export function useBrands() {
  const [brands, setBrands] = useState<Brand[]>(SEEDS), [state, setState] = useState<"loading" | "ready" | "bad">("loading"), [tries, setTries] = useState(0);
  useEffect(() => { let live = true; setState("loading"); const late = setTimeout(() => setState("bad"), 8000); loadBrands().then(l => { if (live) { setBrands(l); setState("ready"); } }, () => { if (live) setState("bad"); }).finally(() => clearTimeout(late)); return () => { live = false; clearTimeout(late); }; }, [tries]);
  return { brands, state, brand: brands.find(b => b.id === activeBrand()) || brands[0], retry: () => setTries(n => n + 1) };
}
export const lookFor = (b: Brand) => lookOf(b, logos()[b.id]);
