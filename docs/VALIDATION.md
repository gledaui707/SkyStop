# Validation record
Date: 2026-11-11. Scope: architecture handoff and SQL foundations, not completed application.

## Executed
`npm install --prefix tests/database`: pinned PGlite 0.3.14 installed; lockfile generated; package audit reported zero vulnerabilities at execution time.

`npm test --prefix tests/database`: PASS, 15 checks in an isolated in-memory PostgreSQL engine:
1. Both migrations execute in order.
2. Seed rerun is safe; 2 airports, 8 activities, 2 templates, 4 items.
3. Public catalogue reads allowed; no-session plan access/write denied.
4. Guest A saves and reads ordered duration snapshots.
5. Direct client table writes and catalogue changes denied.
6. Duplicate create UUID conflicts; no duplicate plan.
7. Guest B cannot read/edit/take over A's plan.
8. Guest B can create own plan.
9. Foreign-airport, duplicate and null activity IDs rejected with prior data retained.
10. Reversed dates/negative buffer rejected with revision unchanged.
11. Edit replaces children, increments revision; stale edit rejected.
12. Empty plan accepted.
13. Missing identity denied privileged save.
14. Composite FK prevents cross-airport child insert even as administrator.
15. Injected child-insert failure rolls back RPC revision change.

The harness creates minimal auth.users/auth.uid test fixtures and simulates roles. It is useful SQL/RLS regression evidence, not a full Supabase environment. It does not prove JWT/Auth/PostgREST/CAPTCHA/deployment correctness. No remote Supabase mutations performed.

## Still unverified / not implemented
Frontend import, domain unit tests U1–U9, real Auth/JWT integration, browser E1–E5, manual screens, AI visual review, student A1 comparison, production deployment, final screenshots/PDF and Moodle submission. Keep these unchecked until actual evidence exists.

## Implementation evidence log
Append: date | commit | environment | command/scenario | expected | actual | result | evidence | limitations. A failing release-blocking check prevents release until fixed and rerun.

## 2026-11-12 — Step 2 domain logic and Step 1 hosted status
**Correction to earlier docs:** the owner reports the hosted Supabase project (ref `rdrkskrzdyqezzopnena`) already has all six tables and the seed (2 airports, 8 activities, 2 templates, 4 template items); `layovers`/`plan_items` empty. This is the owner's statement, not yet verified by me.

**Step 2 (done, verified):** `npm test -- --run` → 35 tests passed; `npm run typecheck` clean. Covers U1–U9, overnight, DST gap/overlap rejection (Europe/Lisbon 2027-03-28 and 2027-10-31), process-TZ independence (Lisbon/New York/Auckland), exactly-48h boundary, zero-usable time, exact-fit budget, 20-item cap, duplicate/cross-airport ignore. Code: `src/domain/`. Temporal polyfill `temporal-polyfill`. Root `package.json` is a placeholder to merge into the Figma Make export's package.

**Step 1 (NOT verified):** network to the Supabase host was allowed; the publishable key saved via the credential form is rejected by the API ("Invalid API key"), so no schema, anonymous Auth, RLS or two-session checks have run. Pending: a valid publishable (anon) key. Nothing was applied to the remote database.

## 2026-11-12 — Step 1 hosted Supabase checks (read-only; nothing applied or modified)
Target: project ref `rdrkskrzdyqezzopnena`, publishable key only, via PostgREST/Auth HTTP calls with no user session. Not a substitute for the two-session test.

| Check | Expected | Actual | Result |
|---|---|---|---|
| Catalogue counts (airports/activities/templates/template_items) | 2/8/2/4 | 2/8/2/4 (Content-Range) | PASS |
| Seed matches repo seed | LIS 40/60/30/180 min, SIN 50/45/75/120; templates [40,60] and 2 ordered items | matches; all `is_demo` | PASS |
| No-session read of `layovers`, `plan_items` | denied | 42501 permission denied | PASS |
| No-session INSERT into `airports`, `layovers` | denied | 42501 / HTTP 401 | PASS |
| No-session `save_plan` RPC | denied | 42501 permission denied for function (function exists) | PASS |
| Anonymous sign-in (`/auth/v1/signup`) | session issued | 422 `anonymous_provider_disabled`; settings show `anonymous_users:false` | **FAIL — blocker** |
| Authenticated own save/read/edit, cross-user isolation, malformed-save rollback | pass | not run: needs anonymous sign-in | **UNVERIFIED** |
| CAPTCHA | optional | none configured in auth settings | noted |

Action required (owner): Supabase dashboard → Authentication → Sign In / Providers → enable "Allow anonymous sign-ins". Consider CAPTCHA/rate limits afterwards. Then run the two-identity test. `.env` values for the app are the project URL and publishable key only. Database types not yet generated.

## 2026-11-12 — Step 1 two-session test: NOT RUN to completion
Anonymous sign-in now works (two distinct users, role `authenticated`, `is_anonymous` true). However, in the cloud sandbox the egress proxy does not forward a caller-supplied `Authorization: Bearer <user JWT>` to Supabase: `/auth/v1/user` returns `no_authorization` for both a real session JWT and a garbage token, and PostgREST evaluates requests as role `anon` (`permission denied ... layovers TO anon`). The failures seen (`save_plan` 42501, own-plan reads denied) are therefore an artifact of this sandbox, **not** evidence about the database's RLS/grants, and no pass/fail is claimed for ownership, save, edit, conflict or rollback.

Test prepared: `tests/hosted/ownership.mjs` (~30 assertions: two identities, A create/read/edit, B read/edit/takeover denied, direct writes denied, revision conflict, duplicate create, 10 rollback cases, empty plan, catalogue immutability). Run locally (creates anonymous users and a few synthetic plans in the target project; no delete path exists):
`SUPABASE_URL=https://rdrkskrzdyqezzopnena.supabase.co SUPABASE_PUBLISHABLE_KEY=<publishable key> node tests/hosted/ownership.mjs`
Database types are not generated (needs Supabase CLI auth): `npx supabase gen types typescript --project-id rdrkskrzdyqezzopnena > src/types/database.types.ts`.

## 2026-11-12 — Step 1 hosted two-session test (GitHub Actions run 43136585630, commit 47d9a5c)
Run in GitHub's cloud (the sandbox proxy strips user JWTs, so it cannot be tested from here). Hosted project `rdrkskrzdyqezzopnena`, publishable key only. **30 of 33 checks passed; 3 failed.**

PASS: two distinct anonymous identities (role `authenticated`); A creates a plan (rev 0 → revision 1), reads it back with ordered items and server-copied duration snapshots; B sees zero rows, cannot list, edit (403/42501) or modify A's plan; A's plan unchanged after B's attempts; direct UPDATE/INSERT/DELETE denied even for the owner; A edit with revision 1 → revision 2 with new buffer and three ordered items; ten malformed saves each rejected (22023 / 23514) and left the plan byte-identical (cross-airport, duplicate, nonexistent and null activity, 21 activities, reversed times, >48h, buffer 1441 and -1, airport change); empty plan valid; no-session save/read denied (401); catalogue cannot be mutated by a signed-in user.

