# Implementation status
As of architecture handoff, 2026-11-11. Update with evidence, not optimism.
- [x] Read assignment, brief and both historical HCI PDFs.
- [x] Inspect initial repository and Figma reference metadata.
- [x] Define scope, provisional stories, architecture and folders.
- [x] Write AGENTS.md / CLAUDE.md and ordered handoff.
- [x] Prepare six-table schema, RLS, atomic save RPC and demo seed.
- [x] Apply migrations and seed to verified Supabase project. (fresh project sgwbtgwccskqamzttczz, 2026-11-12; old project abandoned)
- [~] Hosted anonymous Auth and two-user isolation verified (30/33, run 43136585630); conflict path fix pending apply; abuse controls/CAPTCHA not configured.
- [x] Integrate Figma Make export into one React app. (baseline in figma-export/, app in src/)
- [x] Implement domain logic and automated unit tests. (35 passing, docs/VALIDATION.md 2026-11-12)
- [~] Implement catalogue → plan → save → refresh → edit. (built; 23/23 browser checks on a simulated API; real-database happy path PASS on the fresh project, docs/VALIDATION.md)
- [x] Implement automated browser critical-flow tests. (tests/e2e/journey.mjs, simulated API)
- [ ] Complete manual every-screen and AI UI review; student compares A1 mockups.
- [ ] Map provisional stories to actual Assignment 1 stories.
- [~] Deploy and verify production read/write/refresh/isolation. (live journey 16/16 on https://skystop.vercel.app; two-guest isolation verified once through the data layer on the fresh project; no conflict/ownership stress tests by instruction)
- [~] Produce final real-screenshot PDF and submit URL/PDF on Moodle. (DRAFT PDF with real screenshots generated; student must review, complete ✏️ items and upload)
- [ ] Book demo and rehearse twice in five minutes.
Database harness results and limits: docs/VALIDATION.md.

## Scope decision (owner, 2026-11-12)
Demo is a five-minute happy flow only. Revision-conflict handling is out of the demo scope; known issue recorded in docs/VALIDATION.md (conflict-path save_plan calls hang on the hosted API; ownership, create, read, edit and rollback paths work). The app must disable the save button while saving so a double-submit cannot hit that path. Revisit only if the assignment brief requires it.
- [x] Data layer written (src/data: client, guest session, repositories) with 5 mock-based unit tests; types in src/types/database.types.ts are HAND-WRITTEN, not CLI-generated.
- [x] Wire data layer into the Figma Make export.
- [x] (superseded 2026-11-12: fresh Supabase project sgwbtgwccskqamzttczz set up and verified; PT409 conflict code in migration 002) old BLOCKER: restart the Supabase project (REST API not answering since ~02:00 UTC 2026-11-12); decide on docs/proposed-fix-conflict-errcode.sql.
- [ ] Deploy to Vercel (no access from the build environment; steps in docs/DEPLOY_VERCEL.md) and verify save/refresh/edit on the public URL.

## Assignment 3: SkyStop × ViaVia (integration path; presentation 18 Dec, report 23 Dec 2026)
Scope: `docs/integration/INTEGRATION_VIAVIA.md`. Contracts: `docs/integration/viavia-v1.yaml`, `skystop-v1.yaml`.
- [x] Milestone 1, A: `src/data/cityAccess.ts` for SIN, LIS, LHR, DXB; sources and labels approved by the student 11 Dec 2026.
- [x] Milestone 1, B: `src/domain/cityTime.ts` (`timeInCity`, `LAYOVER_GUIDE_MIN = 60`), 21 unit tests.
- [~] Milestone 1, E: `src/api/viavia.ts` client + labelled sample data, 73 contract/client tests. Health, listings and listing detail done; account, wallet, purchases and OAuth come with Milestones 3–4. Live endpoints: none switched on yet (CORS off).
- [x] Milestone 1, G: Journey screen time in the city, layover/destination guides, guide sheet, loading/empty/error/waking states; checked at 390 px with AXR7KD, CJ8NWT, DH5PRZ (docs/VALIDATION.md).
- [ ] Milestone 1 follow-ups: 320 px and keyboard pass of the new sheets; `test:e2e` / `test:layout` (Playwright not installed here).
- [~] Milestone 2, C + D: `api/v1/health`, `api/v1/airports/[iata]/city-access`, `vercel.json`, 30 contract tests, live check 47/47 against a local Vercel stand-in. Deployed 11 Dec 2026 (f6602c8): health 200 and rewrite verified on https://skystop.vercel.app; city-access fails closed until the key is set. Pending: `CITY_ACCESS_API_KEY` in Vercel + redeploy, `npm run test:contract:live` on production, key handed to ViaVia.
- [x] Milestone 3, F: OAuth PKCE connect (`src/features/viavia/connect.ts`), callback `/connect/viavia/callback`, Profile "Connected as @user" + wallet balance, disconnect (revoke), any 401 → "Connect again". 28 new tests; browser round trip checked on localhost (mobile and desktop frame). Against the sample account until ViaVia's OAuth endpoints are live; then `VITE_VIAVIA_LIVE=exchangeToken,revokeToken,getMe` and re-test.
- [x] Fix: ViaVia guides and time in the city also on saved flights (Home → View layover, My flights → saved flight) via `tripFromPlan`; 9 regression tests; checked in the browser.
- [x] Account linking switched to live ViaVia (`LIVE_BY_DEFAULT`): real Connect, token exchange and revoke tested on localhost 17 Dec. Production checked 17 Dec (Allow and Decline). Pending: 401 after revoke once `/me` or `/listings/{id}` is live.
- [x] Guides (`/listings`, `/listings/{id}`) and wallet balance (`/me`) switched to live ViaVia 17 Dec; `npm run test:contract:viavia` all passed. Bert's updated `viavia-v1.yaml` (PDF 200 + 502) copied in 17 Dec.
- [~] Milestone 4 (17 Dec): buy in the guide sheet (confirm step with amount and balance after, Idempotency-Key per guide kept in sessionStorage and reused after timeout/network/5xx), 402 → top-up chips from `shortfall_eur`, 409 owned → Open PDF, 410/403/404/401/429 states, wallet top-up in Profile (`"25.00"` text, 0.01–500.00), My ViaVia guides sheet (hidden guides marked, channel shown), PDF fetched with the token and opened as a file (download fallback), 502 handled. Sample data endpoints + 15 unit and 5 contract tests; checked in the browser on sample data. 18 Dec: the four operations added to `LIVE_BY_DEFAULT` (endpoints deployed, 401 without a token, CORS OK), so a real account can buy on production. Pending: first real top-up, purchase and PDF through SkyStop (Bert testing on production).
- [ ] Milestone 5: testing evidence (contract both sides, ViaVia down/slow, auth, idempotency live, one-sided data, full regression suite).
