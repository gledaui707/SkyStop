// SAMPLE DATA, NOT REAL VIAVIA LISTINGS. Mock of ViaVia's API (docs/integration/viavia-v1.yaml) so SkyStop's screens
// can be built and tested before each ViaVia endpoint is live. The screens label everything served from here as
// sample data. Every fixture follows the contract's schemas exactly (checked in viavia.contract.test.ts), and the
// handler follows the contract's rules: filtering by city, layover guides with duration ≤ max_minutes, sorting by
// rating then newest, hidden guides never listed, unknown airport → city null and an empty list, and the documented
// error codes. Titles, creators, prices and ratings are invented test values. Descriptions avoid opening hours,
// prices or other facts about real places.
import { CITY_ACCESS, isCityAccessAirport } from '../data/cityAccess'
import type { City, GuideDetail, GuideSummary, ListingList, Purchase } from './viavia'

export type MockScenario = 'normal' | 'cold' | 'down' | 'empty' | 'error' | 'slow' | 'declined'

/** Airport → IATA city, as ViaVia resolves it (sample: only the airports in SkyStop's sample bookings). */
export const MOCK_AIRPORT_CITY: Record<string, City> = {
  SIN: { code: 'SIN', name: 'Singapore' }, LIS: { code: 'LIS', name: 'Lisbon' }, LHR: { code: 'LON', name: 'London' },
  DXB: { code: 'DXB', name: 'Dubai' }, CDG: { code: 'PAR', name: 'Paris' }, JFK: { code: 'NYC', name: 'New York' },
  HND: { code: 'TYO', name: 'Tokyo' },
}

const SAMPLE_NOTE = 'Sample guide: SkyStop test data, not a real ViaVia listing.'
const cover = (id: number) => `https://example.supabase.co/storage/v1/object/public/ViaVia/Listing_Picture/${id}.jpg`
type Fixture = Omit<GuideDetail, 'min_layover_minutes' | 'purchased'>
const g = (id: number, city_code: string, place: string, kind: 'layover' | 'destination', duration_minutes: number, title: string,
  categories: string[], price_eur: string, rating_avg: number | null, review_count: number, username: string, updated_at: string, about: string,
  available = true): Fixture => ({
  id, title, place, city_code, kind, duration_minutes, categories, price_eur, rating_avg, review_count, cover_url: cover(id),
  creator: { username }, available, updated_at, description: `${about} ${SAMPLE_NOTE}`,
})

