# Assignment 3: SkyStop × ViaVia integration

Path: **Integration** (two products, REST APIs both ways). Partner: Bert De Rijck, ViaVia (`https://viavia.onrender.com`).
Presentation 18 Dec 2026 · report 23 Dec 2026 23:59 (Moodle).
Contracts: `docs/integration/viavia-v1.yaml` (ViaVia's API, copy of Bert's file) and `docs/integration/skystop-v1.yaml` (SkyStop's API).
Status: draft, written 11 Dec 2026. Contracts are frozen after the meeting on 12 Dec; after that, additive changes only.

## The combined flow (what the demo shows)
1. Traveller enters booking `AXR7KD` (CGK → SIN → CDG) in SkyStop.
2. Journey screen shows the layover in Singapore. Next to "time to explore the airport", SkyStop now shows **time in the city** = usable layover − to-city − from-city − 2 × immigration, from SkyStop's own city-access data.
3. If time in the city ≥ 60 min: **"ViaVia guides for a few hours in Singapore"** (`GET /listings?airport=SIN&kind=layover&max_minutes=…`). Otherwise a short line saying why there are none (e.g. LHR in `CJ8NWT`).
4. **"Guides for Paris"** for the final destination (`GET /listings?airport=CDG&kind=destination`).
5. Tapping a guide opens a sheet (`GET /listings/{id}`). **Buy with ViaVia wallet** → if not connected, **Connect ViaVia** (OAuth + PKCE) → back in SkyStop, "Connected as @user".
6. Buy (`POST /purchases`, fresh `Idempotency-Key`). 402 → top-up chips using `shortfall_eur` (`POST /me/wallet/top-ups`) → retry.
7. "My guides" in Profile lists owned guides (`GET /me/purchases`) and opens the PDF.
8. On ViaVia, the seller sees the sale labelled "via SkyStop", and the layover-guide form shows the minimum layover per airport, which ViaVia got from **SkyStop's** `city-access` API.

## SkyStop work
| # | Piece | Notes |
|---|---|---|
| A | `src/data/cityAccess.ts` | One reviewed data module for SIN, LIS, LHR, DXB: city code/name, mode, to/from min–max, immigration allowance, `verification` per value, `sources`. Used by both the API function and the frontend, so the numbers live in one place. **Values must be sourced or labelled `planning_estimate` (AGENTS rule 8). The student approves them.** |
| B | `src/domain/cityTime.ts` + tests | `timeInCity(usableMin, access)` = usable − to.max − from.max − 2 × immigration, floored at 0; `LAYOVER_GUIDE_MIN = 60`. Pure, unit-tested (zero, negative, exact-threshold cases). |
| C | `api/v1/health.ts`, `api/v1/airports/[iata]/city-access.ts` | Vercel serverless functions (Web `Request`/`Response`). Check `X-Api-Key` against `process.env.CITY_ACCESS_API_KEY` with a constant-time compare; `API-Version: 1` header; error schema from `skystop-v1.yaml`. No Supabase access needed. |
| D | `vercel.json` | Rewrite everything except `/api/*` and static files to `/index.html`, so `/connect/viavia/callback` loads the SPA. |
| E | `src/api/viavia.ts` | Typed client for `viavia-v1.yaml`: base URL, timeouts (Render cold start ~50 s: call `/health` on app start, show "Waking up ViaVia…"), error parsing by `error.code`, `Idempotency-Key` per purchase attempt and reuse on retry. **Mock mode** (`?viavia=mock` or `VITE_VIAVIA_MOCK=1`) serving the contract's examples, so screens can be built before Bert's endpoints exist. |
| F | `src/features/viavia/connect.ts` | PKCE (S256, `crypto.subtle`), `state`, verifier in `sessionStorage`; callback handler at `/connect/viavia/callback` exchanges the code at `/oauth/token`; token + username in `localStorage` (guest device only, same limitation as the guest session; shown in Profile). Disconnect calls `/oauth/revoke`. Any 401 → clear token, show "Connect again". |
| G | Screens | Journey: time-in-city line + layover guides + destination guides, with loading / empty ("No ViaVia guides for {city} yet") / error / "ViaVia is waking up" states. Guide sheet with buy. Profile: ViaVia connection, wallet balance, top-up, My guides. Reuse existing components and design system; no second frontend. |
| H | Tests | See "Testing strategy". Record every run in `docs/VALIDATION.md`. |

Category mapping (applied by SkyStop; ViaVia returns its own names): Dining → Food · Shopping → City Trips, Luxury · Relaxation → Wellness & Relaxation · Attractions → Culture, City Trips. SkyStop's stored interests are `Food`, `Shopping`, `Rest`, `Sights` (Dining = Food, Relaxation = Rest, Attractions = Sights). Used only to order guides, never to hide them.

## Answers for ViaVia's open points (SPEC 6.8)
1. Airports in the sample bookings. Layover: **SIN, LIS, LHR, DXB**. Final destinations: **CDG (PAR), JFK (NYC), SIN (SIN), HND (TYO)**. Origins (not used by the flow): CGK, OPO, JFK, CDG.
2. Callback: `https://skystop.vercel.app/connect/viavia/callback` and `http://localhost:5173/connect/viavia/callback`.
3. Category mapping: agreed as proposed.
4. `max_minutes` computed by SkyStop: agreed.
5. API key: sent privately, not in git or chat.
6. Teacher question: yes, ask.

## Contract issues raised with ViaVia (before the freeze)
- **PDF download and the bearer token.** `GET /purchases/{id}/pdf` needs `Authorization: Bearer`, but the contract says to open it in the browser and not with JavaScript. A browser tab cannot send that header. Proposal: `POST /purchases/{id}/pdf-link` (bearer) → `{ "url": "...", "expires_at": "..." }` with a short-lived signed Supabase Storage URL that SkyStop opens. The gating rule still holds (no URL before purchase, only for the owner).
- **Minimum layover vs SkyStop's buffer.** ViaVia's `min_layover_minutes` leaves out SkyStop's connection buffer (90–120 min in the bookings), so it is lower than what SkyStop needs. Either label it on ViaVia "time on the ground, excluding connection buffer", or SkyStop adds an optional `connection_buffer_minutes` to `city-access` (additive).
- **Overnight layovers** (`DH5PRZ`, DXB 00:45–07:45): the time fits but the city is asleep. SkyStop will show the guides with a "night-time layover" note rather than filtering them; no contract change.

## Testing strategy (assignment section 3)
| Risk | Test | Where |
|---|---|---|
| Contract drift (both sides) | Validate SkyStop's real `city-access` responses against `skystop-v1.yaml`; validate the ViaVia mock fixtures and live responses against `viavia-v1.yaml` (JSON Schema, e.g. ajv). Every error code in the contract has a test. | vitest + a node script against live URLs |
| Time-in-city maths | Unit tests for `timeInCity` with all four sample bookings and boundary cases. | vitest |
| ViaVia slow / asleep / down | Client timeout + retry on `/health`; UI shows waking-up and error states; SkyStop's own planning keeps working with ViaVia off. | vitest with fake fetch + manual demo with network blocked |
| Auth between systems | `X-Api-Key` missing / wrong / right; PKCE: wrong `state` rejected, expired code, revoked token → 401 → reconnect. | vitest + live check |
| Double charge | Same `Idempotency-Key` twice → one transaction, second response 200 replay; new key after 409 not charged. | live check against ViaVia (test account) |
| Data on one side only | Unknown airport → empty list; guide hidden after purchase → still in My guides with `available: false`; airport without city-access → ViaVia shows "unknown". | vitest + live |
| Regressions | Existing suite (`npm test`, `npm run test:e2e`, `npm run test:layout`) still passes; Assignment 2 flow unchanged. | existing |
