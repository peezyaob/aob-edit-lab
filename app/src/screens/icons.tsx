// The Studio's own line icons, drawn on a 24px grid. One stroke weight everywhere.
const P: Record<string, string> = {
  home: "M4 11.5 12 4l8 7.5M6 10v9h4v-5h4v5h4v-9", projects: "M4 6h16v12H4zM4 10h16M8 6l-2 4M13 6l-2 4M18 6l-2 4", assets: "M12 4l8 4-8 4-8-4zM4 12l8 4 8-4M4 16l8 4 8-4",
  mind: "M12 4v3M12 17v3M4 12h3M17 12h3M6.5 6.5l2 2M15.5 15.5l2 2M17.5 6.5l-2 2M8.5 15.5l-2 2M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5", plus: "M12 5v14M5 12h14",
  edit: "M6 4v16M18 4v16M6 8h12M6 16h12", audio: "M4 10v4M8 7v10M12 4v16M16 8v8M20 10v4", text: "M5 6h14M12 6v13M9 19h6", captions: "M4 6h16v12H4zM7 14h4M13 14h4M7 10.5h2M11 10.5h6",
  graphics: "M4 4h9v9H4zM15.5 11a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9", motion: "M4 18C8 18 8 6 12 6s4 12 8 12M4 18h.01M20 18h.01M12 6h.01", effects: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM18.5 15.5v5M16 18h5",
  transitions: "M4 5h7v14H4zM13 5l7 7-7 7z", color: "M12 4a8 8 0 1 0 0 16zM12 4a8 8 0 0 1 0 16M12 8h7M12 12h8M12 16h7", speed: "M4.5 17a8.5 8.5 0 1 1 15 0M12 14l4-5", ai: "M7 4h10v5a5 5 0 0 1-10 0zM12 14v3M8 20h8M10 7.5h.01M14 7.5h.01",
  canvas: "M7 3v14h14M3 7h14v14", split: "M12 3v18M4 8h5v8H4M20 8h-5v8h5", trash: "M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5", copy: "M8 8h12v12H8zM16 8V4H4v12h4", lock: "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3", unlock: "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 6.8-1.2",
  eye: "M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6M12 9.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4", hide: "M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6M4 4l16 16", left: "M14 6l-6 6 6 6", right: "M10 6l6 6-6 6", back: "M15 5l-7 7 7 7", undo: "M8 5L4 9l4 4M4 9h10a5.5 5.5 0 0 1 0 11h-3", redo: "M16 5l4 4-4 4M20 9H10a5.5 5.5 0 0 0 0 11h3",
  key: "M12 5l7 7-7 7-7-7z", marker: "M7 4h10v15l-5-4-5 4z", full: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5", shrink: "M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5", front: "M9 9h11v11H9zM15 5H4v11", close: "M6 6l12 12M18 6L6 18", mic: "M12 4a3 3 0 0 1 3 3v4a3 3 0 0 1-6 0V7a3 3 0 0 1 3-3M6 11a6 6 0 0 0 12 0M12 17v3",
  music: "M9 18a2.5 2.5 0 1 1-2.5-2.5H9zM9 17V6l10-2v11M19 16a2.5 2.5 0 1 1-2.5-2.5H19z", image: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9h.01", video: "M4 6h11v12H4zM15 10l5-3v10l-5-3", in: "M6 4v16M10 12h10M14 8l-4 4 4 4", out: "M18 4v16M14 12H4M10 8l4 4-4 4", guides: "M7 3h10v18H7zM9.5 6.5h5v9h-5z", compare: "M12 3v18M4 6h5v12H4M15 6h5v12h-5z",
  play: "M8 5v14l11-7z", script: "M6 3h9l4 4v14H6zM9 11h7M9 15h7M9 7h3", carousel: "M7 5h10v14H7zM3 8v8M21 8v8", upload: "M12 16V4M7 9l5-5 5 5M4 16v4h16v-4", record: "M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5", calendar: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4", idea: "M9 17h6M10 20h4M8 14a6 6 0 1 1 8 0v3H8z", search: "M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13M15.5 15.5 20 20", chart: "M4 20h16M7 16v-5M12 16V6M17 16v-8", team: "M9 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6M3 19c0-3.5 2.5-5 6-5s6 1.5 6 5M16 5.5a3 3 0 0 1 0 5.5M17.5 14.3c2.2.5 3.5 2 3.5 4.7", check: "M5 12.5l4.5 4.5L19 7",
};
export type IconName = keyof typeof P;
export function Icon({ n, size = 24 }: { n: string; size?: number }) {
  return <svg className="ico" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={P[n] || P.effects} /></svg>;
}
