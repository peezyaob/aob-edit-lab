import { createClient } from "@supabase/supabase-js";

// Same project and publishable key as the classic page. Same default session
// storage, so signing in on either page signs you in on both (same domain).
export const SUPABASE_URL = "https://fdcaugbezpkwortcfeph.supabase.co";
const PUBLISHABLE_KEY = "sb_publishable_tGbBBwoJP7R2zR5F5j1nbQ_kubt4Emk";

export const sb = createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});
