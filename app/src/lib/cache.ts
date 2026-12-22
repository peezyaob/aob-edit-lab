// Short shared cache for list loads (2026-12-22). Startup asked for the same videos list up to 4 times
// at once, and every tab switch reloaded it. Callers within TTL share one request; any write through
// the Studio's save helpers clears the cache, so fresh data shows right after an action.
const TTL = 15000;
const store = new Map<string, { at: number; p: Promise<unknown> }>();

export function cached<T>(key: string, load: () => Promise<T>, now = Date.now()): Promise<T> {
  const hit = store.get(key);
  if (hit && now - hit.at < TTL) return hit.p as Promise<T>;
  const p = load();
  store.set(key, { at: now, p });
  p.catch(() => { if (store.get(key)?.p === p) store.delete(key); });
  return p;
}
export function forget(key?: string) { if (key) store.delete(key); else store.clear(); }
