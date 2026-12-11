# Deploying SkyStop to Vercel
Status 2026-11-12: **not deployed.** The build environment has no Vercel account access (no token; vercel.com is not reachable from it), so no public URL exists yet and none is claimed.

## Steps (about 3 minutes, in a browser)
1. Go to https://vercel.com/new and sign in with the GitHub account that owns `gledaui707/SkyStop`.
2. Import the `SkyStop` repository.
3. Leave everything on the defaults — Vercel detects **Vite** (build `npm run build`, output `dist`). No environment variables are needed or read: the public Supabase URL and publishable key are built in (`src/api/client.ts`), and Vercel variables named `VITE_SUPABASE_*` are ignored on purpose.
4. Production branch must be `main` (Settings → Environments → Production → Branch Tracking), and the domain must be connected to Production, not to a branch.
5. Open the URL Vercel shows on your phone.

## Check on the deployed URL
1. Welcome → **Plan a layover** → choose **Lisbon LIS** → enter future arrival/departure → **Explore activities**.
2. Switch to **List**, add two activities, **Build itinerary**, **Save plan** → you land on Home with the "Next connection" card.
3. Refresh the page → the card is still there. **View layover → Edit plan** → remove an activity → **Save plan** → refresh → **My Plans** shows the change.
If step 1 shows "We could not load the airports", the Supabase API is not answering — see the known issue in docs/VALIDATION.md (2026-11-12, API outage).

## Assignment 3: SkyStop's API for ViaVia (added 11 Dec 2026)
`api/v1/health.ts` and `api/v1/airports/[iata]/city-access.ts` are Vercel Functions (Node.js runtime, Web handler
signature), deployed with the app from `main`. `vercel.json` rewrites every path except `/api/*` to `/index.html`, so
`/connect/viavia/callback` loads the app; static files and functions are served before rewrites.

Environment variable (Vercel → Project → Settings → Environment Variables):
- `CITY_ACCESS_API_KEY`: a long random secret (e.g. `openssl rand -hex 32`), for **Production** (and Preview, if ViaVia
  tests against preview URLs). Mark it Sensitive. Redeploy after adding it: Vercel only applies new variables to new
  deployments. Give the same value to ViaVia privately (they store it as `SKYSTOP_API_KEY` on Render). Never in git or chat.
- Without it, city-access answers `500 internal_error` and accepts no key (fails closed). `/health` needs no key.

Optional, public (frontend): `VITE_VIAVIA_LIVE`, `VITE_VIAVIA_MOCK`, `VITE_VIAVIA_BASE_URL` (see `.env.example`).

Check after deploying (read-only, GET only):
`CITY_ACCESS_API_KEY=… npm run test:contract:live` (defaults to https://skystop.vercel.app; `BASE=` for another URL).
