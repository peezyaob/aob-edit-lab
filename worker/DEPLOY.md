# Putting the render worker live

Order matters: the worker must be running **before** the pull request that removes the GitHub render schedule is merged.

## 1. Worker key (Peezy types it; it never goes in code or chat)
Make one long random key (a password manager's 48-character generator is fine). It goes in two places:
- Supabase → Project → Edge Functions → Secrets: `DIRECTOR_WORKER_KEY` = the key
- The worker's settings (step 3): `DIRECTOR_RENDER_TOKEN` = the same key

Also set the Supabase secret `DIRECTOR_CLOUD_WORKER` = `1` so uploads stop starting GitHub runs.

## 2. Database + functions
- Apply `supabase/migrations/20261219010000_director_fx_jobs.sql`
- Deploy `aob-director-render` and `aob-ai-director`

Both are additive: with no worker key set, the queue behaves exactly as today.

## 3. Server (DigitalOcean, Basic 2 vCPU / 4 GB, about $24/month)
Create → Apps → GitHub → `peezyaob/aob-edit-lab`, branch `main`, **Autodeploy off** (no rebuild on every app merge).
- Component type: **Worker** · Dockerfile path: `worker/Dockerfile` · Source directory: `/`
- Size: 4 GB RAM
- Environment (encrypted):
  - `DIRECTOR_RENDER_URL` = `https://fdcaugbezpkwortcfeph.supabase.co/functions/v1/aob-director-render`
  - `DIRECTOR_RENDER_TOKEN` = the worker key
  - `RUNWAYML_API_SECRET`, `HF_KEY`: only once paid effects are wanted

Check the logs for: `AOB render worker running; checking the queue every 20s.`

## 4. Then merge
Merge the pull request (removes the GitHub schedule). Upload one test clip in the Lab and watch it render.

## Paid effects (optional, any time later)
- Runway: create a Runway Dev API key (dev.runwayml.com), add $10 of credit, put the key in the worker settings.
- Higgsfield: create an API key, put it in the worker settings as `HF_KEY` (`id:secret`), and set the Supabase secret
  `FX_HIGGSFIELD_PRICES` to the per-second prices from your Higgsfield account, e.g. `{"model-id": 0.10}`.
- Monthly limit: Supabase secret `FX_MONTHLY_CAP_USD` (default 20).

## Mac backup
`./worker/run_mac.sh render-queue` with `DIRECTOR_RENDER_TOKEN` set in Terminal takes jobs while the cloud worker is down.
