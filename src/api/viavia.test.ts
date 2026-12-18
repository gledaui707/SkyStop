// ViaVia client behaviour with a fake fetch: configuration, error parsing by error.code, timeouts, network failures,
// and waking Render from a cold start. No network.
import { describe, it, expect } from 'vitest'
import { LIVE_BY_DEFAULT, OPERATIONS, ViaViaError, createViaViaClient, createWaker, resolveConfig, type Transport } from './viavia'
import { createMockTransport } from './viavia.mock'

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'API-Version': '1', ...headers } })
const allLive = resolveConfig({ VITE_VIAVIA_LIVE: '*' })
const client = (liveFetch: Transport) => createViaViaClient({ config: allLive, liveFetch })
const caught = async (p: Promise<unknown>) => { try { await p } catch (e) { return e as ViaViaError } throw new Error('expected a rejection') }

describe('configuration', () => {
  it('defaults to every operation ViaVia has live (health, OAuth, listings, me, wallet, purchases, PDF) and the production base URL', () => {
    const c = resolveConfig({})
    expect([...c.live].sort()).toEqual(['createPurchase', 'exchangeToken', 'getHealth', 'getListing', 'getMe', 'getPurchasePdf', 'listListings', 'listMyPurchases', 'revokeToken', 'topUpWallet']); expect(c.baseUrl).toBe('https://viavia.onrender.com/api/v1'); expect(c.scenario).toBe('normal')
  })
  it('?viavia_live= replaces the list for this tab; an empty env list keeps the default', () => {
    expect([...resolveConfig({}, '?viavia_live=getHealth').live]).toEqual(['getHealth'])
    expect(resolveConfig({}, '?viavia_live=').live.size).toBe(0)
    expect(resolveConfig({ VITE_VIAVIA_LIVE: '' }).live.size).toBe(LIVE_BY_DEFAULT.length)
  })
  it('switches endpoints on one by one', () => {
    const c = resolveConfig({ VITE_VIAVIA_LIVE: 'getHealth, listListings,unknownOp' })
    expect([...c.live]).toEqual(['getHealth', 'listListings'])
  })
  it('"*" switches all on; VITE_VIAVIA_MOCK=1 and ?viavia=mock force sample data', () => {
    expect(resolveConfig({ VITE_VIAVIA_LIVE: '*' }).live.size).toBe(OPERATIONS.length)
    expect(resolveConfig({ VITE_VIAVIA_LIVE: '*', VITE_VIAVIA_MOCK: '1' }).live.size).toBe(0)
    expect(resolveConfig({ VITE_VIAVIA_LIVE: '*' }, '?viavia=mock').live.size).toBe(0)
    expect(resolveConfig({}, '?viavia=live').live.size).toBe(OPERATIONS.length)
  })
  it('reads the mock scenario and a custom base URL without trailing slash', () => {
    expect(resolveConfig({ VITE_VIAVIA_BASE_URL: 'http://localhost:5000/api/v1/' }, '?viavia_scenario=cold')).toMatchObject({ baseUrl: 'http://localhost:5000/api/v1', scenario: 'cold' })
    expect(resolveConfig({}, '?viavia_scenario=nonsense').scenario).toBe('normal')
  })
})

describe('requests', () => {
  it('builds the listings URL from the contract (upper-case airport, max_minutes only for layover, capped at 1440)', async () => {
    const urls: string[] = []
    const c = client(async (u) => { urls.push(u); return json(200, { city: null, listings: [] }) })
    await c.listListings({ airport: 'sin', kind: 'layover', maxMinutes: 2000 })
    await c.listListings({ airport: 'CDG', kind: 'destination', maxMinutes: 90 })
    expect(urls).toEqual([
      'https://viavia.onrender.com/api/v1/listings?airport=SIN&kind=layover&max_minutes=1440',
      'https://viavia.onrender.com/api/v1/listings?airport=CDG&kind=destination',
    ])
  })
  it('refuses a layover request without max_minutes before calling ViaVia', () => {
    let called = false
    const c = client(async () => { called = true; return json(200, {}) })
    expect(() => c.listListings({ airport: 'SIN', kind: 'layover' })).toThrow(ViaViaError)
    expect(called).toBe(false)
  })
  it('sends the bearer token on getListing when there is one', async () => {
    let auth: string | null = null
    const c = client(async (_u, i) => { auth = new Headers(i.headers).get('Authorization'); return json(200, { ...mockDetail, purchased: false }) })
    await c.getListing(42, { token: 'vv_at_x' })
    expect(auth).toBe('Bearer vv_at_x')
  })
  it('ignores fields it does not know (additive changes in v1)', async () => {
    const c = client(async () => json(200, { status: 'ok', version: '1.0.0', region: 'eu' }))
    expect((await c.health()).data).toMatchObject({ status: 'ok' })
  })
  it('reports where each answer came from', async () => {
    const mixed = createViaViaClient({ config: resolveConfig({ VITE_VIAVIA_LIVE: 'getHealth' }), liveFetch: async () => json(200, { status: 'ok', version: '1' }), mockFetch: createMockTransport('normal', { delayMs: 0 }) })
    expect((await mixed.health()).source).toBe('live')
    expect((await mixed.listListings({ airport: 'CDG', kind: 'destination' })).source).toBe('mock')
  })
})