/** The sample guides. Listing 42 is the contract's own example; the others use ids from 9100 up. */
export const MOCK_GUIDES: Fixture[] = [
  // Singapore: layover guides (time in the city for AXR7KD is 500 min, so 9106 is filtered out) and destination guides
  g(9101, 'SIN', 'Marina Bay, Singapore', 'layover', 180, 'Gardens by the Bay and Marina Bay', ['Culture', 'City Trips'], '15.00', 4.7, 23, 'lina', '2026-12-08T10:00:00Z', 'A walking route through the gardens and along the bay, timed for a long layover.'),
  g(9102, 'SIN', 'Chinatown, Singapore', 'layover', 120, 'Hawker lunch in Chinatown', ['Food'], '8.00', 4.5, 41, 'weikang', '2026-12-09T08:30:00Z', 'Where to queue, what to order and how to get back to the MRT in time.'),
  g(9103, 'SIN', 'Singapore Botanic Gardens', 'layover', 150, 'A slow morning in the Botanic Gardens', ['Wellness & Relaxation'], '6.00', 4.8, 12, 'lina', '2026-12-01T12:00:00Z', 'A quiet loop through the gardens for travellers who want to rest between flights.'),
  g(9104, 'SIN', 'Orchard Road, Singapore', 'layover', 210, 'Orchard Road shopping loop', ['Luxury', 'City Trips'], '9.00', null, 0, 'amir', '2026-12-10T16:00:00Z', 'A shopping route along Orchard Road, with the way back to the airport.'),
  g(9105, 'SIN', 'Sentosa, Singapore', 'layover', 360, 'Sentosa beach afternoon', ['Wellness & Relaxation'], '10.00', 4.2, 7, 'weikang', '2026-11-28T09:00:00Z', 'A beach afternoon for a very long layover.'),
  g(9106, 'SIN', 'Singapore', 'layover', 600, 'A full day across Singapore', ['Culture', 'Food'], '12.00', 4.9, 5, 'lina', '2026-11-20T09:00:00Z', 'A full-day route for overnight connections.'),
  g(9107, 'SIN', 'Kampong Glam, Singapore', 'layover', 120, 'Kampong Glam in two hours', ['Culture'], '5.00', 4.5, 9, 'amir', '2026-12-05T09:00:00Z', 'Streets, murals and coffee, in a compact loop.'),
  g(9111, 'SIN', 'Singapore', 'destination', 4320, 'Three days in Singapore', ['Culture', 'Food'], '14.00', 4.6, 30, 'lina', '2026-12-02T09:00:00Z', 'A three-day plan for a first visit.'),
  g(9112, 'SIN', 'Singapore', 'destination', 1440, 'One day of Singapore food', ['Food'], '7.00', 4.4, 16, 'weikang', '2026-11-30T09:00:00Z', 'A day of hawker centres and markets, grouped by area.'),
  g(9199, 'SIN', 'Singapore', 'layover', 90, 'Clarke Quay at night', ['City Trips'], '4.00', 3.9, 3, 'amir', '2026-10-01T09:00:00Z', 'Hidden by a moderator: never listed, returns 410.', false),
  // Paris (CDG): destination guides; 42 is the example from viavia-v1.yaml
  { id: 42, title: '48 hours in Paris', place: 'Paris, France', city_code: 'PAR', kind: 'destination', duration_minutes: 2880,
    categories: ['Culture', 'Food'], price_eur: '12.00', rating_avg: 4.6, review_count: 18,
    cover_url: 'https://example.supabase.co/storage/v1/object/public/ViaVia/Listing_Picture/42.jpg', creator: { username: 'marie' },
    available: true, updated_at: '2026-12-10T09:00:00Z', description: `Two days of museums, markets and walks, grouped by area. ${SAMPLE_NOTE}` },
  g(9121, 'PAR', 'Le Marais, Paris', 'destination', 480, 'Le Marais and the islands on foot', ['Culture', 'City Trips'], '7.50', 4.4, 9, 'marie', '2026-12-04T09:00:00Z', 'A one-day walk from the Marais across the two islands.'),
  g(9122, 'PAR', 'Paris', 'destination', 720, 'Paris cafés and markets', ['Food'], '6.00', null, 0, 'julien', '2026-12-09T09:00:00Z', 'Markets and cafés, by arrondissement.'),
  // Lisbon: time in the city for BQ3LMV is 108 min, so 9132 is filtered out
  g(9131, 'LIS', 'Baixa, Lisbon', 'layover', 90, 'Baixa and the river in 90 minutes', ['City Trips'], '5.00', 4.3, 15, 'ines', '2026-12-06T09:00:00Z', 'A short loop from the metro to the river and back.'),
  g(9132, 'LIS', 'Belém, Lisbon', 'layover', 180, 'Belém and pastries', ['Food', 'Culture'], '6.00', 4.6, 22, 'ines', '2026-12-03T09:00:00Z', 'Monuments and a pastry stop in Belém.'),
  // Dubai: night-time layover (DH5PRZ, 170 min in the city)
  g(9141, 'DXB', 'Deira, Dubai', 'layover', 150, 'Dubai Creek and the old souks', ['Culture', 'City Trips'], '6.50', 4.1, 6, 'omar', '2026-12-07T09:00:00Z', 'The creek, the abra crossing and the old souks.'),
  g(9142, 'DXB', 'Downtown Dubai', 'layover', 120, 'Downtown Dubai at sunrise', ['City Trips'], '5.00', null, 0, 'omar', '2026-12-10T09:00:00Z', 'An early-morning walk around Downtown.'),
  // London: layover guide exists, but CJ8NWT has too little time to ask for it
  g(9151, 'LON', 'Westminster, London', 'layover', 150, 'Westminster highlights', ['Culture'], '6.00', 4.5, 11, 'sophie', '2026-12-02T09:00:00Z', 'The river, the abbey and the parks, in one loop.'),
  // New York (JFK): destination guide. Tokyo (HND): none, so the "no guides yet" state is reachable.
  g(9161, 'NYC', 'New York, USA', 'destination', 2880, 'A weekend in New York', ['City Trips', 'Food'], '13.00', 4.7, 27, 'dana', '2026-12-08T09:00:00Z', 'Two days across Manhattan and Brooklyn.'),
]

