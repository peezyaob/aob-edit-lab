// Decide (12 features #5, approved 2026-12-22): every decision waiting on Peezy, in one list.
// Same rules as Today's "needs you" items (Today.tsx); no new fields, nothing written.
// "Later" only hides a card on this device until tomorrow (localStorage), it never changes data.
type V = { id: string; title?: string; stage?: string; turn?: string; directorStatus?: string; retest?: { approved?: unknown; approveUrl?: unknown } } & Record<string, unknown>;
type D = { id: string } & Record<string, unknown>;

export type Decision = { key: string; kind: "video" | "carousel" | "scripts"; title: string; what: string; blocks: string; mins: number; videoId?: string; carouselId?: string };

const https = (x: unknown) => typeof x === "string" && x.startsWith("https://");

export function decisionsOf(videos: V[], cars: D[], scripts: D[]): Decision[] {
  const out: Decision[] = [];
  for (const v of videos) {
    const title = String(v.title || "Untitled video");
    if (v.directorStatus === "needs_retry") { out.push({ key: "v-retry-" + v.id, kind: "video", title, what: "Try the AI Director again", blocks: "Blocks the edit", mins: 1, videoId: v.id }); continue; }
    if (v.turn === "you" && v.stage !== "posted" && v.stage !== "dropped") {
      const [what, blocks, mins] = v.stage === "variants" ? ["Pick the version to post", "Blocks posting", 3]
        : v.stage === "review" ? ["Watch the edit and approve it", "Blocks the final versions", 5]
        : v.stage === "cut" ? ["Approve the cut", "Blocks the edit", 4] : ["Approve the storyboard", "Blocks filming", 4];
      out.push({ key: `v-${v.stage}-${v.id}`, kind: "video", title, what, blocks, mins, videoId: v.id });
    }
    if (v.retest && !v.retest.approved && https(v.retest.approveUrl))
      out.push({ key: "v-retest-" + v.id, kind: "video", title, what: "Approve the tighter cut", blocks: "Blocks the retest", mins: 2, videoId: v.id });
  }
  for (const c of cars) if (!c.pickedVersion && c.status !== "posted" && c.status !== "skipped")
    out.push({ key: "c-" + c.id, kind: "carousel", title: String(c.title || "Carousel"), what: "Pick a carousel version", blocks: "Blocks posting", mins: 2, carouselId: c.id });
  const live = scripts.filter(s => s.status === "new");
  const fix = live.filter(s => (s.gate as { verdict?: string } | undefined)?.verdict === "FIX").length;
  const waiting = live.filter(s => !s.approved).length;
  if (fix) out.push({ key: "s-fix", kind: "scripts", title: fix === 1 ? "1 script" : `${fix} scripts`, what: "Read the suggested fixes", blocks: "Blocks filming", mins: fix * 2 });
  if (waiting) out.push({ key: "s-approve", kind: "scripts", title: waiting === 1 ? "1 script" : `${waiting} scripts`, what: "Approve to film", blocks: "Blocks filming", mins: waiting });
  return out;
}

/** Cards hidden with "Later" stay hidden until the end of the local day they were hidden. */
export function visible(list: Decision[], later: Record<string, number>, now = Date.now()): Decision[] {
  return list.filter(d => !(later[d.key] > now));
}
export function endOfDay(now = new Date()): number {
  const d = new Date(now); d.setHours(23, 59, 59, 999); return d.getTime();
}