const mockDetail = { id: 42, title: 't', place: null, city_code: 'PAR', kind: 'destination', duration_minutes: 60, min_layover_minutes: null, categories: ['Food'], price_eur: '1.00', rating_avg: null, review_count: 0, cover_url: 'https://x.test/a.jpg', creator: { username: 'u' }, available: true, updated_at: '2026-12-10T09:00:00Z', description: 'd' }

describe('errors are matched on error.code', () => {
  it.each([
    [400, 'invalid_param'], [401, 'unauthorized'], [404, 'not_found'], [410, 'listing_unavailable'], [500, 'internal_error'],
  ])('%s %s', async (status, code) => {
    const e = await caught(client(async () => json(status, { error: { code, message: 'Some English text', details: { listing_id: 42 } } })).getListing(42))
    expect(e).toBeInstanceOf(ViaViaError); expect(e.code).toBe(code); expect(e.status).toBe(status); expect(e.details).toEqual({ listing_id: 42 })
  })
  it('a different message with the same code is handled the same (no matching on message)', async () => {
    const e = await caught(client(async () => json(410, { error: { code: 'listing_unavailable', message: 'Anders geformuleerd', details: {} } })).getListing(1))
    expect(e.code).toBe('listing_unavailable')
  })
  it('429 carries Retry-After and counts as transient', async () => {
    const e = await caught(client(async () => json(429, { error: { code: 'rate_limited', message: 'x', details: {} } }, { 'Retry-After': '30' })).listListings({ airport: 'CDG', kind: 'destination' }))
    expect(e.code).toBe('rate_limited'); expect(e.retryAfterSec).toBe(30); expect(e.transient).toBe(true)
  })
  it('an error without the Error schema becomes http_error with the status', async () => {
    const e = await caught(client(async () => new Response('<html>Bad gateway</html>', { status: 502 })).health())
    expect(e.code).toBe('http_error'); expect(e.status).toBe(502); expect(e.transient).toBe(true)
  })
  it('a 200 that is not JSON, or the wrong shape, is bad_response', async () => {
    expect((await caught(client(async () => new Response('hello', { status: 200 })).health())).code).toBe('bad_response')
    expect((await caught(client(async () => json(200, { city: null })).listListings({ airport: 'CDG', kind: 'destination' }))).code).toBe('bad_response')
  })
  it('a network failure is network', async () => {
    const e = await caught(client(async () => { throw new TypeError('Failed to fetch') }).health())
    expect(e.code).toBe('network'); expect(e.transient).toBe(true)
  })
  it('a slow answer is timeout', async () => {
    const slow: Transport = (_u, i) => new Promise((_r, rej) => i.signal?.addEventListener('abort', () => rej(new DOMException('Aborted', 'AbortError'))))
    const e = await caught(client(slow).health({ timeoutMs: 30 }))
    expect(e.code).toBe('timeout')
  })
  it('cancelling (leaving the screen) is not reported as a ViaVia error', async () => {
    const slow: Transport = (_u, i) => new Promise((_r, rej) => i.signal?.addEventListener('abort', () => rej(new DOMException('Aborted', 'AbortError'))))
    const ctrl = new AbortController()
    const p = client(slow).listListings({ airport: 'CDG', kind: 'destination' }, { signal: ctrl.signal })
    ctrl.abort()
    const e = await caught(p)
    expect(e).not.toBeInstanceOf(ViaViaError)
  })
})

describe('waking ViaVia', () => {
  const fast = { firstTimeoutMs: 40, retryTimeoutMs: 80, deadlineMs: 400, pauseMs: 20 }
  it('is up at once when /health answers', async () => {
    const w = createWaker(client(async () => json(200, { status: 'ok', version: '1' })), fast)
    const seen: string[] = []; w.subscribe((s) => seen.push(s))
    expect(await w.ensureAwake()).toBe(true); expect(seen).toEqual(['checking', 'up']); expect(w.status).toBe('up')
  })
  it('shows "waking" during a cold start, then up', async () => {
    const wakeAt = Date.now() + 100
    const cold: Transport = (_u, i) => new Promise((res, rej) => {
      const t = setTimeout(() => res(json(200, { status: 'ok', version: '1' })), Math.max(0, wakeAt - Date.now()))
      i.signal?.addEventListener('abort', () => { clearTimeout(t); rej(new DOMException('Aborted', 'AbortError')) })
    })
    const w = createWaker(client(cold), fast)
    const seen: string[] = []; w.subscribe((s) => seen.push(s))
    expect(await w.ensureAwake()).toBe(true); expect(seen).toEqual(['checking', 'waking', 'up'])
  })
  it('gives up as "down" after the deadline, and tries again on the next call', async () => {
    let calls = 0
    const w = createWaker(client(async () => { calls++; throw new TypeError('Failed to fetch') }), fast)
    expect(await w.ensureAwake()).toBe(false); expect(w.status).toBe('down')
    const before = calls
    expect(await w.ensureAwake()).toBe(false); expect(calls).toBeGreaterThan(before)
  })
  it('shares one check between callers', async () => {
    let calls = 0
    const w = createWaker(client(async () => { calls++; return json(200, { status: 'ok', version: '1' }) }), fast)
    await Promise.all([w.ensureAwake(), w.ensureAwake(), w.ensureAwake()])
    expect(calls).toBe(1)
  })
  it('works against the cold-start sample scenario', async () => {
    const c = createViaViaClient({ config: resolveConfig({ VITE_VIAVIA_MOCK: '1' }), mockFetch: createMockTransport('down', { delayMs: 5 }) })
    expect(await createWaker(c, fast).ensureAwake()).toBe(false)
  })
})