/** min_layover_minutes as ViaVia computes it from SkyStop's city-access data (only when the airport is known). */
export function minLayoverFor(guide: Pick<GuideSummary, 'kind' | 'duration_minutes'>, airport?: string): number | null {
  if (guide.kind !== 'layover' || guide.duration_minutes == null || !airport || !isCityAccessAirport(airport)) return null
  const a = CITY_ACCESS[airport].access
  return guide.duration_minutes + a.to_city_minutes.max + a.from_city_minutes.max + 2 * a.immigration_allowance_minutes
}

const summary = (f: Fixture, airport?: string): GuideSummary => {
  const { description: _d, ...s } = f
  return { ...s, min_layover_minutes: minLayoverFor(f, airport) }
}

/** Rating first (no rating last), then newest. */
const byRating = (a: GuideSummary, b: GuideSummary) => ((b.rating_avg ?? 0) - (a.rating_avg ?? 0)) || b.updated_at.localeCompare(a.updated_at)

export function mockListings(airport: string, kind: 'layover' | 'destination', maxMinutes?: number): ListingList {
  const city = MOCK_AIRPORT_CITY[airport] ?? null
  if (!city) return { city: null, listings: [] }
  const listings = MOCK_GUIDES
    .filter((f) => f.available && f.city_code === city.code && f.kind === kind && (kind !== 'layover' || (f.duration_minutes ?? Infinity) <= maxMinutes!))
    .map((f) => summary(f, kind === 'layover' ? airport : undefined))
    .sort(byRating)
  return { city, listings }
}

export function mockListing(id: number, airport?: string): GuideDetail | 'not_found' | 'unavailable' {
  const f = MOCK_GUIDES.find((x) => x.id === id)
  if (!f) return 'not_found'
  if (!f.available) return 'unavailable'
  return { ...summary(f, airport), description: f.description }
}

// ---- Sample ViaVia account (OAuth, /me, revoke) ----------------------------------------------------------------------
// SAMPLE DATA. Stands in for ViaVia's consent page, AuthCode and ApiToken tables (SPEC 3.9, 3.10) until the real
// endpoints are live. Kept in localStorage so it survives the redirect back to /connect/viavia/callback; the
// SkyStop side (PKCE, state check, token storage, 401 handling) runs exactly as it will against ViaVia.
export const MOCK_USERNAME = 'sample_traveller'
export const MOCK_CODE_TTL_MS = 5 * 60_000 // ViaVia: code valid 5 minutes, single use
export const MOCK_TOKEN_TTL_S = 30 * 24 * 3600 // ViaVia: token valid 30 days
/** The redirect URIs SkyStop asked ViaVia to register (INTEGRATION_VIAVIA.md); anything else is refused, as on ViaVia. */
export const MOCK_REGISTERED_REDIRECTS = ['https://skystop.vercel.app/connect/viavia/callback', 'http://localhost:5173/connect/viavia/callback']

export interface MockAccountDb {
  codes: Record<string, { challenge: string; redirectUri: string; expiresAt: number; used: boolean }>
  tokens: Record<string, { username: string; expiresAt: number; revoked: boolean }>
  wallet: string
  /** Owned guides, newest first (Milestone 4). */
  purchases: Omit<Purchase, 'guide'>[]
  /** Idempotency-Key → the request it was used for and its stored answer (ViaVia keeps processed keys). */
  keys: Record<string, { listing_id: number; status: number; body: unknown }>
}
export interface MockStore { load(): MockAccountDb; save(db: MockAccountDb): void }
const emptyDb = (): MockAccountDb => ({ codes: {}, tokens: {}, wallet: '8.50', purchases: [], keys: {} })
export const memoryStore = (db = emptyDb()): MockStore => ({ load: () => db, save: (d) => { db = d } })
const DB_KEY = 'skystop.viavia.sample-account.v1'
export const browserStore: MockStore = {
  load() { try { return { ...emptyDb(), ...JSON.parse(localStorage.getItem(DB_KEY) || '{}') } } catch { return emptyDb() } },
  save(db) { try { localStorage.setItem(DB_KEY, JSON.stringify(db)) } catch { /* storage blocked */ } },
}
const defaultStore = (): MockStore => (typeof localStorage === 'undefined' ? memoryStore() : browserStore)

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const randomToken = (prefix: string) => prefix + b64url(crypto.getRandomValues(new Uint8Array(24)))
const s256 = async (verifier: string) => b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))

/** ViaVia's consent page, as the sample account answers it: approves (or declines in the "declined" scenario) and
 *  returns the URL ViaVia would redirect to. An unknown client or redirect URI throws (ViaVia shows an error page). */
