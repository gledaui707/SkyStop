// Contract tests for SkyStop's API (docs/integration/skystop-v1.yaml): every documented response and every error code,
// through the real Vercel route modules, validated with Ajv (JSON Schema 2020-12). The live counterpart against the
// deployed URL is tests/contract/skystop-live.mjs. Lives under `_lib`, so Vercel never deploys it as a function.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import Ajv2020 from 'ajv/dist/2020'
import addFormats from 'ajv-formats'
import { GET as healthRoute } from '../v1/health'
import { GET as cityAccessRoute } from '../v1/airports/[iata]/city-access'
import { apiKeyMatches, handleCityAccess, iataFromRequest } from './skystopApi'
import { CITY_ACCESS } from '../../src/data/cityAccess'

const contract = parse(readFileSync(new URL('../../docs/integration/skystop-v1.yaml', import.meta.url), 'utf8'))
const vercel = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8'))
const ajv = new Ajv2020({ strict: false, allErrors: true })
addFormats(ajv)
ajv.addSchema({ $id: 'skystop', components: contract.components }, 'skystop')
const check = (schema: string, data: unknown) => {
  const v = ajv.getSchema(`skystop#/components/schemas/${schema}`)!
  return v(data) ? '' : ajv.errorsText(v.errors)
}
const ERROR_CODES = String(contract.components.schemas.Error.properties.error.properties.code.description)
  .replace(/^One of /, '').split(',').map((s) => s.trim().replace(/\.$/, '')).filter(Boolean)
const documented = (path: string) => Object.keys(contract.paths[path].get.responses).map(Number)

const KEY = 'test-key-0123456789abcdef0123456789abcdef'
const BASE = 'https://skystop.vercel.app/api/v1'
const req = (path: string, headers: Record<string, string> = { 'X-Api-Key': KEY }) => new Request(BASE + path, { headers })
/** The city-access route as Vercel runs it, with the key in the environment. */
const cityAccess = (iata: string, headers?: Record<string, string>) => {
  process.env.CITY_ACCESS_API_KEY = KEY
  return cityAccessRoute(req(`/airports/${iata}/city-access`, headers))
}
const read = async (r: Response) => ({ status: r.status, headers: r.headers, body: await r.json() })
const seenCodes = new Set<string>()
const expectError = async (r: Response, status: number, code: string) => {
  const { body, headers } = await read(r)
  expect(r.status).toBe(status)
  expect(body.error.code).toBe(code)
  expect(check('Error', body)).toBe('')
  expect(ERROR_CODES).toContain(code)
  expect(headers.get('API-Version')).toBe('1')
  expect(headers.get('Access-Control-Allow-Origin')).toBeNull()
  seenCodes.add(code)
  return body
}

describe('contract file', () => {
  it('is OpenAPI 3.1, version 1.x, with the agreed error codes', () => {
    expect(contract.openapi).toBe('3.1.0'); expect(contract.info.version).toMatch(/^1\./)
    expect(ERROR_CODES).toEqual(['invalid_param', 'invalid_api_key', 'airport_not_supported', 'internal_error'])
  })
  it('its own examples are valid against its schemas', () => {
    expect(check('Health', contract.paths['/health'].get.responses['200'].content['application/json'].example)).toBe('')
    expect(check('CityAccess', contract.paths['/airports/{iata}/city-access'].get.responses['200'].content['application/json'].example)).toBe('')
    for (const s of ['400', '401', '404']) expect(check('Error', contract.paths['/airports/{iata}/city-access'].get.responses[s].content['application/json'].example)).toBe('')
  })
})

describe('GET /health', () => {
  it('200 Health without a key, API-Version: 1, no CORS headers', async () => {
    const { status, headers, body } = await read(healthRoute())
    expect(status).toBe(200); expect(documented('/health')).toContain(200)
    expect(check('Health', body)).toBe('')
    expect(body).toEqual({ status: 'ok', version: '1.0.0' })
    expect(headers.get('API-Version')).toBe('1'); expect(headers.get('Content-Type')).toMatch(/^application\/json/)
    expect(headers.get('Access-Control-Allow-Origin')).toBeNull()
  })
})

describe('GET /airports/{iata}/city-access: 200', () => {
  it.each(Object.keys(CITY_ACCESS))('%s → valid CityAccess, the reviewed data, API-Version: 1', async (iata) => {
    const { status, headers, body } = await read(cityAccess(iata))
    expect(status).toBe(200)
    expect(check('CityAccess', body)).toBe('')
    expect(body).toEqual(CITY_ACCESS[iata as keyof typeof CITY_ACCESS].access)
    expect(body.airport.iata).toBe(iata)
    expect(headers.get('API-Version')).toBe('1'); expect(headers.get('Access-Control-Allow-Origin')).toBeNull()
  })
  it('sends no internal review fields (evidence, notes)', async () => {
    const { body } = await read(cityAccess('SIN'))
    expect(Object.keys(body).sort()).toEqual(['airport', 'city', 'from_city_minutes', 'immigration_allowance_minutes', 'mode', 'sources', 'to_city_minutes', 'updated_at', 'verification'])
  })
  it('supports exactly the airports the contract lists (SIN, LIS, LHR, DXB)', () => {
    expect(String(contract.paths['/airports/{iata}/city-access'].get.description)).toContain('SIN, LIS, LHR, DXB')
    expect(Object.keys(CITY_ACCESS)).toEqual(['SIN', 'LIS', 'LHR', 'DXB'])
  })
})

