import { createClient } from "@supabase/supabase-js";

// Same project and publishable key as the classic page. Same default session
// storage, so signing in on either page signs you in on both (same domain).
export const SUPABASE_URL = "https://fdcaugbezpkwortcfeph.supabase.co";
const PUBLISHABLE_KEY = "sb_publishable_tGbBBwoJP7R2zR5F5j1nbQ_kubt4Emk";

// Signing out in the main AOB app ends the sign-in on every device, but the pass saved here still opens saved data for up
// to an hour while the server functions refuse it: the videos said "Can't reach the renders right now" (2026-12-24).
// So when a function refuses the pass, ask whether the sign-in still exists. If it doesn't, supabase-js drops it and
// App shows the sign-in screen. A sign-in that is still good, or a lost connection, changes nothing.
let checking: Promise<unknown> | null = null;
const watched: typeof fetch = async (input, init) => {
  const res = await fetch(input, init);
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (res.status === 401 && url.startsWith(SUPABASE_URL + "/functions/v1/") && !checking)
    checking = sb.auth.getUser().catch(() => null).finally(() => { checking = null; });
  return res;
};

export const sb = createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  global: { fetch: watched },
});