export function mockAuthorize(authorizeUrl: string, { scenario = 'normal' as MockScenario, store = defaultStore(), now = Date.now() } = {}): string {
  const q = new URL(authorizeUrl).searchParams
  const redirectUri = q.get('redirect_uri') ?? ''
  if (q.get('client_id') !== 'skystop' || !MOCK_REGISTERED_REDIRECTS.includes(redirectUri)) throw new Error('ViaVia does not know this client or redirect address.')
  if (q.get('response_type') !== 'code' || q.get('code_challenge_method') !== 'S256' || !q.get('code_challenge')) throw new Error('ViaVia refused the request: PKCE (S256) is required.')
  const back = new URL(redirectUri)
  back.searchParams.set('state', q.get('state') ?? '')
  if (scenario === 'declined') { back.searchParams.set('error', 'access_denied'); return back.toString() }
  const code = randomToken('mock_code_')
  const db = store.load()
  db.codes[code] = { challenge: q.get('code_challenge')!, redirectUri, expiresAt: now + MOCK_CODE_TTL_MS, used: false }
  store.save(db)
  back.searchParams.set('code', code)
  return back.toString()
}

// ---- Transport: answers like the HTTP API, with the same status codes, headers and error bodies -------------------------
const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'API-Version': '1', ...headers } })
const err = (status: number, code: string, message: string, details: Record<string, unknown> = {}, headers?: Record<string, string>) =>
  json(status, { error: { code, message, details } }, headers)

const wait = (ms: number, signal?: AbortSignal | null) => new Promise<void>((resolve, reject) => {
  if (signal?.aborted) { reject(new DOMException('Aborted', 'AbortError')); return }
  const t = setTimeout(resolve, ms)
  signal?.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('Aborted', 'AbortError')) }, { once: true })
})

const AIRPORT = /^[A-Z]{3}$/

