# Lab backend on Supabase

Project: `fdcaugbezpkwortcfeph` (shared with the AOB Dispute app). Moved here from `peezyaob/aob-dispute` on 2026-12-19.

| Function | JWT check at the gateway | Who calls it |
|---|---|---|
| `aob-ai-director` | on | Lab pages (signed in), render worker (job lease) |
| `aob-director-render` | **off** (checks its own worker key / job lease) | render worker, Lab Health screen (owner sign-in) |
| `lab-learn` | on | Lab pages |
| `room-director` | on (and checks `is_lab_admin`) | the new Lab at `/new/` (signed in) |
| `room-cut` | off (checks the owner's sign-in, or the render worker's pass for its one job) | the new Lab at `/new/` (start, status), render worker (cut) |
| `lab-broll` | off (checks the owner's sign-in, or his Mac's own key) | Lab pages, the B-roll helper on his Mac (`mac/broll`) |
| `lab-coach` | off (checks the caller itself) | nightly job, Lab pages |
| `lab-notify` | off (checks `x-aob-key` or the owner's sign-in) | `lab_docs` trigger, Lab pages |
| `lab-posts` | off (checks the owner's sign-in) | Lab pages |
| `lab-delete` | off (checks the owner's sign-in) | Lab pages |

Deploy with the setting in this table: `supabase functions deploy <name>` plus `--no-verify-jwt` where it says off.

`lab-link-probe` is a retired stub (returns 410) and was not copied.

Migrations here are the Lab/Director ones. The database is shared, and aob-dispute's `supabase/prod-history` still holds the full record used to rebuild it.
