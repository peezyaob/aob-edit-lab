// Pull a bottom sheet down to close it, the way Escape does: the sheet's own cancel and close handlers decide.
// Listens on a sheet once focus moves into it, so no sheet has to know about this and nothing runs on other screens.
const SHEETS = "dialog.make-sheet", FAR = 110, FAST = .55, BACK = "transform .22s cubic-bezier(.2,.85,.25,1)";
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Words not saved yet: the sheet springs back, and a tap beside it does nothing, so a slip of the thumb can't lose them. */
export const typed = (d: HTMLElement) => [...d.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("textarea,input:not([type]),input[type=text],input[type=url]")].some(x => !!x.value.trim());

function pull(d: HTMLDialogElement) {
  let x = 0, y = 0, t = 0, by = 0, on = false, live = false;
  const set = (v: number, how = "none") => { d.style.transition = how; d.style.transform = v ? `translateY(${v}px)` : ""; };
  d.addEventListener("touchstart", e => {
    if (on) set(0, BACK); // a second finger: put it back
    const el = e.target as HTMLElement; live = e.touches.length === 1 && !el.closest("input,textarea,select"); on = false; by = 0;
    // Only from the top: anywhere else a pull down is a scroll.
    for (let q: HTMLElement | null = el; q && live; q = q === d ? null : q.parentElement) if (q.scrollTop > 0) live = false;
    x = e.touches[0].clientX; y = e.touches[0].clientY; t = e.timeStamp;
  }, { passive: true });
  d.addEventListener("touchmove", e => {
    if (!live) return; const dx = e.touches[0].clientX - x, dy = e.touches[0].clientY - y;
    if (!on) { if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return; if (dy < Math.abs(dx)) { live = false; return; } on = true; }
    if (e.cancelable) e.preventDefault(); by = Math.max(0, dy); if (!calm()) set(by);
  }, { passive: false });
  const end = (e: TouchEvent) => {
    if (!on) return; on = live = false;
    const shut = !typed(d) && e.type === "touchend" && (by > FAR || (by > 30 && by / Math.max(1, e.timeStamp - t) > FAST));
    if (!shut) { set(0, BACK); return; }
    const close = () => { if (!d.open) return; if (d.dispatchEvent(new Event("cancel", { cancelable: true }))) d.close(); if (d.open) set(0); };
    if (calm()) { close(); return; }
    set(d.getBoundingClientRect().height + 40, "transform .18s ease-in"); setTimeout(close, 170);
  };
  d.addEventListener("touchend", end); d.addEventListener("touchcancel", end);
}
export function swipeSheets() {
  const known = new WeakSet<Element>();
  document.addEventListener("focusin", e => { const d = (e.target as Element | null)?.closest?.(SHEETS) as HTMLDialogElement | null; if (d && !known.has(d)) { known.add(d); pull(d); } });
}