describe('GET /airports/{iata}/city-access: errors', () => {
  const path = '/airports/{iata}/city-access'
  it('401 invalid_api_key: key missing', async () => { await expectError(await cityAccess('SIN', {}), 401, 'invalid_api_key'); expect(documented(path)).toContain(401) })
  it('401 invalid_api_key: wrong key', async () => { await expectError(await cityAccess('SIN', { 'X-Api-Key': 'nope' }), 401, 'invalid_api_key') })
  it('401 invalid_api_key: same length, one character different', async () => { await expectError(await cityAccess('SIN', { 'X-Api-Key': KEY.slice(0, -1) + 'x' }), 401, 'invalid_api_key') })
  it('401 invalid_api_key: right key with different case, or one character longer', async () => {
    // (Surrounding spaces are stripped by HTTP itself: Fetch normalises header values, so they cannot be tested here.)
    await expectError(await cityAccess('SIN', { 'X-Api-Key': KEY.toUpperCase() }), 401, 'invalid_api_key')
    await expectError(await cityAccess('SIN', { 'X-Api-Key': `${KEY}0` }), 401, 'invalid_api_key')
  })
  it('401 comes before parameter checks (no probing without a key)', async () => {
    await expectError(await cityAccess('sin', {}), 401, 'invalid_api_key')
    await expectError(await cityAccess('CDG', { 'X-Api-Key': 'nope' }), 401, 'invalid_api_key')
  })
  it.each(['sin', 'SI', 'SING', 'S1N', '%20SIN', ''])('400 invalid_param for iata "%s"', async (iata) => {
    const body = await expectError(await cityAccess(iata), 400, 'invalid_param')
    expect(body.error.details).toEqual({ param: 'iata' }); expect(documented(path)).toContain(400)
  })
  it.each(['CDG', 'JFK', 'HND', 'ZZZ'])('404 airport_not_supported for %s, with the supported list', async (iata) => {
    const body = await expectError(await cityAccess(iata), 404, 'airport_not_supported')
    const example = contract.paths[path].get.responses['404'].content['application/json'].example.error.details
    expect(body.error.details).toEqual({ iata, supported: example.supported })
    expect(documented(path)).toContain(404)
  })
  it('500 internal_error when CITY_ACCESS_API_KEY is not set (fails closed, accepts no key)', async () => {
    await expectError(handleCityAccess(req('/airports/SIN/city-access'), {}), 500, 'internal_error')
    await expectError(handleCityAccess(req('/airports/SIN/city-access', { 'X-Api-Key': '' }), { CITY_ACCESS_API_KEY: '' }), 500, 'internal_error')
  })
  it('every error code in the contract has a test', () => {
    expect([...seenCodes].sort()).toEqual([...ERROR_CODES].sort())
  })
})

describe('helpers', () => {
  it('apiKeyMatches compares exactly', () => {
    expect(apiKeyMatches(KEY, KEY)).toBe(true)
    expect(apiKeyMatches(null, KEY)).toBe(false)
    expect(apiKeyMatches('', KEY)).toBe(false)
    expect(apiKeyMatches('', '')).toBe(false)
    expect(apiKeyMatches(KEY + 'a', KEY)).toBe(false)
  })
  it('iata comes from the path, or from the query when Vercel passes the segment that way', () => {
    expect(iataFromRequest(new Request(`${BASE}/airports/LHR/city-access`))).toBe('LHR')
    expect(iataFromRequest(new Request(`${BASE}/airports/LHR/city-access/`))).toBe('LHR')
    expect(iataFromRequest(new Request('https://x.test/api/v1/airports/[iata]/city-access?iata=DXB'))).toBe('DXB')
    expect(iataFromRequest(new Request('https://x.test/api/v1/city-access?iata=DXB'))).toBe('DXB')
  })
})

describe('vercel.json', () => {
  const rewrites = vercel.rewrites as { source: string; destination: string }[]
  const spa = rewrites.find((r) => r.destination === '/index.html')!
  const matches = (p: string) => new RegExp(`^${spa.source}$`).test(p)
  it('sends app paths, including the OAuth callback, to the single-page app', () => {
    for (const p of ['/', '/connect/viavia/callback', '/journey/AXR7KD']) expect(matches(p)).toBe(true)
  })
  it('never rewrites /api/*', () => {
    for (const p of ['/api/v1/health', '/api/v1/airports/SIN/city-access']) expect(matches(p)).toBe(false)
    expect(rewrites.every((r) => !r.destination.startsWith('/index') || !new RegExp(`^${r.source}$`).test('/api/v1/health'))).toBe(true)
  })
})