/** A fetch-compatible function serving the sample data. `delayMs` simulates network time (0 in tests). */
export function createMockTransport(scenario: MockScenario = 'normal', { delayMs = 350, store = defaultStore(), now = () => Date.now() }: { delayMs?: number; store?: MockStore; now?: () => number } = {}) {
  const unauthorized = () => err(401, 'unauthorized', 'Connect your ViaVia account again.', {}, { 'WWW-Authenticate': 'Bearer' })
  /** The sample account's user for a bearer token, or null (missing, unknown, expired or revoked). */
  const userFor = (init: RequestInit) => {
    const m = new Headers(init.headers).get('Authorization')?.match(/^Bearer (.+)$/)
    const t = m ? store.load().tokens[m[1]] : undefined
    return t && !t.revoked && t.expiresAt > now() ? t : null
  }
  const hasAuth = (init: RequestInit) => new Headers(init.headers).has('Authorization')
  let wakeAt = 0 // cold scenario: ViaVia "wakes up" 9 s after the first health check
  return async (url: string, init: RequestInit = {}): Promise<Response> => {
    const signal = init.signal
    const u = new URL(url)
    const path = u.pathname.replace(/^.*\/api\/v1/, '')
    if (scenario === 'down') { await wait(delayMs, signal); throw new TypeError('Failed to fetch') }

    if (path === '/health') {
      if (scenario === 'cold') { if (!wakeAt) wakeAt = Date.now() + 9_000; await wait(Math.max(0, wakeAt - Date.now()), signal) }
      else await wait(delayMs / 2, signal)
      return json(200, { status: 'ok', version: '1.0.0' })
    }

    await wait(scenario === 'slow' ? 4_000 : delayMs, signal)

    // OAuth and account (SPEC I-07 – I-09); not affected by the listing error scenario
    if (path === '/oauth/token' && init.method === 'POST') {
      const f = new URLSearchParams(typeof init.body === 'string' ? init.body : '')
      const [grant, code, redirectUri, clientId, verifier] = ['grant_type', 'code', 'redirect_uri', 'client_id', 'code_verifier'].map((k) => f.get(k) ?? '')
      if (grant !== 'authorization_code' || !code || !redirectUri || !clientId || !verifier) return err(400, 'invalid_request', 'A field is missing, or grant_type is not authorization_code.')
      const db = store.load()
      const c = db.codes[code]
      const ok = c && !c.used && c.expiresAt > now() && clientId === 'skystop' && c.redirectUri === redirectUri && verifier.length >= 43 && verifier.length <= 128 && (await s256(verifier)) === c.challenge
      if (c) c.used = true // single use, also when the exchange fails
      if (!ok) { store.save(db); return err(400, 'invalid_grant', 'The authorization code is invalid or expired.') }
      const token = randomToken('vv_at_mock_')
      db.tokens[token] = { username: MOCK_USERNAME, expiresAt: now() + MOCK_TOKEN_TTL_S * 1000, revoked: false }
      store.save(db)
      return json(200, { access_token: token, token_type: 'Bearer', expires_in: MOCK_TOKEN_TTL_S, scope: 'guides purchases wallet', username: MOCK_USERNAME })
    }
    if (path === '/oauth/revoke' && init.method === 'POST') {
      const m = new Headers(init.headers).get('Authorization')?.match(/^Bearer (.+)$/)
      const db = store.load()
      if (m && db.tokens[m[1]]) { db.tokens[m[1]].revoked = true; store.save(db) }
      return new Response(null, { status: 204, headers: { 'API-Version': '1' } })
    }
    if (path === '/me') {
      const u = userFor(init)
      if (!u) return unauthorized()
      return json(200, { username: u.username, wallet_balance_eur: store.load().wallet })
    }

    if (scenario === 'error') return err(500, 'internal_error', 'Something went wrong on ViaVia.')

    if (path === '/listings') {
      const airport = u.searchParams.get('airport') ?? ''
      const kind = u.searchParams.get('kind') ?? ''
      const max = u.searchParams.get('max_minutes')
      if (!AIRPORT.test(airport)) return err(400, 'invalid_param', 'airport must be three upper-case letters.', { param: 'airport' })
      if (kind !== 'layover' && kind !== 'destination') return err(400, 'invalid_param', 'kind must be destination or layover.', { param: 'kind' })
      if (kind === 'layover') {
        const n = Number(max)
        if (max === null || !/^\d+$/.test(max) || n < 1 || n > 1440) return err(400, 'invalid_param', 'max_minutes is required when kind is layover.', { param: 'max_minutes' })
        if (scenario === 'empty') return json(200, { city: MOCK_AIRPORT_CITY[airport] ?? null, listings: [] })
        return json(200, mockListings(airport, kind, n))
      }
      if (max !== null) return err(400, 'invalid_param', 'max_minutes is only allowed when kind is layover.', { param: 'max_minutes' })
      if (scenario === 'empty') return json(200, { city: MOCK_AIRPORT_CITY[airport] ?? null, listings: [] })
      return json(200, mockListings(airport, kind))
    }

    const m = path.match(/^\/listings\/([^/]+)$/)
    if (m) {
      const id = Number(m[1])
      const airport = u.searchParams.get('airport') ?? undefined
      if (!/^\d+$/.test(m[1]) || id < 1) return err(400, 'invalid_param', 'listing_id must be a positive integer.', { param: 'listing_id' })
      if (airport !== undefined && !AIRPORT.test(airport)) return err(400, 'invalid_param', 'airport must be three upper-case letters.', { param: 'airport' })
      const r = mockListing(id, airport)
      if (r === 'not_found') return err(404, 'not_found', 'Guide not found.')
      if (r === 'unavailable') return err(410, 'listing_unavailable', 'This guide is no longer sold on ViaVia.', { listing_id: id })
      // Optional token: a bad one is a 401 (SkyStop learns the link is broken); a good one adds `purchased`.
      if (hasAuth(init)) { if (!userFor(init)) return unauthorized(); return json(200, { ...r, purchased: store.load().purchases.some((p) => p.listing_id === id) }) }
      return json(200, r)
    }

    // Wallet, purchases, owned guides and the PDF (SPEC I-09 – I-11). Sample wallet only: no real money anywhere.
    if (path === '/me/wallet/top-ups' && init.method === 'POST') {
      if (!userFor(init)) return unauthorized()
      const amount = (JSON.parse(String(init.body ?? '{}')) as { amount_eur?: unknown }).amount_eur
      const cents = typeof amount === 'string' && MONEY.test(amount) ? toCents(amount) : NaN
      if (!(cents >= 1 && cents <= 50_000)) return err(422, 'invalid_amount', 'Amount must be between 0.01 and 500.00 EUR.', { min_eur: '0.01', max_eur: '500.00' })
      const db = store.load()
      db.wallet = fromCents(toCents(db.wallet) + cents)
      store.save(db)
      return json(201, { wallet_balance_eur: db.wallet })
    }
    if (path === '/purchases' && init.method === 'POST') {
      const user = userFor(init)
      if (!user) return unauthorized()
      const key = new Headers(init.headers).get('Idempotency-Key') ?? ''
      if (!/^[A-Za-z0-9_-]{8,64}$/.test(key)) return err(400, 'missing_idempotency_key', 'Send an Idempotency-Key header of 8 to 64 characters.')
      const listingId = (JSON.parse(String(init.body ?? '{}')) as { listing_id?: unknown }).listing_id
      if (!Number.isInteger(listingId) || (listingId as number) < 1) return err(400, 'invalid_param', 'listing_id must be a positive integer.', { param: 'listing_id' })
      const db = store.load()
      const seen = db.keys[key]
      if (seen) {
        if (seen.listing_id !== listingId) return err(422, 'idempotency_key_mismatch', 'This Idempotency-Key was already used for a different purchase.')
        return json(seen.status === 201 ? 200 : seen.status, seen.body, { 'Idempotent-Replayed': 'true' })
      }
      const answer = (status: number, body: unknown) => { db.keys[key] = { listing_id: listingId as number, status, body }; store.save(db); return json(status, body, { 'Idempotent-Replayed': 'false' }) }
      const f = MOCK_GUIDES.find((x) => x.id === listingId)
      if (!f) return answer(404, { error: { code: 'not_found', message: 'Guide not found.', details: {} } })
      if (!f.available) return answer(410, { error: { code: 'listing_unavailable', message: 'This guide is no longer sold on ViaVia.', details: { listing_id: f.id } } })
      if (f.creator.username === user.username) return answer(403, { error: { code: 'own_listing', message: 'You cannot buy your own guide.', details: {} } })
      const owned = db.purchases.find((x) => x.listing_id === f.id)
      if (owned) return answer(409, { error: { code: 'already_purchased', message: 'You already own this guide.', details: { purchase_id: owned.id } } })
      const balance = toCents(db.wallet), price = toCents(f.price_eur)
      if (balance < price) return answer(402, { error: { code: 'insufficient_funds', message: 'Your wallet balance is too low for this guide.', details: { price_eur: f.price_eur, wallet_balance_eur: db.wallet, shortfall_eur: fromCents(price - balance) } } })
      db.wallet = fromCents(balance - price)
      const p = { id: 5000 + db.purchases.length + 1, listing_id: f.id, price_eur: f.price_eur, channel: 'skystop' as const, purchased_at: new Date(now()).toISOString().replace(/\.\d{3}Z$/, 'Z') }
      db.purchases.unshift(p)
      return answer(201, { purchase: { ...p, guide: summary(f) }, wallet_balance_eur: db.wallet })
    }
    if (path === '/me/purchases') {
      if (!userFor(init)) return unauthorized()
      const purchases = store.load().purchases.map((p) => ({ ...p, guide: summary(MOCK_GUIDES.find((x) => x.id === p.listing_id)!) }))
      return json(200, { purchases })
    }
    const pdf = path.match(/^\/purchases\/([^/]+)\/pdf$/)
    if (pdf) {
      if (!userFor(init)) return unauthorized()
      const p = store.load().purchases.find((x) => String(x.id) === pdf[1])
      if (!p) return err(/^\d+$/.test(pdf[1]) ? 403 : 404, /^\d+$/.test(pdf[1]) ? 'not_owner' : 'not_found', 'This guide is not yours.')
      const f = MOCK_GUIDES.find((x) => x.id === p.listing_id)!
      return new Response(samplePdf(f.title), { status: 200, headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="viavia-${f.id}.pdf"`, 'API-Version': '1' } })
    }

    return err(404, 'not_found', `The sample data does not serve ${path}.`)
  }
}

// ---- Money and the sample PDF -------------------------------------------------------------------------------------
const MONEY = /^\d{1,6}\.\d{2}$/
const toCents = (m: string) => Math.round(Number(m) * 100)
const fromCents = (c: number) => (c / 100).toFixed(2)

/** A one-page PDF that says it is sample data (never a real ViaVia guide). */
export function samplePdf(title: string): string {
  const esc = (t: string) => t.replace(/[\\()]/g, (c) => `\\${c}`).replace(/[^\x20-\x7e]/g, '?')
  const text = `BT /F1 20 Tf 72 760 Td (${esc(title)}) Tj 0 -32 Td /F1 12 Tf (Sample guide: SkyStop test data, not a real ViaVia PDF.) Tj ET`
  return `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj
4 0 obj<</Length ${text.length}>>stream
${text}
endstream endobj
5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
trailer<</Root 1 0 R>>
%%EOF
`
}
