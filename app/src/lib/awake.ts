/** Keeps the phone's screen on while something runs, because a locked iPhone stops an upload. The phone drops
 *  the lock when the page is hidden, so it is asked for again when the page comes back. Returns the off switch. */
export function keepAwake(): () => void {
  let on = true, lock: WakeLockSentinel | null = null;
  const ask = async () => {
    if (!on || document.visibilityState !== "visible" || (lock && !lock.released)) return;
    try { const l = await navigator.wakeLock.request("screen"); if (on) lock = l; else void l.release(); } catch { /* not offered here, or low power mode */ }
  };
  document.addEventListener("visibilitychange", ask); void ask();
  return () => { on = false; document.removeEventListener("visibilitychange", ask); void lock?.release().catch(() => undefined); };
}
