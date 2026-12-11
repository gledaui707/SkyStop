// SkyStop's API for ViaVia (Assignment 3, plan piece C). Contract: docs/integration/skystop-v1.yaml (v1).
// Pure Web Request → Response handlers, shared by the Vercel functions in api/v1 and by the contract tests.
// `_lib` starts with an underscore, so Vercel does not turn this file into a function of its own.
//
// Rules from the contract: every response carries `API-Version: 1`; errors use the Error schema and are matched on
// `error.code`; server to server only, so no CORS headers; X-Api-Key is compared in constant time against the
// CITY_ACCESS_API_KEY environment variable (never in git). No Supabase access.
//
// Imports use the `.js` extension: the package is an ES module, and Node resolves the compiled function's imports
// literally. TypeScript and Vite map `.js` to the `.ts` source.
import { createHash, timingSafeEqual } from 'node:crypto'
import { CITY_ACCESS, SUPPORTED_CITY_ACCESS, isCityAccessAirport } from '../../src/data/cityAccess.js'

export const API_VERSION = '1'
export const SERVICE_VERSION = '1.0.0'
export type Env = Record<string, string | undefined>

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'API-Version': API_VERSION, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
  })

/** An error in the contract's Error schema. */
export const apiError = (status: number, code: 'invalid_param' | 'invalid_api_key' | 'airport_not_supported' | 'internal_error', message: string, details: Record<string, unknown> = {}) =>
  json(status, { error: { code, message, details } })

/** Constant-time comparison: both sides are hashed to the same length first, so neither content nor length leaks. */
export function apiKeyMatches(given: string | null, expected: string): boolean {
  const a = createHash('sha256').update(given ?? '').digest()
  const b = createHash('sha256').update(expected).digest()
  return timingSafeEqual(a, b) && given !== null && expected.length > 0
}

/** `GET /health`: no key needed. */
export function handleHealth(): Response {
  return json(200, { status: 'ok', version: SERVICE_VERSION })
}

/** The `{iata}` path segment. Read from the path (Vercel also passes dynamic segments as a query parameter). */
export function iataFromRequest(req: Request): string {
  const url = new URL(req.url)
  const m = url.pathname.match(/\/airports\/([^/]*)\/city-access\/?$/)
  // If the runtime reports the file path (`[iata]`) instead of the request path, the value is in the query.
  const fromPath = m && !/^(\[|%5B)iata(\]|%5D)$/i.test(m[1]) ? m[1] : null
  const raw = fromPath ?? url.searchParams.get('iata') ?? ''
  try { return decodeURIComponent(raw) } catch { return raw }
}

/** `GET /airports/{iata}/city-access`. Order: configuration, key, then the parameter (an unauthenticated caller learns nothing). */
export function handleCityAccess(req: Request, env: Env = process.env): Response {
  try {
    const expected = env.CITY_ACCESS_API_KEY
    if (!expected) return apiError(500, 'internal_error', 'The city-access API is not configured.')
    if (!apiKeyMatches(req.headers.get('X-Api-Key'), expected)) return apiError(401, 'invalid_api_key', 'Send a valid X-Api-Key header.')
    const iata = iataFromRequest(req)
    if (!/^[A-Z]{3}$/.test(iata)) return apiError(400, 'invalid_param', 'iata must be three upper-case letters.', { param: 'iata' })
    if (!isCityAccessAirport(iata)) {
      return apiError(404, 'airport_not_supported', `SkyStop has no city-access data for ${iata}.`, { iata, supported: [...SUPPORTED_CITY_ACCESS] })
    }
    return json(200, CITY_ACCESS[iata].access, { 'Cache-Control': 'private, max-age=3600' })
  } catch {
    return apiError(500, 'internal_error', 'Something went wrong on SkyStop.')
  }
}
