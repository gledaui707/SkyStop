// Contract tests: the ViaVia sample data (viavia.mock.ts) against docs/integration/viavia-v1.yaml, with JSON Schema
// (Ajv, draft 2020-12, as OpenAPI 3.1 uses). If the contract or the fixtures change so that they no longer agree,
// these fail. The same validator is reused for live responses in the Milestone 5 script.
import { describe, it, expect, beforeAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import Ajv2020 from 'ajv/dist/2020'
import addFormats from 'ajv-formats'
import { MOCK_GUIDES, createMockTransport, memoryStore, mockAuthorize, mockListing } from './viavia.mock'

const contract = parse(readFileSync(new URL('../../docs/integration/viavia-v1.yaml', import.meta.url), 'utf8'))
const ajv = new Ajv2020({ strict: false, allErrors: true })
addFormats(ajv)
ajv.addSchema({ $id: 'viavia', components: contract.components }, 'viavia')
const check = (schema: string, data: unknown) => {
  const v = ajv.getSchema(`viavia#/components/schemas/${schema}`)!
  const ok = v(data)
  return ok ? '' : ajv.errorsText(v.errors)
}
const BASE = 'https://viavia.onrender.com/api/v1'
const call = createMockTransport('normal', { delayMs: 0 })
const get = async (path: string) => { const r = await call(BASE + path); return { status: r.status, headers: r.headers, body: await r.json() } }

/** The statuses the contract documents for a path. */
const documented = (path: string, method = 'get') => Object.keys(contract.paths[path][method].responses).map(Number)
/** The error codes the contract lists in the Error schema. */
const ERROR_CODES = String(contract.components.schemas.Error.properties.error.properties.code.description)
  .replace(/^[^:]*:/, '').split(',').map((s) => s.trim().replace(/\.$/, '')).filter(Boolean)

describe('contract file', () => {
  it('is OpenAPI 3.1, version 1.x', () => {
    expect(contract.openapi).toBe('3.1.0'); expect(contract.info.version).toMatch(/^1\./)
  })
  it('its own examples are valid against its schemas', () => {
    expect(check('Health', contract.paths['/health'].get.responses['200'].content['application/json'].example)).toBe('')
    for (const ex of Object.values(contract.paths['/listings'].get.responses['200'].content['application/json'].examples) as { value: unknown }[])
      expect(check('ListingList', ex.value)).toBe('')
    for (const r of Object.values(contract.components.responses) as { content: { 'application/json': { example: unknown } } }[])
      expect(check('Error', r.content['application/json'].example)).toBe('')
  })
})

describe('sample fixtures follow the schemas', () => {
  it.each(MOCK_GUIDES.map((g) => [g.id, g] as const))('guide %s is a valid GuideDetail', (id) => {
    // served with and without an airport (min_layover_minutes null or computed)
    for (const airport of [undefined, 'SIN', 'LIS', 'LHR', 'DXB']) {
      const d = mockListing(id, airport)
      if (typeof d === 'string') { expect(d).toBe('unavailable'); continue }
      expect(check('GuideDetail', d)).toBe('')
      expect(check('GuideSummary', d)).toBe('')
    }
  })
  it('listing 42 is exactly the contract example', () => {
    const ex = contract.paths['/listings'].get.responses['200'].content['application/json'].examples.destination.value.listings[0]
    const { description: _d, ...mine } = mockListing(42) as unknown as Record<string, unknown>
    expect(mine).toEqual(ex)
  })
  it('every guide is clearly labelled as sample data', () => {
    for (const g of MOCK_GUIDES) expect(g.description).toContain('Sample guide')
  })
  it('categories are 1 to 3 ViaVia category names', () => {
    const VIAVIA = ['Food', 'City Trips', 'Luxury', 'Wellness & Relaxation', 'Culture']
    for (const g of MOCK_GUIDES) { expect(g.categories.length).toBeGreaterThanOrEqual(1); expect(g.categories.length).toBeLessThanOrEqual(3); for (const c of g.categories) expect(VIAVIA).toContain(c) }
  })
})

describe('mock responses follow the contract', () => {
  it('GET /health → 200 Health, API-Version: 1', async () => {
    const r = await get('/health')
    expect(r.status).toBe(200); expect(r.headers.get('API-Version')).toBe('1'); expect(check('Health', r.body)).toBe('')
  })

  const combos: [string, string, number?][] = [
    ['SIN', 'layover', 500], ['LIS', 'layover', 108], ['DXB', 'layover', 170], ['LHR', 'layover', 150],
    ['CDG', 'destination'], ['JFK', 'destination'], ['SIN', 'destination'], ['HND', 'destination'],
  ]
  it.each(combos)('GET /listings?airport=%s&kind=%s (max %s) → valid ListingList obeying the rules', async (airport, kind, max) => {
    const r = await get(`/listings?airport=${airport}&kind=${kind}${max ? `&max_minutes=${max}` : ''}`)
    expect(r.status).toBe(200); expect(r.headers.get('API-Version')).toBe('1')
    expect(check('ListingList', r.body)).toBe('')
    const { city, listings } = r.body as { city: { code: string }; listings: { kind: string; city_code: string; duration_minutes: number; available: boolean; rating_avg: number | null; updated_at: string; min_layover_minutes: number | null }[] }
    for (const l of listings) {
      expect(l.kind).toBe(kind); expect(l.city_code).toBe(city.code); expect(l.available).toBe(true)
      if (kind === 'layover') { expect(l.duration_minutes).toBeLessThanOrEqual(max!); expect(l.min_layover_minutes).toBeGreaterThan(l.duration_minutes) }
      else expect(l.min_layover_minutes).toBeNull()
    }
    for (let i = 1; i < listings.length; i++) {
      const a = listings[i - 1], b = listings[i]
      expect((a.rating_avg ?? 0) > (b.rating_avg ?? 0) || ((a.rating_avg ?? 0) === (b.rating_avg ?? 0) && a.updated_at >= b.updated_at)).toBe(true)
    }
  })
  it('layover guides longer than max_minutes and hidden guides are not listed', async () => {
    const ids = (await get('/listings?airport=SIN&kind=layover&max_minutes=500')).body.listings.map((l: { id: number }) => l.id)
    expect(ids).not.toContain(9106) // 600 min
    expect(ids).not.toContain(9199) // hidden
    expect(ids).toContain(9105) // 360 min fits
  })
  it('Tokyo has no guides: empty list with the city', async () => {
    expect((await get('/listings?airport=HND&kind=destination')).body).toEqual({ city: { code: 'TYO', name: 'Tokyo' }, listings: [] })
  })
  it('unknown airport → 200, exactly the contract example', async () => {
    const ex = contract.paths['/listings'].get.responses['200'].content['application/json'].examples.unknown_airport.value
    const r = await get('/listings?airport=ZZZ&kind=destination')
    expect(r.status).toBe(200); expect(r.body).toEqual(ex)
  })

  const errors: [string, number, string][] = [
    ['/listings?airport=SIN&kind=layover', 400, 'invalid_param'], // max_minutes missing
    ['/listings?airport=SIN&kind=layover&max_minutes=0', 400, 'invalid_param'],
    ['/listings?airport=SIN&kind=layover&max_minutes=1441', 400, 'invalid_param'],
    ['/listings?airport=CDG&kind=destination&max_minutes=60', 400, 'invalid_param'], // not allowed for destination
    ['/listings?airport=sin&kind=destination', 400, 'invalid_param'],
    ['/listings?airport=SIN&kind=city', 400, 'invalid_param'],
    ['/listings/999999', 404, 'not_found'],
    ['/listings/9199', 410, 'listing_unavailable'],
  ]
  it.each(errors)('GET %s → %s %s (Error schema, documented status)', async (path, status, code) => {
    const r = await get(path)
    expect(r.status).toBe(status); expect(r.body.error.code).toBe(code); expect(check('Error', r.body)).toBe('')
    expect(r.headers.get('API-Version')).toBe('1')
    expect(documented(path.startsWith('/listings/') ? '/listings/{listing_id}' : '/listings')).toContain(status)
    expect(ERROR_CODES).toContain(code)
  })
  it('GET /listings/{id}?airport=SIN computes min_layover_minutes from SkyStop city access', async () => {
    const r = await get('/listings/9102?airport=SIN')
    expect(check('GuideDetail', r.body)).toBe('')
    expect(r.body.min_layover_minutes).toBe(120 + 30 + 30 + 2 * 30)
  })
  it('500 internal_error (error scenario) is an Error body with a contract code', async () => {
    const r = await createMockTransport('error', { delayMs: 0 })(`${BASE}/listings?airport=CDG&kind=destination`)
    const body = await r.json()
    expect(r.status).toBe(500); expect(check('Error', body)).toBe(''); expect(ERROR_CODES).toContain(body.error.code)
  })
})

describe('error codes', () => {
  beforeAll(() => expect(ERROR_CODES.length).toBeGreaterThan(10))
  it('the contract list includes the codes SkyStop handles', () => {
    for (const c of ['invalid_param', 'unauthorized', 'not_found', 'listing_unavailable', 'rate_limited', 'internal_error', 'insufficient_funds', 'already_purchased'])
      expect(ERROR_CODES).toContain(c)
  })
})

describe('account linking follows the contract (Milestone 3)', () => {
  const db = memoryStore()
  const t = createMockTransport('normal', { delayMs: 0, store: db })
  const post = (path: string, init: RequestInit) => t(BASE + path, { method: 'POST', ...init })
  const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk' // RFC 7636 Appendix B
  const challenge = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'
  const redirect = 'https://skystop.vercel.app/connect/viavia/callback'
  const codeFor = () => new URL(mockAuthorize(`https://viavia.onrender.com/connect?client_id=skystop&redirect_uri=${encodeURIComponent(redirect)}&response_type=code&code_challenge=${challenge}&code_challenge_method=S256&state=s`, { store: db })).searchParams.get('code')!
  const form = (o: Record<string, string>) => ({ body: new URLSearchParams(o).toString(), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } })
  const tokenReq = (code: string) => ({ grant_type: 'authorization_code', code, redirect_uri: redirect, client_id: 'skystop', code_verifier: verifier })

  it('the token request SkyStop sends is a valid TokenRequest', () => {
    expect(check('TokenRequest', tokenReq('abc'))).toBe('')
  })
  it('POST /oauth/token → 200 TokenResponse; documented statuses only', async () => {
    const r = await post('/oauth/token', form(tokenReq(codeFor())))
    expect(r.status).toBe(200); expect(r.headers.get('API-Version')).toBe('1')
    const body = await r.json()
    expect(check('TokenResponse', body)).toBe('')
    expect(body.expires_in).toBe(30 * 24 * 3600)
    expect(documented('/oauth/token', 'post')).toEqual(expect.arrayContaining([200, 400]))
  })
  it('POST /oauth/token errors: invalid_grant (reused) and invalid_request (missing field)', async () => {
    const code = codeFor()
    await post('/oauth/token', form(tokenReq(code)))
    const again = await post('/oauth/token', form(tokenReq(code)))
    expect(again.status).toBe(400)
    const b1 = await again.json(); expect(check('Error', b1)).toBe(''); expect(b1.error.code).toBe('invalid_grant')
    const { code_verifier: _v, ...missing } = tokenReq(codeFor())
    const r = await post('/oauth/token', form(missing))
    const b2 = await r.json(); expect(r.status).toBe(400); expect(b2.error.code).toBe('invalid_request'); expect(check('Error', b2)).toBe('')
    expect(ERROR_CODES).toEqual(expect.arrayContaining(['invalid_grant', 'invalid_request', 'unauthorized']))
  })
  it('GET /me → 200 Me with the token; 401 Unauthorized without, exactly the contract example', async () => {
    const tok = (await (await post('/oauth/token', form(tokenReq(codeFor())))).json()).access_token
    const ok = await t(BASE + '/me', { headers: { Authorization: `Bearer ${tok}` } })
    expect(ok.status).toBe(200); expect(check('Me', await ok.json())).toBe('')
    for (const headers of [{}, { Authorization: 'Bearer nope' }] as Record<string, string>[]) {
      const r = await t(BASE + '/me', { headers })
      expect(r.status).toBe(401)
      expect(await r.json()).toEqual(contract.components.responses.Unauthorized.content['application/json'].example)
    }
    expect(documented('/me')).toEqual(expect.arrayContaining([200, 401]))
  })
  it('POST /oauth/revoke → 204 with no body; the token then gets 401', async () => {
    const tok = (await (await post('/oauth/token', form(tokenReq(codeFor())))).json()).access_token
    const r = await post('/oauth/revoke', { headers: { Authorization: `Bearer ${tok}` } })
    expect(r.status).toBe(204); expect(await r.text()).toBe('')
    expect(documented('/oauth/revoke', 'post')).toContain(204)
    expect((await t(BASE + '/me', { headers: { Authorization: `Bearer ${tok}` } })).status).toBe(401)
  })
})