FAIL (all three are the same cause): `B cannot take over A UUID via create`, `stale revision → conflict`, `re-create same UUID → conflict`. Each is a `save_plan` call that raises SQLSTATE `40001`; the hosted API did not answer within 20 s (client timeout) instead of returning a conflict. Data was **not** corrupted (follow-up read showed A's plan unchanged). Hypothesis (not proven): the API layer treats 40001 (serialization_failure) as retryable and retries. Impact: the app cannot show a conflict message; ownership itself held.

Proposed fix withdrawn: a schema change was drafted but removed from the branch at the owner's direction. No schema or RLS change is made on the basis of this timeout; the cause is still being investigated through the test harness.

Not done: database types (`src/types/database.types.ts`) — needs Supabase CLI login; no hosted Auth abuse controls/CAPTCHA verification.

## 2026-11-12 — Hardened hosted test: run 43136955343 (commit c0225c9)
Known issue (open, **unresolved**): `save_plan` calls that hit the conflict path (takeover by another user, stale revision, re-creating an existing UUID) receive no response — 15 s timeout, and still none after a 60 s repeat. Stored data was unchanged each time (revision/item count verified by follow-up read). After the stale-revision hang, plain reads of `layovers` also timed out three times, suggesting hung server-side requests were still running. Normal-path and other-error saves answered in 0.2–0.5 s. Cause not proven (hypothesis: API layer retrying SQLSTATE 40001). No schema/RLS change was made. Server logs were not inspected.
Impact: ownership held; user-facing conflict messages cannot work until this is understood. Run crashed at step "conflict left data intact" (harness bug, now null-safe), so the duplicate-create check and all rollback cases did not run in this run; they passed in run 43136585630 but are re-marked **unverified** pending a complete passing run.
Harness now sends at most one 10 s request per conflict check, never repeats it, and skips (marks UNVERIFIED) the remaining conflict-path checks after the first hang. Not rerun yet, deliberately, to avoid loading the database.

## 2026-11-12 — Data layer unit tests
`npx vitest run` → 40 passed (35 domain + 5 data layer: one anonymous identity under concurrent calls, existing session reused, exact `save_plan` args, no success on RPC error, read-back failure surfaces). Mock-based; the real-API happy path (sign-in → create → read → edit, plus user isolation) is evidenced by the hosted runs above. Types are hand-written, not generated.

## 2026-11-12 — Frontend integration (commit 7713d33)
Figma Make source obtained through the Figma connector (26 source files + 5 airline logos; baseline in `figma-export/`) and wired to Supabase. See docs/FRONTEND_INTEGRATION.md.

| Check | Command | Result |
|---|---|---|
| Typecheck + production build | `npm run build` | PASS |
| Unit tests (domain, data layer, headless store) | `npm test -- --run` | 55 passed, 1 skipped (hosted) |
| Browser journey, iPhone 13 viewport, built app | `npm run test:e2e` | 23/23 PASS |

Browser journey covers: welcome → add flight → connection details (5h total, 3h30 usable) → map view → list view with curated itinerary fit → add/remove activities → remaining time 1h50 → failed save keeps draft and shows no success → save → Home shows personalised trip → refresh retrieves it → edit → save (revision 2) → refresh → My Plans shows the edit; a second guest sees no trip and an empty list; illustrative flight comparison; catalogue error + retry; no guest account is created just by opening the app.
**Limitation:** the browser journey runs against a *simulated* Supabase API (`tests/e2e/fake-supabase.mjs`) because this environment cannot send user sessions to the real project. It proves the UI wiring, not the hosted database. Real-database evidence for the same calls (sign-in, create, read, edit, isolation) is the earlier run 43136585630. The deployed app has **not** been verified against the real project.

## 2026-11-12 — OPEN BLOCKER: hosted REST API not answering
Observed ~02:00–02:20 UTC: `GET /rest/v1/airports?select=id&limit=1` and every other table read time out (20–25 s, no bytes) while `/auth/v1/health` and `/auth/v1/settings` answer in <1 s. The manual happy-path run 43138789191 signed in successfully and then timed out three times reading `layovers`. Catalogue reads answered normally at 01:20–01:50 UTC, before/around the conflict-path tests.
Most likely cause (not confirmed from server logs): each `save_plan` call that raises SQLSTATE 40001 is retried indefinitely by the API layer (PostgREST retries serialization failures), holding one database connection forever. The hosted ownership tests sent roughly ten such calls across runs, which is enough to exhaust the API's connection pool. **This was triggered by the test runs made in this session.**
Effect: the app currently shows "We could not load the airports" against the real project. No data was changed or lost.
Recovery (owner, dashboard): Project Settings → General → **Restart project** (or pause/resume). Then reads should answer again.
Prevention: `docs/proposed-fix-conflict-errcode.sql` (function-only change, NOT applied) stops conflicts from using 40001. Without it, any user who triggers ~10 conflicts (e.g. saving the same plan from two tabs) can stall the API again. The app reduces the risk: the Save button is disabled while saving, and a retried first save continues from the server's revision instead of re-creating the plan.
The hosted workflow is manual-only and has not been run again since the owner asked to stop.

## 2026-11-12 — Fresh Supabase project (replaces the old one)
The old project (`rdrkskrzdyqezzopnena`) had Auth and PostgREST Unhealthy (HTTP 521) and the management API reports it "removed"; it was not touched or deleted by this work. Fresh project: `sgwbtgwccskqamzttczz` (eu-west-1, Postgres 17), created by the owner; no users or records transferred.
Set up from the repo files only, in order: `001_schema.sql`, `002_security_and_save.sql` (conflicts now raise `PT409`, not `40001`), `seed.sql`. Anonymous sign-ins enabled through the management API.

| Check | Result |
|---|---|
| Six tables present, RLS enabled on all six | PASS |
| Policies: `catalogue_read` (anon, authenticated) on 4 catalogue tables; `owner_read` (authenticated) on layovers, plan_items | PASS |
| `save_plan`: owner postgres, security definer, `search_path=""`, uses PT409, no 40001, execute for authenticated only | PASS |
| Seed counts 2 / 8 / 2 / 4; layovers and plan_items empty | PASS |
| HTTP catalogue reads with the publishable key (airports, activities, itinerary_templates, template_items) | 200, counts 2/8/2/4 |
| No-session read of `layovers` | denied (42501) |
| Local database regression with PT409 | 15/15 PASS |
| Unit tests / production build | 55 passed, 1 skipped / PASS; built bundle contains only the new project URL |
| Real-database happy path (`src/api/hosted.journey.test.ts`, run once): guest sign-in → catalogue → template → save → reload → homepage upcoming-trip data → edit (revision 2) → reload → second guest sees no plans and cannot open it | PASS (8.4 s) |
Not run, by instruction: conflict/ownership stress tests. The PT409 conflict path is verified only in the local database harness and by inspecting the deployed function definition; it has not been exercised over the hosted API.

## 2026-11-12 (later) — production verification and UI fixes
Production: `skystop.vercel.app` served commit `06e4725` (checked through the Vercel API, state READY, target production, branch `claude/tender-keller-cxp9ac` = `main` content) and the live bundle contained only the new Supabase project.
`npm run test:live` (real Chromium, iPhone 13 viewport, deployed app + live database), run three times in total while retaking screenshots (final run on 06e4725): **16/16 PASS** each time; 28 Supabase calls, all HTTP 200: catalogue GETs, one anonymous sign-up on first save, `save_plan` ×2, plan GETs. Covers add flight → connection details → map and list → curated itinerary fit → over-budget (280 vs 210 min → over by 1h 10m, "Save plan anyway") → build → save → home ticket → refresh → retrieve → edit → save → refresh → My Plans (1 activity, 2h 30m left). Each run left one synthetic guest and one synthetic plan in the new project.
`npm run test:e2e` (simulated API): 24/24 PASS, including the curated-itinerary path (Airports → Lisbon → List → Customize itinerary → dates → builder with the template: 1h 50m left).
`npm test -- --run`: 70 passed, 1 skipped. Production build passes.
Map fixes with geometry tests: see docs/UI_REVIEW.md.
Not done: real-phone check, desktop widths, keyboard/accessibility audit, hosted conflict-path (`PT409`) exercise, Safari.

## 2026-11-12 — UX refinement (commit `97e2972`)
`npm test -- --run`: 76 passed, 1 skipped (new: `src/data/time.test.ts`, 6 tests for time-zone-aware durations). Production build passes. `npm test --prefix tests/database`: 15/15.
`npm run build && npm run test:e2e` (simulated API, real Chromium): **41/41** — booked-flight journey (Plan a layover → List-first discovery → List↔Map keeps the plan → build → failed save keeps the draft → save with confirmation → refresh → retrieve → edit → "All changes saved" → refresh), explore-first (selections and airport carried into setup), itinerary-first (name carried), builder layout at 320×568 / 375×667 / 390×664 (content ends above the bars, no sideways scroll, no clipped or overflowing bar text), flight comparison, catalogue error/retry.
Production `skystop.vercel.app` = `97e2972` (Vercel READY). **Read-only** live check (no Save pressed, no records created, by instruction): 7/7 — welcome CTA, catalogue from Supabase, List-first, Map keeps selection, setup carries airport + selection, overnight 23:30→02:00 = 2h 30m / 1h usable, builder bar; only catalogue GETs were made.
Not run on production after this change: save/refresh/edit (would create records). The previous build passed it live 16/16.

## 2026-11-12 — Visual redesign ("Dusk" glass design system; see docs/DESIGN_SYSTEM.md)
Presentation-only change: no store, data-access, Supabase, schema or domain-logic changes. One latent bug fixed: the airport list's "Set my layover times" button passed the click event into the route as `templateId`.
`npm run build`: PASS. `npx vitest run`: 76 passed, 1 skipped. `npm run build && npm run test:e2e` (simulated API, real Chromium): **41/41**, including builder layout at 320×568 / 375×667 / 390×664 (content clears save bar and tab bar, no sideways scroll, no clipped bar text).
Screenshot review (Playwright, 390×844 and 320×568, photos substituted locally because Unsplash is blocked in the build sandbox; also checked with photos blocked to verify the gradient fallbacks): welcome, home (empty and with saved trip), airports, airport list and map, plan-a-layover form, builder, activity sheet, My Plans, plan detail, compare form, results, flight details. No horizontal overflow found.
Not done: real-device iPhone check, Safari backdrop-filter rendering, production deploy verification of this commit, hosted tests (not rerun, by instruction).

2026-11-12 | Phase 1–4 (mobile UX, onboarding, booking ref, catalogue) | local + hosted | `npm test -- --run` | all pass | 84 passed, 1 skipped | PASS | console | —
2026-11-12 | same | local PGlite | `npm test --prefix tests/database` (now includes migration 202611120001) | 15 pass; 4 airports / 29 activities / 5 templates / 10 items | 15 PASS | PASS | console | not a full Supabase stack
2026-11-12 | same | simulated API, Chromium | `npm run test:e2e` | 64 checks | 64/64 | PASS | screenshots in scratch | simulated API, not the hosted DB
2026-11-12 | same | simulated API, Chromium | `npm run test:layout` (13 screens × 320/375/390/430) | 0 issues | 0 issues | PASS | console | Chromium only; no WebKit / real iPhone
2026-11-12 | same | hosted Supabase (management API) | apply migration 202611120001 twice; read counts | additive, idempotent; saved plans intact | 4/29/5/10; layovers 5, plan_items 6 before and after | PASS | query output | —
2026-11-12 | `dfb8384`+ | production https://skystop.vercel.app | read-only: onboarding → CJ8NWT → Explore London → venue sheet | LHR venues, itinerary, source link, no "Demo", no JS errors | as expected | PASS | prod screenshots | no plan saved on production in this pass
2026-11-13 | constraint-aware planning | local PGlite | `npm test --prefix tests/database` (incl. transfer graph: re-runnable, constraints, read-only to anon/authenticated) | 16 pass | 16 | PASS | console | not a full Supabase stack
2026-11-13 | same | hosted Supabase | apply 202611130001; counts before/after | additive; plans intact | locations 5, transfers 18, links 12, guidance URLs 4; layovers 6 / plan_items 8 unchanged | PASS | query output | —
2026-11-13 | same | unit | `npm test` (itinerary engine scenarios A–E, shortest path, unknown route, unsupported airport) | pass | 118 passed, 1 skipped | PASS | console | —
2026-11-13 | same | simulated API, Chromium | `npm run test:e2e`: A airside-only (8h 40m left = 10h 20m − 1h 10m − 30m), B Jewel (entry check, immigration chips, ICA link, no eligibility claim, nationality not stored), C over budget (explained), D terminals unknown (cannot verify), E reorder/remove, F save → refresh → reopen → edit terminal → save → refresh | all pass | 82/82 | PASS | screenshots in scratch | simulated API; no hosted save in this pass
2026-11-13 | same | simulated API, Chromium | `npm run test:layout` incl. Changi builder + entry panel at 320/375/390/430 | 0 issues | 0 | PASS | console | Chromium only; no WebKit/real iPhone

### Launch splash

- `npm run build` passed on the final implementation. `npm test -- --run`: 118 passed, one hosted test skipped.
- `npm run test:e2e`: 82/82 checks passed against simulated Supabase before the final SVG mask and centering adjustment.
- A separate headless Chromium check on the final build passed at 320, 375 and 390 px: centered SVG, 1.5-second CSS animation, interaction restored at reveal, no replay on navigation, replay after reload, and immediate onboarding with reduced motion. Inspected captures at 180, 650, 1,000 and 1,260 ms.
- No hosted database checks were run.

- Size and timing adjustment: reduced logo width by about 20% and set duration to 2 seconds. Build, 118 tests (one hosted skip), and the focused Chromium checks at 320, 375 and 390 px passed.

### Manual setup and booking entry cleanup

- Build passed. Unit suite: 118 passed, one hosted test skipped.
- Headless Chromium with simulated Supabase: 42/42 checks passed across the manual and sample booking journeys, including the buffer help toggle and save/reopen behavior. The hosted browser script was updated for the manual form and was not run.

### Fixed navigation and overnight itinerary notice

- Build passed. Unit suite: 118 passed, one hosted test skipped.
- Headless Chromium with simulated Supabase passed at 320 and 390 px: tabs touch the bottom edge, the primary action stays above them in airport List and Map, and an overnight itinerary shows the separate notice without the old transfer footer.

### Home Next Layover card

- Production build passed. Unit suite: 118 passed, one hosted test skipped.
- Headless Chromium with simulated Supabase: 44/44 manual and sample booking checks passed. Verified transit-only manual data, CGK → SIN → CDG with separate SIN layover times, and 320 px layout without horizontal overflow or a CTA covered by the tabs.
2026-11-14 | flights/accounts/profile | local PGlite | `npm test --prefix tests/database` | 17 pass incl. owner-only layover_details/traveler_profiles, B cannot read/insert/delete A's rows, anon denied, delete cascades items+details | 17 | PASS | console | not a full Supabase stack
2026-11-14 | same | hosted Supabase | apply 202611140001 | additive; plans intact | layovers 7 / plan_items 9 before and after; policies owner_all ×2, owner_delete | PASS | query output | —
2026-11-14 | same | simulated API, Chromium | `npm run test:e2e` §6: empty state; 3 sample flights saved without activities, details stored server-side; stack order + tap-to-front + View layover; no duplicate sample save; routes restored from DB after clearing browser copy; My flights order/status; remove with confirmation (server delete); profile nationality saved owner-only; guest → account keeps same id/flights/nationality; second device sees same flights with routes; sign-out; sign-in link; manual flight with origin/destination | all pass | 106/106 | PASS | console | simulated auth; real email delivery not tested
2026-11-14 | same | simulated API, Chromium | `npm run test:layout` incl. home-with-trip, my-flights, profile, home-flight-stack at 320/375/390/430 | 0 issues | 0 | PASS | screenshots | Chromium only
2026-11-15 | name + profile picture | hosted Supabase | apply 202611150001_avatars | private bucket + 4 owner policies | bucket avatars (private, 1 MB); policies select/insert/update/delete | PASS | query output | upload not exercised on hosted
2026-11-15 | same | simulated API, Chromium | `npm run test:e2e` name save, email shown, upload to own folder, display, persist, remove | pass | 113/113 | PASS | console | simulated storage

### Account Access screen (after onboarding)

- `npm run build` (tsc + vite) passed. `npx vitest run`: 122 passed, one hosted test skipped (includes 4 new access-decision tests).
- `npm run test:e2e` (simulated Supabase, Chromium): 123/123 after rebasing onto 174a1b4. New checks: Skip opens Account Access; no account created by viewing it; leaving without choosing shows it again on the next launch; Continue as guest opens Home with no signup call; a returning guest sees neither onboarding nor Account Access; replay uses the planning flow without a second Account Access; Create account and Sign in open the existing email-link forms on Profile; a browser with an existing session skips to Home; reduced motion stops every glow and glass animation; decorative layers ignore pointer events; glass uses a real `backdrop-filter` blur.
- `npm run test:layout`: 0 issues (existing screens; unchanged).
- Separate Chromium captures at 320×568, 375×667, 390×844 and 430×932: no horizontal scroll, no overlapping controls, glow transform measured changing over 4 s (motion), static composition under reduced motion, desktop device frame and fullscreen inspected.
- Contrast sampled over the moving glow for 30 s: tagline (charcoal) ≥ 9.7:1. The white "SkyStop" wordmark is 1.4–1.7:1 (brand logotype, as in the reference; WCAG 1.4.3 exempts logotypes).
- Not tested: Safari/WebKit and real iPhones (Chromium only), real frame rate or battery, real email delivery.
- Motion fix (owner saw a static screen on two devices): the glow moved only ~4 px/s and used individual `translate`/`scale`/`rotate` keyframes. Now nested layers animate plain `transform`. Measured lobe speed in Chromium: 25–30 px/s average, 63 px/s peak; core 8 px/s. Build, 122 unit tests (one hosted skip), e2e 123/123, tagline ≥ 10.5:1. Still untested on Safari/iPhone.
- Stronger motion (owner: moving but not obvious): larger travel and shape change, brightness pulse on two lobes, and a hot spot sweeping across behind the glass. Measured in Chromium: lobes 43–66 px/s average (peak 140), core 13 px/s. Build, 122 unit tests (one hosted skip), e2e 123/123, no sideways scroll at 320–430 px, tagline ≥ 10.4:1, wordmark keeps orange behind it in 1-second frames.
- Monogram + favicon (owner request): Account Access shows a white front S and a frosted-glass rear S (real backdrop blur cut to the S shape with a CSS mask; checked the mask is non-empty, 19% of the box). Favicon is the coral SS on a white tile, plus a 180 px apple-touch-icon; checked at 16/32/64 px on light and dark tab bars. Build, 122 unit tests (one hosted skip), e2e 123/123, no sideways scroll at 320–430 px, tagline ≥ 10.6:1. Safari rendering of the masked glass not tested.
- Smaller logo and new tagline (owner request): monogram about 80 px wide at 390 px (was ~195); tagline "Plan your layover" in white. Build, 122 unit tests (one hosted skip), e2e 124/124, no sideways scroll at 320–430 px. Known: white tagline measures 1.4:1 against the glow (below WCAG AA 4.5:1; owner chose white, a warm text shadow aids legibility).
- Onboarding badge (owner request): the coral plane circle is replaced by a small white SS mark (src/components/SSMark.tsx, original geometry; rear S at 45% white). 29×18 px at 320 and 390 px, no sideways scroll. Build, 122 unit tests (one hosted skip), e2e all pass.
- Onboarding mark (owner request): pill background and "SkyStop" text removed; bare white SS at 51×32 px with a soft shadow. No sideways scroll at 320/390 px; unit and e2e pass.

### Onboarding transitions (card morph)

- Rebuilt the step change with Motion 14.7.1 (pinned): one persistent glass card morphs between steps (layout spring, ≈0.75 s, corners kept), its content and the headline/body blur out and sharpen in with a stagger, photos crossfade with a slow settle, the coral glow drifts, the CTA reshapes Next ↔ Get started. Content, copy, Skip/Back/Next/Get started, dots, swipe and arrow keys unchanged in behaviour.
- `npm run test:e2e` 129/129 incl. new checks: old and new headlines overlap with the outgoing one blurred; the same card element morphs (208 px tile ↔ 304 px card, mid-transition width in between); settles to one headline and one photo; reduced motion switches instantly (no blur/fade). Unit 122 (one hosted skip); `npm run test:layout` 0 issues.
- Frame captures at 80–900 ms for 1→2, 2→3 and 3→2; rapid key presses interrupting transitions leave one headline and one photo, no errors. Every element on all three steps on screen at 320/375/390/430 px (fixed: "Get started" was cut off at 320 px; narrow phones now show the label without the arrow circle).
- Bundle grows by about 57 KB gzipped (Motion). Not tested on Safari/iPhone; the reference video did not reach this session, timing follows the written brief.
- Account Access buttons (owner request): Create account and Sign in now sit in the same frosted tray with the same pills as the Journey action bar (shared coral Button; frosted-white secondary). Continue as guest unchanged below. No sideways scroll at 320–430 px; unit and e2e pass.
- Onboarding Get started / Sign in (owner request): every step shows dots, then a coral Get started (next step; finishes onboarding on the last) and a white Sign in pill (opens the email sign-in form on the account screen; Not now returns; hidden for signed-in visitors). "SkyStop" beside the SS. Round Back button removed (back via dots, swipe, arrow keys). Short screens (≤640 px tall) use tighter type. e2e 134/134, unit 122 (one hosted skip), layout 0 issues; every element on screen at 320/375/390/430 px on all steps.

### Design system consolidation (tokens, materials, shared components)

- Audit (before): 9 card radii (1–2 rem), ~20 one-off shadows, 10 one-off font sizes, 3 secondary-button styles, the frosted action tray copied 3×, 2 identical empty-state boxes, ~15 hand-rolled round icon buttons, 2 loading patterns, header gutter 16 px vs content 20 px.
- Implemented: tokens in `src/index.css` (radius control/card/surface/tray, elevation e1–e3 + glow, display/metric/code/micro type, gutter, warning colour, motion durations/easing), glass materials subtle/medium/premium with specular, bevel, warm edge and thickness (panels solid, no blur), coral-glass `sunset`, `btn-secondary`; components in `ui.tsx` (Button variants/sizes, IconButton, Surface, Pill, SectionHeader, TextField, EmptyState, LoadingState, Skeleton) applied to Home, layover setup, Airport, Builder, My plans, Profile, Account Access, onboarding and app loading (re-applied after main removed the booking lookup, Journey, Compare and My flights screens). Documented in `docs/DESIGN_SYSTEM.md`.
- Checks: `tsc` clean; unit 122 passed (one hosted skip); `npm run test:e2e` 134/134; `npm run test:layout` 0 issues at 320/375/390/430 px; before/after screenshots of all 17 audited screens compared by eye; material swatches rendered over warm light; desktop frame and fullscreen captured. Not tested: Safari/WebKit and real iPhones (blur cost, rendering of the glass optics).

### "Dusk" visual redesign (2026-11-13, scheduled redesign task)

- Direction from `design-references/` (owner brief): dark warm canvas with fixed ambient coral/plum/amber light instead of white screens; frosted glass panels with real backdrop blur; recessed `field` inputs; warm-white `pill-on` selected states; floating capsule tab bar with a gliding coral indicator; full-bleed photographic Home hero (next trip's airport, else wing above clouds) melting into the canvas; Airport hero melts into the canvas; boarding pass on `glass-premium`; smoked-glass flight-stack strips; glass toast. Screen transitions via the View Transitions API (push/back slide, tab crossfade; off under reduced motion). Typography unchanged (system font / SF Pro). No Supabase, schema, data or domain logic changes; `src/store.tsx` only wraps route updates in the transition (the notice is cleared before the deferred route change so save confirmations still show).
- `npm run build` (tsc + vite): passed. `npx vitest run`: 122 passed, 1 hosted skipped.
- `npm run test:layout`: 0 issues at 320/375/390/430 px (navigates with motion on, so it exercises the view transitions).
- `npm run test:e2e`: 134/134, run twice. The suite now runs with reduced motion by default (`MOTION=no-preference` to override) because many checks read the screen immediately after a click and the transition commits the new screen a frame later; the onboarding-morph checks still run with motion on. Four checks also wait for their destination screen. With `MOTION=no-preference` 3 of those immediate-read checks fail on timing (131/134): known, test-side.
- Screenshots reviewed at 390 px (all 17 audited screens plus Home empty state, Compare flights, Singapore airport, itinerary setup) and 320 px (6 dense screens): no overlapping controls apart from the transient top toast, which can sit over the Home profile/bell row for up to 5 s (unchanged behaviour).
- Contrast (computed): `ink` on canvas ≈ 17:1, `muted-text` ≈ 9.5:1, `accent-dark` #FF8A70 ≈ 7.8:1. White on coral buttons unchanged from before (bold large text).
- Not tested: Safari/WebKit and real iPhones (backdrop-filter cost, View Transitions support in Safari 18+), photos from images.unsplash.com (blocked in this sandbox; local airport photos were substituted in screenshots).

### Map and wayfinding (Changi pilot)

- Audit (before): terminal bubbles pushed off their points with leader lines; at 320 px the action tray covered the sheet's venue list and the map credit was hidden under the tab bar; three stacked layers at the bottom (sheet, action tray, tab bar).
- Implemented (`src/features/wayfinding/`, `AirportMap.tsx`): pins anchored on their published points with clustering; terminal filter; one coordinated sheet (browse / venue / directions) above the tab bar; light glossy map controls; CARTO light basemap; "How to get there" for the itinerary or one venue at Changi with ordered stops, per-leg minutes, Published time / Estimate / No directions labels and checkpoint flags; current leg framed and highlighted on the map; route lines only from documented geometry (none exists, so none drawn); honest fallback at LIS/LHR/DXB. Research and rules in `docs/WAYFINDING.md`.
- Checks: unit 135 passed (one hosted skip), incl. 13 new wayfinding tests (leg status, no-line rule, T2 without a pin, clustering never overlaps); `npm run test:e2e` 144/144 incl. 10 new wayfinding checks (pins apart, no floor control, step 1/2 content and immigration flag, highlight, no route line, all steps, sheet/controls/credit/tab bar layout, plan kept, Lisbon fallback); `npm run test:layout` 0 issues incl. airport-map at 320/375/390/430 px; screenshots inspected at 320×568/640, 390×844, 430×932 with real OSM tiles.
- Not verified: OpenStreetMap indoor coverage (query service not reachable from this environment); CARTO light style (local build has no CARTO key, so tiles were OSM; production has the key); Safari/iPhone.
- Entry points (owner: could not find directions): "See how to get there" under the time card on the itinerary and on saved plans opens the map on step 1; map button renamed Directions. e2e 146/146 incl. itinerary and saved-plan entry checks (scenario F now picks its own most recent plan from the shared fake backend); unit 135; layout 0 issues.
- Illustrative directions (owner decision: demo app): every itinerary at every airport gets directions; legs without graph data use 5–10 / 12–20 min estimates; curved coral lines between terminal pins; Changi T2 approximate pin; disclaimer removed; planner time calculation unchanged. Unit 135 (one hosted skip), e2e 146/146.

### Visual refinement: restrained light (owner review, 13 Nov 2026)

- Audit: the gloss came from shared foundations: dark Dusk tokens and ambient layer; every glass material layered specular blooms, diagonal streaks, white rims, bevels and coral "thickness"; content panels were frosted glass (20 px blur); buttons and the time budget had inner highlights and strong coral glows; Home's flight stack used smoked glass; heroes melted into the dark canvas.
- Corrected in `src/index.css` (same token names and components): light warm-neutral tokens; materials without highlights, rims, bevels or glows; `panel` solid white; glass only for floating chrome (subtle blur, hairline, soft shadow); flat coral buttons and a matte coral time budget; soft shadows. Desktop stage kept dark (`html.device-stage`). One-offs: photo heroes end with rounded corners and a dark scrim under white text (Home, Airport); Wallet stack strips solid white; boarding pass a solid panel; chips, notices and sheet header without blur; map status labels on light tokens; Account Access glow scaled to 80 % and 82 % opacity around the logo.
- Checks: `tsc` clean; unit 135 passed (one hosted skip); e2e 146/146; layout 0 issues at 320/375/390/430 px; before/after screenshots compared at 375 and 390 px for Home, flight stack, Add flight, booking samples, Airport list and map, Builder, setup, Journey, My flights, My plans, plan detail, Profile, onboarding and Account Access, plus the desktop frame. Not tested on Safari/iPhone.

### Wayfinding, demo data and disclaimers (owner brief, 13 Nov 2026)

- Wayfinding: tapping a venue previews its simulated route from the arrival gate (time, distance, line); How to get there
  in the map and in every activity details sheet; leg-by-leg directions with time, distance, one status pill, generic
  steps, Next stop / Done, All stops; route follows reorder/removal; works at LIS, SIN, LHR, DXB. Simulated data kept in
  `src/features/wayfinding/mock.ts`, never stored as verified coordinates.
- Disclaimers: removed from activity details ("Time is a planning estimate… Source: …"), transfer rows ("· time not
  included", "Access between these locations has not been verified. Not counted."), the time card (two-sentence
  footnote → "Immigration queues not included · 1 transfer not counted") and the buffer info. Safety labels kept:
  immigration required, re-entry via check-in/immigration/security, landside entry check, over time, unknown transfer.
  Sources, sample data, simulated routing, the time model and limitations: Profile → Settings → About & data.
- Checks: `tsc` clean; unit 141 (140 passed, one hosted skip), incl. new route tests (simulated leg minutes match
  distance, lines join stop points, never straight, generic steps with nothing invented, immigration and departure
  checks only from data, deterministic, reorder); e2e 153/153 incl. new checks (venue preview, Lisbon estimated route,
  origin/destination markers, step 3 re-entry checks, single status label, reorder updates route, About & data);
  layout 0 issues at 320/375/390/430 px; wayfinding captures at 320, 375, 390 px with no sideways scroll; build OK.
- Fixed during checks: at 320 px the status pill squeezed the distance into a narrow column (moved onto the time line);
  modal sheets let page text show through (fade animation disables the backdrop blur) → solid white.

### Venue locations (owner request, 13 Nov 2026)

- Details sheet: Locations section grouped by terminal (pin tile + area), count varies by venue type; tapping a location
  opens directions to it. Map venue sheet: location chips switch the route preview. Listed vs simulated kept apart in
  `src/data/venueLocations.ts`; About & data says extra branches are illustrative.
- Checks: unit 146 (145 passed, one hosted skip) incl. 5 new location tests (listed first, gate areas kept, variety,
  zone-safe, deterministic grouping); e2e 157/157 incl. 4 new location checks; layout 0 issues; captures at 320 and
  390 px (Dubai Duty Free 5 in 2 terminals, Aesop 2 in 1 terminal), no sideways scroll.
- Fixed during checks: at 320 px "How to get there" wrapped to three lines in the map venue sheet (buttons now stack
  when narrow); duplicated location text in the venue subtitle removed when chips are shown.

### "Golden hour" visual redesign (scheduled owner direction, 14 Nov 2026)

- Direction: `design-references/` (composition and finish, not typography). System font (SF Pro on Apple devices) kept.
- Design system (`src/index.css`, `docs/DESIGN_SYSTEM.md`): tokens moved to an espresso canvas with slowly drifting
  coral/plum/amber light (still under reduced motion); content on matte frosted glass with real backdrop blur (no
  specular highlights, per the 13 Nov owner review); smoked-glass tab bar and trays; recessed dark inputs; frosted
  secondary buttons; warm-white selected chips; coral gradients for buttons, the time budget and timeline rails.
  Flight passes and Wallet strips are warm "paper" (`.theme-paper` resets text tokens to dark ink) so journey data stays
  crisp. Modal sheets are solid (`sheet-solid`). Status bar and top blur are always dark.
- Screens: new `Backdrop` full-bleed photo behind Add flight (booking reference), Compare flights and the manual
  connection form, with larger titles; booking and compare forms on one `glass-premium` slab; Home with no flights makes
  Add flight the coral-lit focal tile; itinerary and journey timelines use the coral→amber rail.
- Supabase integration, persistence and application logic untouched (styling and markup only).
- Checks: `npx tsc --noEmit` clean; `npx vitest run` 145 passed, 1 skipped (hosted); `npm run build` OK;
  `npm run test:e2e` 157/157; `npm run test:layout` 0 issues at 320/375/390/430 px. Screens reviewed from captures at
  390 px (all tabs, booking, journey, manual connection, airport list/map, activity sheet, builder, plan detail,
  profile, compare). Limitation: activity and hero photos (Unsplash) were blocked in the test environment, so those
  captures show the warm placeholder gradient; bundled airport photos rendered.

### Visual refinement pass (scheduled owner direction, 15 Nov 2026)
Reviewed every main screen at 390 px against `design-references/` and fixed the gaps found:
- Airports list said "2 curated itinerary"; now pluralised correctly.
- Itinerary builder had a flat header; it now sits over the airport's bundled photo (`Backdrop`) with an airport label and
  an editable-name underline and pencil, giving the screen a photographic focal point.
- Add flight left the lower half empty; a short frosted "How it works" list (find booking, see layover, plan what fits)
  now fills it and is hidden once sample bookings are shown.
- My plans ended in empty canvas after the list; a dashed "Plan another layover" tile now leads to Add flight.
Checks: `npm run build` (tsc + vite) OK; `npx vitest run` 145 passed, 1 hosted skipped; `npm run test:e2e` 157/157;
`node tests/e2e/layout-audit.mjs` 0 issues at 320/375/390/430 px. Remote Unsplash images are blocked in the test
environment, so photo backdrops that use them were not visually confirmed there. No data, Supabase or logic changes.

### Visual refinement pass (scheduled owner direction, 16 Nov 2026)
Reviewed every main screen at 390 px against `design-references/`; two screens still lacked a photographic focal point:
- My flights was a plain list on empty canvas. It now sits under the next flight's bundled airport photo (`Backdrop`)
  with a large "N flights ahead" summary, and each flight card shows its connecting airport's photo fading in from the
  right behind the text.
- Profile opened on a small avatar row. It now has a photo header with a frosted identity card (avatar, name, account
  state, saved flights and itineraries counts). Guests see "Saved on this device only" (guest limitation kept visible).
- 320 px check: stat labels wrapped and misaligned the numbers; shortened to "Flights" / "Itineraries".
Checks: `npm run build` (tsc + vite) OK; `npx vitest run` 145 passed, 1 hosted skipped; `npm run test:e2e` 157/157;
`node tests/e2e/layout-audit.mjs` 0 issues at 320/375/390/430 px. Styling and markup only; no data, Supabase or logic changes.

### Visual refinement pass (scheduled owner direction, 17 Nov 2026)
Reviewed every main screen at 390 px against `design-references/`. One overlap issue found:
- Scrolled content showed through the gap between floating action trays (Explore/Save, Save plan, Set my layover times)
  and the floating tab bar, and large text ghosted through the trays. Added a `bottom-fade` material (dark warm gradient
  with a light backdrop blur, masked) behind the tab bar on every tab screen, and behind each `ActionBar` from just
  above the tray down to the screen edge. Content now fades out before the floating chrome. Decorative,
  `pointer-events: none`, hidden from assistive tech.
Checks: `npm run build` (tsc + vite) OK; `npx vitest run` 145 passed, 1 hosted skipped; `npm run test:e2e` 157/157;
`node tests/e2e/layout-audit.mjs` 0 issues at 320/375/390/430 px. Captures reviewed at 320 and 390 px (journey
overview, builder, airport list and map). Styling and markup only; no data, Supabase or logic changes.

### Interactive booking-first onboarding (owner brief, 17 Nov 2026)

- Replaced the three photo slides with an interactive flow on the app's own data: sample booking lookup → time to
  explore (planner budget, adjustable buffer) → real activities with live time left (itinerary engine) → Start planning
  hands a draft to the builder, kept through Account Access (and a reload). Details: `docs/ONBOARDING.md`.
- Checks: `tsc` clean; unit 149 (148 passed, one hosted skip) incl. 3 hand-off tests; e2e 164/164 incl. 25 onboarding
  checks; layout 0 issues; build OK. Captures at 320×640, 375×667, 390×844 for every state; transition measured
  mid-flight (card grows 243 → 460 px over ≈0.35 s; time to explore counts 3h 50m → 2h 20m); reduced motion instant.
- Fixed during checks: header progress collided with the brand (moved to its own row); at 320×640 the three-button
  footer covered the card (only the primary stays pinned); the step-3 time strip scrolled away (now sticky); the card
  stayed blank while growing (content fades in as it unfolds); duplicate screen-reader announcement of errors.

### Onboarding as a guided story (owner feedback, 17 Nov 2026)

- Owner: steps should come one by one, not as choices; very interactive. Rebuilt as six single-task steps (booking →
  drag the plane → buffer question → mood → activities → plan timeline); the action appears only when the task is
  done; manual entry and sign-in moved out of the onboarding (Account Access, Add flight).
- Checks: unit 148 passed (one hosted skip); e2e 166/166 incl. 27 onboarding checks; layout 0 issues; build OK;
  captures at 320×640, 375×667, 390×844 through all steps into the builder (same time left), no sideways scroll.
- Fixed during checks: flight path invisible (unlayered CSS beat Tailwind's `absolute`); plane shadow clipped; buffer
  label wrapping; timeline rail showing through badges; sample rows overflowing at 320 px; Back to step 1 could not
  change the booking (field and samples now stay); two Next buttons during a step change (footer swaps one at a time).

### Onboarding before the booking screen; SS loader (owner feedback, 17 Nov 2026)

- Owner: the booking-reference step belongs after the onboarding; three onboarding steps first. Rebuilt as three
  interactive steps on an example journey (drag the plane → buffer question → pick activities); Get started/Skip →
  Account Access → booking-reference screen.
- Owner: stuck on "Loading SkyStop…". Causes: the whole app, onboarding included, waited for ~25 catalogue requests
  with no timeout. Now: onboarding and Account Access open without waiting; per-airport requests run in parallel;
  15 s timeout with one automatic retry, then the error with Try again. The spinner is replaced by the looping SS
  logo animation (no wordmark).
- Checks: e2e 161/161; unit 148 passed (one hosted skip); layout 0 issues; build OK; captures at 320 and 390 px.

### Focused screens without the tab bar (scheduled redesign run, 18 Nov 2026)

- Finding (390 px captures): the builder, layover setup, booking lookup, journey overview and flight screens stacked
  two floating bars (action tray over the tab bar), hiding the itinerary timeline and weakening the one primary action.
- Change: those routes (`builder`, `trip`, `booking`, `journey`, `results`, `flight`, `compare`) hide the tab bar like
  iOS pushed screens; each keeps its back button, and the action tray drops to the safe-area edge (`[data-focused]`
  redefines `--nav-h`, so all bottom paddings follow). Browse screens (Home, Airports, airport detail/map, My Plans,
  Profile) keep the tab bar. No data, Supabase or logic changes.
- Checks: `npm run build` OK; `npx vitest run` 148 passed, 1 skipped (hosted); `node tests/e2e/layout-audit.mjs`
  0 issues at 320/375/390/430 px. Captures reviewed: builder now shows the first timeline stop above the fold at
  390 px. `npm run test:e2e` 162/162 (two steps that left focused screens via the tab bar now use Back; new
  check that the builder has no tab bar). Not run: hosted tests (owner approval required).
### Conversational onboarding; Get started guest transition (owner brief, 17–18 Nov 2026)

- Onboarding rebuilt as a scripted conversation (one tap, then automatic): question → tapped answer → acknowledgement
  → experience preview → time-budget demo → Account Access. Account Access: Get started / Log in / No account yet?
  Create one. The SS loader plays only on Get started (anonymous session + airport data → Home).
- Visual review: recorded the full first-run at 390×844 and captured 320×640 and 375×667 frame sequences; fixed the
  conversation starting under the splash (now waits for it) and a distorted choice-to-reply morph (replaced by a
  glide-in reply).
- Checks: e2e 156/156; unit 148 passed (one hosted skip); layout 0 issues; build OK.

### Intro slides restored before the conversation (owner feedback, 18 Nov 2026)

- Owner: the first three screens should not have been removed. Restored the original photographic slides unchanged
  (from history) as `IntroSlides`; the flow is splash → slides → conversation → Account Access → Home.
- Checks: e2e 161/161 (new: slides first, Get started through the slides, Sign in / Not now on the slides); build OK;
  captures at 390 and 320 px through the slides into the conversation, no sideways scroll.

### Conversation reworked to feel conversational (owner feedback, 19 Nov 2026)

- Owner: keep the three slides; the conversation was not conversational enough. Now two exchanges (booked? → which
  experience first?), lines stream in letter by letter after a thinking pulse, one line on stage at a time, answers
  collect in a chip trail, SkyStop refers back to the pick, a soft light drifts per phase.
- Fixed during review: taps made while a question was still streaming were ignored (now counted); the thinking dots
  overlapped the outgoing line (now one at a time); Log in on Account Access was invisible on the white tray (the
  dark-theme secondary style; now a solid white pill); the drifting light was too strong (softened).
- Checks: e2e 164/164; unit 148 passed (one hosted skip); layout 0 issues; build OK; recorded at 390×844; frame
  sequences at 320×640 and 375×667.

### Booking-first conversation, saved flight, Home card timing, empty itinerary (owner brief, 19 Nov 2026)

- Conversation (engine and motion kept): booking reference with animated lookup → journey drawing itself with a trip
  timeline → airport photo and connection − buffer = time to explore → multi-select interests → guest session and the
  flight saved (same save path as Add flight, never twice) → Home directly. Not yet and manual entry paths.
- Home card: Arrive SIN · Connection · Depart SIN grouped in one strip; "connection − buffer" under Time to explore;
  View layover kept. Layover details: "No activities planned yet" → Explore activities. Discovery orders by interests.
- Checks: e2e 171/171; unit 148 passed (one hosted skip); layout 0 issues; build OK; recorded at 390×844; frames at
  320×640, 375×667 and 390×844; overnight card (DXB 00:45 → 07:45) checked at 320 px.
- Fixed during review: journey step left half the screen empty (now a trip timeline); 320 px wrapping in the journey
  card and the Home card; interest cards' accessible names began with photo descriptions (now their labels).

### Time-budget instrument, photographic My plans, header legibility (scheduled visual pass, 19 Nov 2026)

- Hierarchy: the time budget was a solid coral slab competing with the coral Save plan button. It is now the
  `instrument` material (coral-lit smoked glass) with a `TimeRing` gauge (buffer hatched, activities coral, transfers
  amber, % of usable time in the centre) and stat tiles; the remaining time stays the focal number and Save plan is the
  only solid coral. The journey overview's usable-time card uses the same instrument. Same text and labels, so tests
  that read "Time budget" are unchanged.
- My plans felt empty: now a photographic header (next plan's airport) with a summary line, and each plan card has the
  photo on top and a glass strip with arrive and depart times joined by a bar of how the layover is spent. Loading
  shows skeletons. Header titles over photos got a text shadow and a stronger top scrim (Changi photo was bright).
- Fixed during review: at 320 px the remaining time wrapped beside the ring (ring now scales down, metric stays on one
  line). e2e locator for the saved-plan card used a styling class (`button.ph`); now a role locator.
- Checks: e2e 171/171; unit 148 passed (one hosted skip); layout audit 0 issues at 320/375/390/430; build OK;
  screenshots reviewed at 390×844 and 320×568 (activity photos are blocked in this sandbox, airport photos bundled).

### Manual Add flight as one journey route (scheduled visual pass, 20 Nov 2026)

- The manual connection form was three generic stacked panels (origin/destination inputs, connection, buffer). It is
  now one "Journey route" surface: a flight path runs down the left edge through Flying from (hollow dot) → Connecting
  airport (glowing coral plane marker, the focal stop) → Final destination (amber dot). The connection's arrival,
  departure and planning buffer sit in a coral-lit "Layover window" (`instrument` material) under that stop; the
  usable-time breakdown below uses the same instrument material instead of a second coral panel. Same labels, inputs,
  validation and save path; no data, Supabase or logic changes.
- Fixed during review: at 320 px the nested window squeezed the date inputs and wrapped "1h 30m" (window now spans the
  full surface width, buffer labels don't wrap); the flight path showed through the translucent window (solid base).
- Checks: `npm run build` OK; `npx vitest run` 148 passed, 1 skipped (hosted); `npm run test:e2e` 171/171 (one locator
  updated from the removed `Connection` region to `Journey route`); `node tests/e2e/layout-audit.mjs` 0 issues at
  320/375/390/430. Captures reviewed at 390×844 and 320×568: empty, suggestion list open, filled. Not run: hosted tests
  (owner approval required). Activity photos remain blocked in this sandbox.

### Itinerary timeline and activity detail (scheduled visual pass, 22 Nov 2026)

- The itinerary was a list of small rows with a "N. X of Y used" caption above each. It is now one shared
  `ItineraryTimeline` (`src/components/Timeline.tsx`): arrival and departure are glass time stubs (`tl-anchor`) with a
  glowing plane node; each stop has a numbered node on the coral rail and a card with photo, name (two lines, no
  truncation), duration, terminal and zone tag, and a footer with "X of Y used" plus the stop's actions; a strip along
  the card's bottom edge shows the time before the stop (dim) and the stop's own slice (bright). Transfers are capsules
  on the rail. Saved plans (`PlanDetail`) now use the same read-only timeline instead of plain activity rows, and a stop
  opens its details there too.
- Activity details (`ActivitySheet`) were a titled sheet with a photo box and three separate stat boxes. Now photo-led:
  the venue photo fills the top of the sheet with the category chip, name and terminal on it; Close and the handle float
  over it; one glass fact strip (time, price, access); locations grouped per terminal in cards. Missing photos show the
  category icon faintly instead of an empty box. Same labels, dialog name, buttons and data; no Supabase or logic changes.
- Fixed during review: at 320 px the stop's meta line and zone tag wrapped word by word beside the remove button
  (actions moved into the card footer, terminal on its own line); the photo fallback icon overlapped the sheet title.
- Checks: `npm run build` OK; `npx vitest run` 148 passed, 1 skipped (hosted); `npm run test:e2e` 171/171;
  `node tests/e2e/layout-audit.mjs` 0 issues at 320/375/390/430. Captures reviewed at 390×844 and 320×568: builder,
  saved plan, activity sheet. Not run: hosted tests (owner approval required). Activity photos are blocked in this
  sandbox, so the cards were reviewed with the placeholder.

### Reactive itinerary planning: simulated flight updates (22 Nov 2026)

- Added flight updates kept apart from the booking (`src/features/flightUpdates/`, see docs/FLIGHT_UPDATES.md): an
  effective-flight view feeds the existing `computeItinerary`, so Home, layover details, builder, My Plans, My Flights
  and the alerts show the same numbers. Planning impact, a one-off Home notice, a plan review with rule-based suggestions
  (Apply changes / Keep my plan) and Settings → Demo controls (five scenarios + Reset). No schema or Supabase changes;
  updates are simulated, stored on the device and labelled "Simulated update".
- Checks: `npx tsc -b` clean; `npm run build` OK; `npx vitest run` 169 passed, 1 skipped (hosted) — 21 new flight-update
  tests; `npm run test:e2e` 202/202 (31 new: DH5PRZ demo flow with a genuine 25m conflict, keep, builder, apply saved
  once with booked times unchanged, notice not repeated, scenarios B–E, reset; AXR7KD with the brief's times 23:35 →
  22:50, → 01:35 +1, 11:15 → 12:45, gate B12 → D24 with Changi's transfer data); `node tests/e2e/layout-audit.mjs`
  0 issues at 320/375/390/430 including the four new states.
- Reviewed at 320×568, 375×667, 390×844 (`docs/screenshots/flight-updates/`) and a 30 s recording of the flow at 390.
- Fixed during review: the review's Was/Now metrics wrapped at 320 px; the gate note appeared twice (gate row and update
  line); the combined gate + time result did not mention the unverified walk.
- Not run: hosted tests (owner approval required); no live airline data exists to test against. Updates are per
  device (localStorage), not synced between devices.

### Profile without a photo; intro slides end on Home (22 Nov 2026)

- Profile: the background photo (Heathrow) is removed; the identity card now starts right under the header.
- Intro slides: Get started on the last slide opens Home with no saved flight (SS transition, guest session), instead
  of the booking conversation. Failure shows "SkyStop couldn’t start." with Try again. Skip / Sign in unchanged. The
  conversation code is kept but no longer reachable; its 27 browser checks were replaced by 9 checks of the new flow.
  **Correction (23 Nov):** this was a misreading of the owner's instruction (skip the slides, not the conversation);
  reverted in the restoration entry below.
- Checks: `npx tsc -b` clean; `npx vitest run` 169 passed, 1 skipped (hosted); `npm run test:e2e` 184/184;
  `node tests/e2e/layout-audit.mjs` 0 issues at 320/375/390/430 (welcome and profile included).

### Map modes: Explore, Plan, Directions (22 Nov 2026)

- One map, three modes (docs/WAYFINDING.md): Explore (venue markers, compact venue preview with Add/Remove, Build
  itinerary; no route), Plan (only the plan's numbered stops, every leg with its time, the builder's time budget,
  reorder/remove in place), Directions (one leg: origin, destination, one line, steps). Each mode is a stack entry, and
  the stack is mirrored in browser history, so app and browser Back return to the previous mode; Explore restores its
  filters, search, focused venue and camera. The Explore budget line now uses `computeItinerary` (includes counted
  transfers), matching the builder.
- Checks: `npx tsc -b` clean; `npm run build` OK; `npx vitest run` 175 passed, 1 skipped (6 new in
  `views.test.ts`); `npm run test:e2e` 191/191 (map section rewritten: Explore markers/preview/no route, list↔map search,
  Plan numbering/budget/reorder, Directions single leg, Back and browser Back between modes, Explore state restored,
  Lisbon fallback, venue locations, saved plan); `node tests/e2e/layout-audit.mjs` 0 issues at 320/375/390/430
  (plan-map, plan-map-stops, directions-map added; the audit now ignores content inside its own scroller or clipped by
  the map).
- Reviewed side by side at 320/375/390 (`docs/screenshots/map-modes/`) and a 22 s recording at 390.
- Known limits: venue spots and lines are illustrative; at 320×568 the Directions band is small (the origin can sit
  under the destination label until the map is panned).

### Assignment 2 QA audit on production (22 Nov 2026)

Full report: docs/QA_REPORT.md. Live site (06a6fe6) driven in a fresh browser at 390/375/320: 38/39 checks each (the
miss is the onboarding conversation, which had been bypassed by mistake in ea6884e — see the restoration entry below); database rows verified through each guest's own session;
RLS verified (no session 401; second guest 0 rows, save_plan 403). Suites: typecheck clean; vitest 175 passed, 1 skipped;
build OK; DB harness 17/17; e2e 191/191 with reduced motion and, after fixes, 191/191 with animations; layout 0 issues.
Fixed: Leaflet teardown error during camera animations (AirportMap), unhandled view-transition promise (store), test
waits for animated transitions; SPEC/README/ARCHITECTURE/REQUIREMENTS/DEMO_SCRIPT brought up to date. Lint not configured.

### Booking-first onboarding restored (23 Nov 2026)

- Cause: commit ea6884e (22 Nov) misread "Get started should bring the user to Home with no saved flight" and made the
  last intro slide skip the conversation. The owner's intent: Get started skips the *intro slides*, not the conversation.
- Restored `src/screens/Welcome.tsx` and `src/features/onboarding/IntroSlides.tsx` from cabd046 (unchanged since), then:
  Get started and Skip on any slide open the conversation; swipe / arrow keys / dots still move between slides, and
  moving on from the last slide opens the conversation. `Onboarding.tsx` was never changed; one fix: a question
  cancelled by Skip no longer raises an unhandled "aborted" rejection.
- Tests: the 27 conversation checks from cabd046 merged back into the current suite (Account Access now reached via
  the conversation's Skip) plus 5 new intro checks (Get started on slides 1, 2, 3; moving on from slide 3; Skip).
  A date-dependent check in the flight-update block ("5 Dec") made date-independent.
- Checks: `npm run typecheck` clean; `npx vitest run` 175 passed, 1 skipped; `npm run build` OK; `npm run test:e2e`
  214/214 with reduced motion and 214/214 with `MOTION=no-preference`; `node tests/e2e/layout-audit.mjs` 0 issues;
  local walkthrough with animations (AXR7KD, Dining + Attractions → Home → itinerary → save → My Plans) 11/11.
  Not yet re-verified on the live site (not deployed, by instruction).

### Visual refinement: Add flight and Profile identity (23 Nov 2026, scheduled redesign run)

- Reviewed `design-references/` and screenshots of every screen at 390 px. Weakest screen: Add flight ("Find your
  journey") — headline, form, a separate button and a tall "how it works" list stacked as four generic boxes.
- Add flight: full-bleed photo hero with coral light; display headline on the photo; one frosted form slab holding the
  reference field, the primary action and "I can't find my flight" (divided by "or"); "how it works" is now a compact
  three-step coral rail. Validation, sample lookup and navigation logic unchanged.
- Profile: identity card uses the coral-lit `instrument` material with a sunset ring around the avatar; stats as
  recessed tiles. No background photo (owner decision of 22 Nov kept).
- Checks: `npx tsc --noEmit` clean; `npx vitest run` 175 passed, 1 skipped; `npm run build` OK; `npm run test:e2e`
  219/219 (reduced motion); `node tests/e2e/layout-audit.mjs` at 320/375/390/430 px: 0 issues.
  Limitation: remote photos (Unsplash) are blocked in the test environment, so screenshots show the gradient
  placeholder in the hero; not verified on the live site.

### Visual refinement: Profile as one composed screen (24 Nov 2026, scheduled redesign run)

- Reviewed `design-references/` and screenshots of every screen at 390 px. Weakest screen: Profile — two equal-weight
  account buttons in their own box, travel documents as two generic stacked inputs, and a plain settings list.
- Identity card (coral-lit `instrument`) now carries the guest's one main action: Create account (coral), with Sign in
  as a quiet text action beside "Keep your plans on any device." Stats are one divided strip. The Account section
  (photo, name, email) appears only once signed in.
- Travel documents: one burgundy `passport` surface (gold labels, faint guilloche rings) used both while editing (fields
  written into the passport, `passport-field`) and once saved (Nationality / Residence rows, Edit / Remove). Saving
  still goes through `saveProfile` / `deleteProfile`; Enter now submits the form.
- Settings: iOS-style inset grouped list (`group-row`) with coral icon wells and inset hairlines; Log out in error red.
  No background photo (owner decision of 22 Nov kept). No schema or data-access changes.
- Checks: `npm run build` OK (tsc clean); `npx vitest run` 175 passed, 1 skipped; `npm run test:e2e` 219/219
  (reduced motion); `node tests/e2e/layout-audit.mjs` at 320/375/390/430 px: 0 issues. Profile screenshots checked
  at 390 and 320 px (guest, saved passport, settings). Not verified on the live site.

### Visual refinement: My flights as a wallet of flight tickets (25 Nov 2026, scheduled redesign run)

- Reviewed `design-references/` and screenshots of every screen at 390 px. Weakest screen: My flights — one flat dark
  row per flight with a photo bleeding in from the side, a coral full-width Add flight button and a mostly empty page.
- Hero: the next flight's airport photo behind "N flights ahead" and three frosted summary tiles (total layover hours
  ahead, flights with an itinerary, past flights).
- Each flight is a ticket: airport photo window (code, city, "In N days" countdown; coral on the next flight), a route
  rail with the layover as the coral node and its duration (arrive-from / depart-to codes with times when the route is
  known; arrive / depart times otherwise), a perforation, and a stub with the date and itinerary status. The next
  flight uses the coral-lit `panel-accent`; past flights are dimmed. Remove stays a separate 44 px button on the photo.
  Add flight is the dashed "add" tile used in My plans; the empty state is the glass card used in My plans.
- Data, sorting, flight-update changes and the remove sheet (with `removePlan`) are unchanged.
- Tests: `tests/e2e/journey.mjs` My flights check now expects the ticket order (hub, origin, destination per card)
  instead of the old "via XXX" text; `tests/e2e/layout-audit.mjs` also visits My flights with three routed flights
  (`my-flights-routes`) and can take full-page shots (`FULL=1`).
- Checks: `npm run build` OK (tsc clean); `npx vitest run` 175 passed, 1 skipped; `npm run test:e2e` 219/219;
  `node tests/e2e/layout-audit.mjs` at 320/375/390/430 px: 0 issues. Screenshots checked at 390 and 320 px.
  Remote (Unsplash) photos blocked in the test environment; bundled airport photos only. Not verified on the live site.

### Visual refinement: Your journey as a boarding pass (26 Nov 2026, scheduled redesign run)

- Reviewed `design-references/` and screenshots of every screen at 390 px. Weakest screen: Your journey (booking
  result) — a small inset photo, a generic vertical list of four stops with the layover as a box between them, a
  separate info card, and the time budget peeking behind the action tray at first sight.
- Full-bleed photo of the connecting airport behind the header (`Backdrop`), with the focal point on the photo:
  "Connecting in SIN" pill, the city as a display headline, the layover length and date, and a frosted route capsule
  (origin — coral hub — destination).
- Flight timeline is one boarding pass: Flight 1 and Flight 2 as horizontal legs (big codes, local times, cities,
  dashed flight path with the flying time, "+1" on next-day arrivals, the hub code in coral) joined by a coral
  layover band (duration, land and take-off times) between dashed perforations.
- The buffer explanation moved inside the time budget instrument (one surface instead of two). Save, explore,
  duplicate-save and navigation logic unchanged; no data or schema changes.
- Checks: `npm run build` OK (tsc clean); `npx vitest run` 175 passed, 1 skipped; `npm run test:e2e` 219/219;
  `node tests/e2e/layout-audit.mjs` at 320/375/390/430 px: 0 issues. Screenshots checked at 390 and 320 px.
  Remote (Unsplash) photos blocked in the test environment; bundled airport photos only. Not verified on the live site.

### Visual refinement: airport discovery as photo tiles and itinerary cards (27 Nov 2026, scheduled redesign run)

- Reviewed `design-references/` and screenshots of every screen at 390 px. Weakest screen: the airport list (discovery)
  — a separate "usable time" panel, a curated itinerary card with a long dashed list, a coloured fit box and a full-width
  secondary button, then six identical text rows with small thumbnails.
- Hero: the activity / itinerary counts and, once times exist, "X usable time · Y still free" share one frosted capsule on
  the photo (no separate panel). Hero height is capped to 66% of the viewport so the capsule stays above the action tray
  at 320×568.
- Curated itineraries: photo cards (first stop's photo fills the top, the other stops as a stack of round photos), the
  fit result as a green / coral glass pill on the photo, the ordered stops on a short coral rail, and "Use this
  itinerary" as a frosted pill with a coral arrow. With two or more itineraries they scroll sideways with snap.
- Activities: two-column photo tiles (duration chip, name clamped to two lines, category and price, terminal and access);
  the Add / Select / Remove button floats on the tile (44 px, same accessible names); selected tiles get a coral edge.
  Search and the category chips sit in one frosted dock. Same data, filters, selection and navigation; no Supabase,
  schema or logic changes.
- Layout audit gains `airport-list-planned` (Changi with times and two selected activities).
- Fixed during review: hero capsule under the action tray at 320×568; "still free" split across lines; tile names were
  not clamped (`block` overrode `line-clamp`).
- Checks: `npm run build` OK (tsc clean); `npx vitest run` 175 passed, 1 skipped (hosted); `npm run test:e2e` 219/219
  (reduced motion); `node tests/e2e/layout-audit.mjs` at 320/375/390/430 px: 0 issues. Screenshots checked at 390 and
  320 px. Remote (Unsplash) activity photos are blocked in the test environment, so tiles were reviewed with the
  category-icon placeholder. Not verified on the live site; hosted tests not run (owner approval required).

## Assignment 3: SkyStop × ViaVia integration

### Milestone 1: time in the city and ViaVia guides on the Journey screen (11 Dec 2026)

Scope: plan pieces A, B, E and G (Journey screen only) from `docs/integration/INTEGRATION_VIAVIA.md`. No Supabase
schema or data changes; no push.

- **A, `src/data/cityAccess.ts`.** SIN, LIS, LHR, DXB in the `CityAccess` shape of `skystop-v1.yaml`, with
  `verification` per value, `sources` (URLs) and the wording each source gives. Values approved by the student on
  11 Dec 2026 before use. Official: SIN taxi 20–30 (Changi Airport), LIS metro 18–31 (Metro de Lisboa), LHR Elizabeth
  line 27–40 (heathrowexpress.com, heathrow.com). Planning estimates: all passport-control allowances (SIN/LIS/DXB 30,
  LHR 45 based on the Border Force 45-minute service standard) and DXB travel 25–35 (no official journey time exists;
  Dubai Airports gives metro hours and 24/7 taxis only). Limitations: no source page shows a "last updated" date;
  Changi and Metro de Lisboa give the airport-to-city direction only, and the same figure is used for the way back.
- **B, `src/domain/cityTime.ts`.** `timeInCity` = usable − to.max − from.max − 2 × immigration, floored at 0;
  `LAYOVER_GUIDE_MIN = 60`. Sample bookings: AXR7KD (SIN) 500 min, BQ3LMV (LIS) 108, CJ8NWT (LHR) 40 (no layover
  guides), DH5PRZ (DXB) 170.
- **E, `src/api/viavia.ts` + `viavia.mock.ts`.** Typed client for `viavia-v1.yaml`: base URL, 15 s request timeout,
  errors parsed by `error.code` (plus client codes timeout / network / bad_response / http_error), `Retry-After` on 429,
  `/health` wake on app start with a "waking" state (5 s first try, then up to 75 s). Live or sample data per operation
  (`VITE_VIAVIA_LIVE`, `VITE_VIAVIA_MOCK`, `?viavia=mock|live`), default all sample data because ViaVia has only
  `/health` live and CORS is not on yet. Sample guides are labelled in the data and on screen. Mock scenarios
  (`?viavia_scenario=cold|down|empty|error|slow`) exercise the states. Account, wallet, purchase and OAuth endpoints
  follow in Milestones 3 and 4.
- **G, Journey screen.** "Time in {city}" inside the time budget (formula, mode, official/estimate labels, sources
  sheet with links), "ViaVia guides for a few hours in {city}" or the reason there are none, "Guides for {city}" for
  the destination, night-time note for layovers starting 22:00–05:00, guide detail sheet (description, ViaVia's
  minimum layover against SkyStop's usable layover, price). Guides are ordered by the traveller's interests using the
  agreed category mapping, never hidden. ViaVia is woken on app start (`App.tsx`).

Commands and results (macOS, Node 24.13.0):

| Command | Result |
|---|---|
| `npm run typecheck` | exit 0, no errors |
| `npx vitest run` | 19 files passed, 1 skipped (hosted); **280 passed**, 1 skipped. Was 175 before; +105 new: `src/domain/cityTime.test.ts` 21, `src/api/viavia.contract.test.ts` 47, `src/api/viavia.test.ts` 26, `src/features/viavia/guides.test.ts` 11 |
| `npm run build` | built OK (tsc clean); existing >500 kB chunk warning unchanged |
| `npm run test:e2e`, `npm run test:layout` | **not run**: Playwright is not installed on this machine (the scripts take it from the environment). Planned for Milestone 5. |

Contract tests (`viavia.contract.test.ts`) load `docs/integration/viavia-v1.yaml` and validate with Ajv (JSON Schema
2020-12 + formats): the contract's own examples; every sample guide as `GuideSummary` and `GuideDetail` (with and
without an airport); listing 42 equals the contract example field for field; every mock response for 8 airport/kind
combinations as `ListingList` plus the contract rules (city match, layover ≤ max_minutes, rating-then-newest order,
hidden guides never listed); unknown airport equals the contract's `unknown_airport` example; 8 error cases (400
`invalid_param` ×6, 404 `not_found`, 410 `listing_unavailable`) as `Error` with a status the contract documents and a
code from its list; `API-Version: 1` on every response. A manual probe confirmed the validator rejects a guide with a
missing field and a price without two decimals.

Manual check in the browser at 390 × 844 (Vite dev server, sample data):
- AXR7KD: time in Singapore 8h 20m ("Time for the city"); 6 Singapore layover guides (4 shown, "Show all 6 guides");
  3 Paris guides; guide sheet for "48 hours in Paris" and "Hawker lunch in Chinatown"; sources sheet with links.
- CJ8NWT: time in London 40m ("Too short for the city"); "No layover guides: … about 40m in London … Guides start at
  1h"; 2 Singapore destination guides.
- DH5PRZ: night-time note (lands 00:45); 2 Dubai layover guides; "No ViaVia guides for Tokyo yet." empty state.
- States: `cold` showed "ViaVia is waking up…" with skeletons, then the guides; `error` showed "… could not load" with
  "Try again" for both lists; `down` showed waking, then both errors after about 10 s.
- Fixed during review: sheets opened inside the page (an animated ancestor trapped `position: fixed`; sheets now render
  on `<body>`), "SkyStop" lower-cased in the source labels, the guide cover placeholder collapsing to zero height, and
  the minimum-layover sentence comparing ViaVia's whole-layover figure with time in the city (now with the usable
  layover).
- Not checked yet: 320 px width, keyboard-only pass through the new sheets, screen reader, live ViaVia (no endpoint
  besides `/health` is live and CORS is off).

### Milestone 2: SkyStop's city-access API for ViaVia (11 Dec 2026)

Scope: plan pieces C and D. No Supabase access, no schema changes; no push, not deployed.

- `api/_lib/skystopApi.ts`: Web `Request` → `Response` handlers. `/health` (no key) → `{status:"ok",version:"1.0.0"}`.
  `/airports/{iata}/city-access` checks, in this order: `CITY_ACCESS_API_KEY` set (else 500 `internal_error`, no key
  accepted), `X-Api-Key` (SHA-256 of both sides, then `crypto.timingSafeEqual`, else 401 `invalid_api_key`), `iata`
  three upper-case letters (else 400 `invalid_param`, `details.param = "iata"`), supported airport (else 404
  `airport_not_supported` with `details.iata` and `details.supported`). 200 body is exactly `access` from
  `src/data/cityAccess.ts` (the same module the Journey screen uses; review fields are not sent). Every response:
  `API-Version: 1`, JSON, no CORS headers.
- Routes: `api/v1/health.ts`, `api/v1/airports/[iata]/city-access.ts` (`export function GET`). The `iata` value is read
  from the request path, or from the `iata` query parameter if the runtime reports the file path.
- `vercel.json`: `/((?!api/).*)` → `/index.html`. Vercel serves static files and functions before rewrites (vercel.json
  reference, rewrites section), and the pattern also excludes `/api/` explicitly.
- `tsconfig.json` and the Vitest config now include `api/`. New script `npm run test:contract:live`.

Commands and results:

| Command | Result |
|---|---|
| `npm run typecheck` | exit 0 (now also covers `api/`) |
| `npx vitest run` | 20 files passed, 1 skipped; **310 passed**, 1 skipped (+30 in `api/_lib/skystopApi.contract.test.ts`) |
| `npm run build` | built OK |
| ESM runtime check: `tsc` the two routes to ES modules (`"type":"module"`), `import()` them in Node 24, call `GET` | health 200; LHR 200 (27–40 min); no key 401 `invalid_api_key`. Confirms the `.js` import paths resolve at runtime. |
| `npm run test:contract:live` against a local stand-in for Vercel (`dist/` + compiled functions + the `vercel.json` rewrite, random key) | **47/47 PASS** (health, 4 airports, 401 ×2, 400 ×2, 404, rewrite of `/connect/viavia/callback`, `/api` not rewritten) |

Contract tests (`api/_lib/skystopApi.contract.test.ts`) load `docs/integration/skystop-v1.yaml` and validate with Ajv:
the contract's examples; `/health` 200; city-access 200 for SIN, LIS, LHR, DXB through the real route module; 401 for a
missing key, a wrong key, a same-length key one character off, the key in upper case, and the key one character longer;
401 before any parameter check; 400 for `sin`, `SI`, `SING`, `S1N`, `%20SIN`, empty; 404 for CDG, JFK, HND, ZZZ with the
supported list from the contract example; 500 when the key is not configured; a test asserting every error code listed
in the contract was produced; `vercel.json` sends `/`, `/connect/viavia/callback` and `/journey/AXR7KD` to the app and
never `/api/*`.

Not verified yet: the real Vercel deployment (nothing pushed). The Vercel docs do not describe `[param]` folders in `/api`
for non-Next projects or `.js` extensions under ESM; both are handled defensively and are first on the post-deploy
check (`npm run test:contract:live` against https://skystop.vercel.app). Timing safety is by construction
(`timingSafeEqual` on fixed-length digests), not measured.

### Milestones 1–2 on production (11 Dec 2026)

Pushed `main` to GitHub (`3c28285..f6602c8`) with the owner's go-ahead; Vercel deployed it in about 30 s
(`/api/v1/health` went from 404 to 200). Checked on https://skystop.vercel.app:

| Check | Result |
|---|---|
| `curl https://skystop.vercel.app/api/v1/health` | 200 `{"status":"ok","version":"1.0.0"}`, `API-Version: 1`, `application/json` |
| `GET /api/v1/airports/{SIN,sin,CDG}/city-access`, no key / wrong key | 500 `internal_error` "not configured": `CITY_ACCESS_API_KEY` is not set in Vercel yet, so the API fails closed as designed. This also shows the `[iata]` function route and its `.js` imports work on Vercel. |
| `GET /connect/viavia/callback` | 200 `text/html`, the app's `index.html` (rewrite works) |
| `GET /` | 200 |
| Journey screen, AXR7KD, 390 × 844 (in-app browser) | "Time in Singapore 8h 20m", 4 of 6 Singapore layover guides shown, "Sample data" labels present |
| Console errors | 7 × `ERR_BLOCKED_BY_CLIENT`: the sample guides' placeholder cover URLs (`example.supabase.co`), which never load; the coral placeholder is shown instead. No script errors. |

Still to do on production: set `CITY_ACCESS_API_KEY` in Vercel, redeploy, then
`CITY_ACCESS_API_KEY=… npm run test:contract:live` (the owner runs it locally so the key stays off this log).

### Milestone 3: ViaVia account linking (11 Dec 2026)

Scope: plan piece F (and the Profile part of G). ViaVia's `/connect`, `/oauth/token`, `/oauth/revoke` and `/me` are not
live yet, so they run against the sample account in `src/api/viavia.mock.ts` (labelled "Sample account" in the UI).
SkyStop's side (PKCE, `state`, redirect, callback route, token storage, revoke, 401 handling) is the code that will run
live; switching is `VITE_VIAVIA_LIVE=exchangeToken,revokeToken,getMe`. No Supabase changes, no push.

- `src/features/viavia/connect.ts`: PKCE S256 (`crypto.subtle`, 64-char verifier), random `state`, verifier in
  `sessionStorage` (this tab), whole tab sent to `https://viavia.onrender.com/connect?client_id=skystop&redirect_uri=…&
  response_type=code&code_challenge=…&code_challenge_method=S256&state=…`. Callback: `state` must match or nothing is
  exchanged; pending sign-ins expire after 10 min; one exchange per callback (React StrictMode safe); code and state
  removed from the address bar at start-up. Token + username + expiry in `localStorage` (this browser). Disconnect:
  `POST /oauth/revoke`, token forgotten even if ViaVia cannot be reached. Any 401 to a request that carried the token,
  or a token past 30 days → "Connection ended / Connect again". Signing out of SkyStop also disconnects ViaVia.
- Routes: `/connect/viavia/callback` → `viaviaCallback` screen (spinner, then back to where the traveller started with
  "Connected to ViaVia as @user", or an error with Try again / Back to SkyStop). Desktop device frame: the top window
  navigates, so ViaVia's page is never framed.
- Profile: "ViaVia" section (connect, "Connected as @user", wallet balance from `/me`, disconnect, connect again).
- Redirect URIs: `https://skystop.vercel.app/connect/viavia/callback`, `http://localhost:5173/connect/viavia/callback`.

| Command | Result |
|---|---|
| `npm run typecheck` | exit 0 |
| `npx vitest run` | 21 files passed, 1 skipped; **338 passed**, 1 skipped (+23 `connect.test.ts`, +5 contract) |
| `npm run build` | built OK |

Tests cover: RFC 7636 Appendix B S256 vector; authorize URL has exactly the contract's parameters; full start → consent
→ callback → connected; verifier only in sessionStorage and removed after use; wrong `state` and a callback this tab did
not start are rejected with no token request; declined consent; double callback exchanges once; code > 5 min →
`invalid_grant`; callback > 10 min not exchanged; reused code, wrong verifier, wrong redirect URI → `invalid_grant`;
unregistered redirect refused; revoke → 204 then 401; disconnect while ViaVia is down; 401 → ended state; bad token on
`GET /listings/{id}` → 401 → ended; 401 without a token does not end the link; 30-day expiry; corrupt storage. Contract:
`TokenRequest`, `TokenResponse`, `Me`, `Error` (`invalid_grant`, `invalid_request`), the `Unauthorized` example, 204 revoke.

In-app browser, localhost:5173, 390 × 844 (sample account): Profile → Connect ViaVia → callback → back on Profile with
toast "Connected to ViaVia as @sample_traveller", URL `/`, verifier gone; wallet €8.50 (sample); token revoked on the
sample ViaVia side + reload → "Connection ended" + "Connect again" → reconnect OK; Disconnect → token revoked, "Disconnected";
forged `/connect/viavia/callback?code=forged&state=forged` → "did not start in this tab", nothing stored;
`?viavia_scenario=declined` → "You did not allow…", Back to SkyStop → Profile. Desktop frame (1280 × 900): same
round trip, top and frame URLs clean afterwards. Not checked: live ViaVia (not deployed), 320 px, screen reader, Safari.

Production (11 Dec 2026, pushed `5eaf4f8..3b5acb8` with the owner's go-ahead; new bundle served after ~40 s): on
https://skystop.vercel.app at 390 × 844, Profile → Connect ViaVia (sample account) → `/connect/viavia/callback` (served
by the `vercel.json` rewrite) → back on Profile, "Connected as @sample_traveller", wallet €8.50, URL `/`; Disconnect →
token revoked; forged callback → "did not start in this tab", nothing stored. `/api/v1/health` still 200.

### Fix: ViaVia guides on saved flights (11 Dec 2026)

Problem: guides were only on Add flight → Find my journey. Home → View layover and My flights → saved flight both open
the saved-flight screen (`PlanDetail`), which had none. Fix: `PlanDetail` renders the same `CityTime` (own panel, under
the time budget) and `JourneyGuides` (after the itinerary and its buttons) through `tripFromPlan()`
(`src/features/viavia/guideTrip.ts`), which takes usable time from `computeItinerary` (so a flight update counts) and the
saved destination. The components now take a narrower `GuideTrip` type; a hand-entered flight with no destination
shows no destination guides. Itinerary, budget, Explore activities, map and Edit plan are unchanged.

| Command | Result |
|---|---|
| `npm run typecheck` | exit 0 |
| `npx vitest run` | 22 files passed, 1 skipped; **347 passed**, 1 skipped (+9 in `guideTrip.test.ts`) |
| `npm run build` | built OK |

Regression tests: for all four sample bookings, a flight saved the way Journey saves it gives the same connection,
destination, usable time, arrival and city-time fit as Find my journey (500 / 108 / 40 not eligible / 170 min); a flight
update changes it; no destination → no destination guides; Home and My flights still route to the saved-flight screen,
and both it and Journey render `CityTime` and `JourneyGuides`.

In-app browser, localhost:5173, 390 × 844: saved AXR7KD (guest account, normal save path); Home → View layover → "Time in
Singapore 8h 20m", 4 layover guides, "Guides for Paris", sample-data labels, time budget and Explore activities still
shown; My flights → saved flight → same, guide sheet opens; Find my journey BQ3LMV still shows 1h 48m and 1 Lisbon guide.

Production (11 Dec 2026, pushed `3b5acb8..5b0bf7b`, bundle `index-CUA9eJz_.js`): saved DH5PRZ on https://skystop.vercel.app
(guest, normal save path); Home → View layover and My flights → saved flight both show "Time in Dubai 2h 50m", 2 Dubai
layover guides, "Guides for Tokyo", with the time budget and Explore activities unchanged.

### Live ViaVia account linking (17 Dec 2026)

ViaVia's status report (14 Dec) lists `/health`, `/connect`, `/oauth/token`, `/oauth/revoke` and CORS as live. Checked
from here with curl: health 200 (52 s from a cold start); preflight from `http://localhost:5173` 204 with
`Authorization, Content-Type, Idempotency-Key` allowed and `API-Version, Retry-After` exposed; `/oauth/token` with an
unknown code 400 `invalid_grant`; `/connect` with an unregistered redirect 400 and no redirect; with the localhost
redirect 302 to ViaVia's login; `/me` 404 (not live, as reported).

Change: `LIVE_BY_DEFAULT = getHealth, exchangeToken, revokeToken` in `src/api/viavia.ts` (env `VITE_VIAVIA_LIVE` or
`?viavia_live=` replace it). Listings, wallet and purchases stay sample. A 401 ends the link only when it comes from the
system that issued the token; the wallet is not asked from sample data for a real account; sample queries no longer
wait for ViaVia to wake, and the waking notice shows only for live guides.

| Command | Result |
|---|---|
| `npm run typecheck` | exit 0 |
| `npx vitest run` | **351 passed**, 1 skipped (+4: default live list, `?viavia_live=`, sample 401 vs live 401, live Connect goes to ViaVia `/connect`) |
| `npm run build` | built OK |

End to end, in-app browser, localhost:5173, 390 × 844, real ViaVia: Profile → Connect ViaVia → ViaVia login page →
the owner signed in and pressed Allow (SkyStop never handled the password) → back on SkyStop, URL `/`, verifier
removed, "Connected as @gleda", token valid 30 days, wallet line says it appears once ViaVia's wallet is live.
Requests: `POST /api/v1/oauth/token` 200 (328 ms), `GET /api/v1/health` 200. Disconnect → `POST /api/v1/oauth/revoke`
204 (223 ms), token forgotten. Not checked yet: production URL (not pushed), declined consent on real ViaVia, and a 401
after revoke (needs `/me` or `/listings/{id}` live).

Production (17 Dec 2026, pushed `5b0bf7b..07a1712`, bundle `index-C7GiBDAA.js`), https://skystop.vercel.app, 390 × 844,
real ViaVia: preflight from `https://skystop.vercel.app` 204. Connect → ViaVia consent page ("Signed in as @gleda") →
**Decline** → back on SkyStop, "You did not allow SkyStop…", nothing stored, no token request, URL `/`. Try again →
the owner pressed **Allow** → "Connected as @gleda", `POST /api/v1/oauth/token` 200 (489 ms), token valid 30 days,
verifier removed, URL `/`. Left connected. Revoke on production not repeated (tested on localhost: 204).

### Live ViaVia guides and wallet (17 Dec 2026)

ViaVia reported `/listings`, `/listings/{id}`, `/me`, `/me/wallet/top-ups`, `/purchases`, `/me/purchases` and the PDF
live (17 Dec). Its updated `viavia-v1.yaml` (PDF as `200 application/pdf`, new `502 internal_error`) was not received
as a file and `/openapi.json` returns 404, so the copy in `docs/integration/` is not updated yet.

New read-only live check `npm run test:contract:viavia` (`tests/contract/viavia-live.mjs`, GET only, Ajv against
`viavia-v1.yaml`): **all passed**. Health 200; layover guides SIN ≤500 (2), LIS ≤108 (2), DXB ≤170 (2), all layover
guides that fit; destination guides CDG→PAR (2), JFK→NYC (1), SIN (1), HND→TYO (1); unknown airport 200 with `city:
null`; no PDF URL in any listing; `/listings/163?airport=SIN` 200 `GuideDetail` without `purchased`; 400
`invalid_param` (lower-case airport, unknown kind); 404 `not_found`; 401 `unauthorized` for `/me` (no token, bad
token), `/me/purchases` and the PDF without a token; every response `API-Version: 1` and CORS for
`https://skystop.vercel.app`. ViaVia does not call SkyStop's city-access from Render yet, so `min_layover_minutes` is null.

Switched on: `LIVE_BY_DEFAULT` += `listListings, getListing, getMe`. Top-ups, purchases, owned guides and the PDF stay
sample until Milestone 4 builds and tests their screens. `npm run typecheck` exit 0; `npx vitest run` 351 passed, 1
skipped; `npm run build` OK. Browser, localhost:5173, 390 × 844: AXR7KD Journey shows ViaVia's real guides (2 Singapore
layover guides within 8h 20m, 2 Paris guides, real covers), no "Sample data" label; guide sheet loads
`/listings/163?airport=SIN` 200 with creator @Mr_Layover and price €4.50.

### Milestone 4: buying guides, wallet top-up, My guides and the PDF (17 Dec 2026)

Built against the contract (`docs/integration/viavia-v1.yaml`, now Bert's 17 Dec version: PDF is `200 application/pdf` with `Content-Disposition`, new `502`) and the labelled sample account.

- `src/api/viavia.ts`: `topUpWallet` (refuses amounts without two decimals), `createPurchase` (Idempotency-Key header, `replayed` from `Idempotent-Replayed`), `listMyPurchases`, `getPurchasePdf` (file, name from `Content-Disposition`), `usableWithAccount`.
- `src/api/viavia.mock.ts`: sample wallet, purchases with stored keys (replay 200, mismatch 422), 400/402/403/404/409/410, owned guides, a one-page sample PDF.
- `src/features/viavia/purchase.ts` (logic), `wallet.ts` (one balance for Profile and the guide sheet), `BuyGuide.tsx` (buy panel, top-up chooser, PDF opener), `ViaViaAccount.tsx` (Top up wallet, My ViaVia guides).

Commands and results:

| Command | Result |
|---|---|
| `npm run typecheck` | OK, no errors |
| `npm test` | 23 files passed, 1 skipped; 372 tests passed, 1 skipped |
| `npm run build` | OK (`index-BNEbpn6Y.js`) |
| `node tests/contract/viavia-live.mjs` | All passed (56 checks), including `/me/purchases` and the PDF: 401 `unauthorized` without a token |
| `curl` POST `/me/wallet/top-ups`, POST `/purchases` without a token / with a bad token | 401 `unauthorized` (deployed on Render) |
| CORS preflight POST `/purchases` from skystop.vercel.app | 204; allows `Authorization, Content-Type, Idempotency-Key`; exposes `Content-Disposition` |

Tests added: `src/features/viavia/purchase.test.ts` (15: lost answer retried with the same key and charged once, network/5xx keep the key, definite answers free it, 402 → chips → top-up → buy, 409/410/404/403/422/401/429, amount parsing, PDF file and name, 502), 5 contract tests (TopUpRequest, PurchaseRequest, PurchaseResult, PurchaseList, WalletBalance, Error bodies, PDF statuses), 1 test that a real account is never offered sample purchases.

Browser (localhost, `?viavia=mock`, sample account @sample_traveller): AXR7KD → "Gardens by the Bay" €15.00 with wallet €8.50 → "€6.50 short", chips +€7.00 / +€10.00 / +€25.00 → +€7.00 → "Pay €15.00 (balance €15.50 → €0.50)" → "Bought for €15.00, wallet balance now €0.50" → Open PDF downloaded the sample PDF (the pane blocks pop-ups from automated clicks, so the download fallback ran). Profile → My ViaVia guides lists it, "bought in SkyStop". No console errors other than the sample covers' placeholder host.

Not yet done: a purchase and top-up on the real ViaVia wallet. Those four operations stay on sample data by default until Gleda does that test; a real account sees "Buying and opening guides in SkyStop starts once ViaVia's purchases are live" instead.

### Live buying switched on by default (18 Dec 2026)

Why: Bert, connected with his real ViaVia account on https://skystop.vercel.app, saw "Buying and opening guides in SkyStop starts once ViaVia's purchases are live" on a €5.50 guide. ViaVia has those endpoints deployed; SkyStop still routed them to sample data by default.

Change: `LIVE_BY_DEFAULT` += `topUpWallet, createPurchase, listMyPurchases, getPurchasePdf` in `src/api/viavia.ts`, so every ViaVia operation now goes to real ViaVia by default. `VITE_VIAVIA_LIVE`, `?viavia_live=` and `?viavia=mock` still override it. Tests updated: the default list now has all ten operations, and a real account is still never offered sample purchases when a narrower list is set.

| Check | Result |
|---|---|
| `curl` without a token: POST `/purchases`, GET `/me/purchases`, POST `/me/wallet/top-ups`, GET `/purchases/1/pdf` | 401 `unauthorized` (all deployed on Render) |
| CORS preflight POST `/purchases` from skystop.vercel.app | 204; allows `Authorization, Content-Type, Idempotency-Key`; exposes `Content-Disposition` |
| `npm run typecheck` | OK |
| `npm test` | 23 files passed, 1 skipped; 372 tests passed, 1 skipped |
| `npm run build` | OK |
| `node tests/contract/viavia-live.mjs` | All passed |

Not yet done: a top-up, purchase and PDF on a real ViaVia wallet through SkyStop. Bert is doing the first one on production; the result goes here.

## 2026-12-20 — Save a bought ViaVia guide in SkyStop (owner decision)

Owner decision (20 Dec): once a traveller has bought a guide, they may keep the PDF in their own SkyStop storage, so it still opens when ViaVia is down, slow or disconnected. Schema change approved by the owner: a private Storage bucket only, no table change.

Change:
- `supabase/migrations/202612200001_viavia_saved_guides.sql`: private bucket `viavia-guides` (PDF only, 20 MB), four owner-only policies on `storage.objects` (folder = `auth.uid()`), same pattern as `avatars`. Guarded and re-runnable.
- `src/features/viavia/savedGuides.ts` (storage + hook) and `SavedGuidesUI.tsx`: "Save to SkyStop" next to every owned guide (My ViaVia guides and the Bought card), "Saved in SkyStop" + "Open saved copy" once saved, a "Saved in SkyStop" row in Profile (shown even when ViaVia is disconnected), and the saved list inside My ViaVia guides when ViaVia fails. Offered only for ViaVia's real PDF, never the built-in sample PDF, and hidden until the bucket exists.

| Check | Result |
|---|---|
| `npm run typecheck` | OK |
| `npm test` | 24 files passed, 1 skipped; 381 tests passed, 1 skipped (9 new in `savedGuides.test.ts`) |
| `npm run build` | OK |
| `npm test --prefix tests/database` (PGlite, includes the new migration; storage part skipped there by design) | 18 passed |
| Local app (localhost:5173, guest session), ViaVia and Supabase Storage both stood in by Playwright routes | Save → stored under `<uid>/7001.<title>.pdf`; Open saved copy opens; with ViaVia answering 503, My ViaVia guides shows the saved list and Open works; Remove deletes it and the Profile row disappears |

Update 21 Dec: the owner ran the migration in the Supabase SQL editor; `02b3729` pushed and live on skystop.vercel.app (bundle `index-3-e6GCgL.js`).

| Check (production app, real Supabase Storage, one new guest session, ViaVia stood in by Playwright routes) | Result |
|---|---|
| Save to SkyStop | Upload 200 |
| Open saved copy | 73,296 bytes, same size as the original PDF |
| Open with ViaVia answering 503 | Opens from the saved list |
| Remove from SkyStop | 200; the Profile row disappears |

Not yet done: a real ViaVia purchase saved this way, and a live check that a second user cannot read the first user's files (the policies are the same pattern as `avatars`).

## 2026-12-21 — One guides list (owner request)

The separate "Saved in SkyStop" row and the "Save to SkyStop" / "Open saved copy" / "Remove from SkyStop" buttons are gone. Profile → My ViaVia guides is the only list; each guide has **Open** and **Download** (same two buttons on the Bought card). The first time a real ViaVia PDF is opened or downloaded, SkyStop keeps a copy in the user's private `viavia-guides` folder automatically; after that it comes from SkyStop. The row stays when ViaVia is disconnected if copies exist. There is no in-app way to delete a copy now.

| Check | Result |
|---|---|
| `npx tsc --noEmit`, `npx vite build` | OK |
| `npx vitest run` | 24 files passed, 1 skipped; 384 tests passed, 1 skipped |
| Local app, ViaVia and Storage stood in by Playwright routes | First Open asks ViaVia once and keeps a copy; second Open, Download, Open with ViaVia on 503 and Open after disconnecting make no further ViaVia PDF call |

Not yet done: this version on production.

## 2026-12-22 — Guides open in SkyStop's own PDF reader (owner request)

Why: Open handed the PDF to the browser, which downloaded it on the owner's laptop. Now Open shows the pages inside SkyStop (`src/features/viavia/PdfReader.tsx`, PDF.js 6.5.438, Apache-2.0, loaded only when a guide is opened); only Download saves a file. Reader: page count, zoom, download, close; pages are drawn near the screen and cleared when they leave; web links in the PDF work; page text is available to screen readers. The one-list change above is live as `3c5b3f0` and passed the same click-through on production with real Storage.

| Check | Result |
|---|---|
| `npx tsc --noEmit`, `npx vite build` | OK |
| `npx vitest run` | 24 files passed, 1 skipped; 384 tests passed, 1 skipped (no unit test for the reader itself) |
| Local app in Chrome, phone size and laptop phone frame; ViaVia and Storage stood in by Playwright routes; real 6-hour Singapore PDF | Both pages drawn; no new tab, no download; zoom; Download gives 73,296 of 73,296 bytes; Escape closes only the reader; opens with ViaVia on 503 |
| 12-page test PDF with a link; broken PDF | Last page drawn on scroll, first cleared; link found; broken file shows a message |

Not yet done: Safari / a real iPhone, and this version on production.

Update 22 Dec: the reader is live on skystop.vercel.app (`70fe363`); checked there with real Supabase Storage and a stood-in ViaVia account: both pages drawn, no new tab, no download, opens with ViaVia on 503.

## 2026-12-22 — Full rerun for the report, and a layout fix

The layout audit found a regression from the integration: at 320 px a long guide title pushed the "Guides from ViaVia" cards off the screen. Fix: `grid-cols-[minmax(0,1fr)]` on the guide list in `JourneyGuides.tsx`.

| Check (after the fix) | Result |
|---|---|
| `npm test` | 24 files passed, 1 skipped; 384 tests passed, 1 skipped |
| `npm run build` | OK |
| `tests/e2e/journey.mjs` | 219 of 219 checks passed |
| `tests/e2e/layout-audit.mjs` | 104 of 104 screens OK (26 screens at 320, 375, 390 and 430 px) |
| `npm test --prefix tests/database` | 18 passed (before the fix; no database code changed) |
| `tests/contract/viavia-live.mjs` | All read-only checks passed (before the fix) |

The two browser suites ran in installed Chrome, because Playwright's own Chromium was not installed. Not run: `tests/contract/skystop-live.mjs` (needs the API key), Safari, a real iPhone, and reading a kept PDF as a second user. This fix is not on production yet.
