// Account linking (plan piece F) end to end against the sample account, which follows ViaVia SPEC I-07/I-08:
// code valid 5 minutes and single use, PKCE S256, exact redirect URI, token valid 30 days, revoke → 401.
import { describe, it, expect, beforeEach } from 'vitest'
import { createViaViaClient, resolveConfig, usableWithAccount } from '../../api/viavia'
import { createMockTransport, memoryStore, mockAuthorize, MOCK_TOKEN_TTL_S, type MockScenario, type MockStore } from '../../api/viavia.mock'
import { CALLBACK_PATH, authorizeUrl, challengeFor, createConnect, isCallbackPath, makeVerifier, redirectUriFor } from './connect'

/** These tests run the whole flow against the sample account (every operation mock). */
const SAMPLE = resolveConfig({ VITE_VIAVIA_MOCK: '1' })
const storage = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) }, removeItem: (k: string) => { m.delete(k) }, m } }

function setup({ origin = 'http://localhost:5173', scenario = 'normal' as MockScenario } = {}) {
  let t = Date.parse('2026-12-11T10:00:00Z')
  const clock = { now: () => t, advance: (ms: number) => { t += ms } }
  const db: MockStore = memoryStore()
  const calls: string[] = []
  const transport = createMockTransport(scenario, { delayMs: 0, store: db, now: clock.now })
  const client = createViaViaClient({ config: SAMPLE, mockFetch: (u, i) => { calls.push(`${i.method ?? 'GET'} ${new URL(u).pathname.replace(/^\/api\/v1/, "")}`); return transport(u, i) } })
  const session = storage(), local = storage()
  let navigatedTo = ''
  const connect = createConnect<{ name: string }>({
    client, session, local, now: clock.now, origin: () => origin,
    navigate: (u) => { navigatedTo = u },
    authorizeMock: (u) => mockAuthorize(u, { scenario, store: db, now: clock.now() }),
  })
  client.setUnauthorizedHandler(connect.markEnded)
  const callbackSearch = () => new URL(navigatedTo).search
  return { client, connect, clock, db, calls, session, local, callbackSearch, get navigatedTo() { return navigatedTo } }
}

describe('PKCE', () => {
  it('S256 challenge matches the RFC 7636 Appendix B example', async () => {
    expect(await challengeFor('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM')
  })
  it('verifiers are 64 unreserved characters and differ every time', () => {
    const a = makeVerifier(), b = makeVerifier()
    expect(a).toMatch(/^[A-Za-z0-9\-._~]{64}$/); expect(a).not.toBe(b)
  })
  it('the authorize URL has exactly the parameters in viavia-v1.yaml', () => {
    const u = new URL(authorizeUrl('https://viavia.onrender.com/connect', { redirectUri: 'https://skystop.vercel.app/connect/viavia/callback', state: 's', challenge: 'c' }))
    expect(u.origin + u.pathname).toBe('https://viavia.onrender.com/connect')
    expect(Object.fromEntries(u.searchParams)).toEqual({ client_id: 'skystop', redirect_uri: 'https://skystop.vercel.app/connect/viavia/callback', response_type: 'code', code_challenge: 'c', code_challenge_method: 'S256', state: 's' })
  })
  it('redirect URIs for production and localhost', () => {
    expect(redirectUriFor('https://skystop.vercel.app')).toBe('https://skystop.vercel.app/connect/viavia/callback')
    expect(redirectUriFor('http://localhost:5173')).toBe('http://localhost:5173/connect/viavia/callback')
    expect(isCallbackPath(CALLBACK_PATH)).toBe(true); expect(isCallbackPath(CALLBACK_PATH + '/')).toBe(true); expect(isCallbackPath('/')).toBe(false)
  })
  it('the default connect page is ViaVia /connect', () => {
    expect(resolveConfig({}).connectUrl).toBe('https://viavia.onrender.com/connect')
    expect(resolveConfig({ VITE_VIAVIA_BASE_URL: 'http://localhost:5000/api/v1' }).connectUrl).toBe('http://localhost:5000/connect')
  })
})

describe('connect flow', () => {
  let s: ReturnType<typeof setup>
  beforeEach(() => { s = setup() })

  it('start → consent → callback → connected as the ViaVia user', async () => {
    expect(s.connect.get()).toEqual({ status: 'none' })
    await s.connect.start({ name: 'profile' })
    const back = new URL(s.navigatedTo)
    expect(back.origin + back.pathname).toBe('http://localhost:5173/connect/viavia/callback')
    expect(back.searchParams.get('code')).toBeTruthy()
    const r = await s.connect.complete(back.search)
    expect(r).toEqual({ ok: true, username: 'sample_traveller', returnTo: { name: 'profile' } })
    const c = s.connect.get()
    expect(c.status).toBe('connected')
    if (c.status === 'connected') expect(c.expiresAt - s.clock.now()).toBe(MOCK_TOKEN_TTL_S * 1000)
    expect((await s.client.getMe(s.connect.token()!)).data.username).toBe('sample_traveller')
  })
  it('the verifier stays in sessionStorage only, and is removed after the callback', async () => {
    await s.connect.start()
    expect([...s.session.m.keys()]).toEqual(['skystop.viavia.pkce.v1'])
    expect(s.navigatedTo).not.toContain(JSON.parse(s.session.m.get('skystop.viavia.pkce.v1')!).verifier)
    await s.connect.complete(s.callbackSearch())
    expect(s.session.m.size).toBe(0)
    expect(s.local.m.get('skystop.viavia.connection.v1')).not.toContain('verifier')
  })
  it('a wrong state is rejected and the code is never exchanged', async () => {
    await s.connect.start()
    const q = new URLSearchParams(s.callbackSearch()); q.set('state', 'attacker')
    expect(await s.connect.complete('?' + q)).toMatchObject({ ok: false, reason: 'state_mismatch' })
    expect(s.calls).not.toContain('POST /oauth/token')
    expect(s.connect.get().status).toBe('none')
  })
  it('a callback this tab did not start is rejected', async () => {
    expect(await s.connect.complete('?code=abc&state=xyz')).toMatchObject({ ok: false, reason: 'state_mismatch' })
    expect(s.calls).toEqual([])
  })
  it('declined consent → nothing connected', async () => {
    const d = setup({ scenario: 'declined' })
    await d.connect.start()
    expect(new URL(d.navigatedTo).searchParams.get('error')).toBe('access_denied')
    expect(await d.connect.complete(d.callbackSearch())).toMatchObject({ ok: false, reason: 'declined' })
    expect(d.calls).toEqual([])
  })
  it('the same callback handled twice (React StrictMode) exchanges once', async () => {
    await s.connect.start()
    const [a, b] = await Promise.all([s.connect.complete(s.callbackSearch()), s.connect.complete(s.callbackSearch())])
    expect(a).toBe(b); expect(a.ok).toBe(true)
    expect(s.calls.filter((c) => c === 'POST /oauth/token')).toHaveLength(1)
  })
  it('a code older than 5 minutes → invalid_grant', async () => {
    await s.connect.start()
    s.clock.advance(5 * 60_000 + 1)
    expect(await s.connect.complete(s.callbackSearch())).toMatchObject({ ok: false, reason: 'invalid_grant' })
  })
  it('a callback older than 10 minutes is not exchanged', async () => {
    await s.connect.start()
    s.clock.advance(10 * 60_000 + 1)
    expect(await s.connect.complete(s.callbackSearch())).toMatchObject({ ok: false, reason: 'expired' })
    expect(s.calls).toEqual([])
  })
  it('a reused code → invalid_grant (ViaVia: single use)', async () => {
    await s.connect.start()
    const code = new URLSearchParams(s.callbackSearch()).get('code')!
    const pending = JSON.parse(s.session.m.get('skystop.viavia.pkce.v1')!)
    await s.connect.complete(s.callbackSearch())
    await expect(s.client.exchangeToken({ code, redirectUri: pending.redirectUri, codeVerifier: pending.verifier })).rejects.toMatchObject({ code: 'invalid_grant', status: 400 })
  })
  it('a wrong verifier or redirect URI → invalid_grant', async () => {
    await s.connect.start()
    const code = new URLSearchParams(s.callbackSearch()).get('code')!
    const pending = JSON.parse(s.session.m.get('skystop.viavia.pkce.v1')!)
    await expect(s.client.exchangeToken({ code, redirectUri: pending.redirectUri, codeVerifier: makeVerifier() })).rejects.toMatchObject({ code: 'invalid_grant' })
    await s.connect.start()
    const code2 = new URLSearchParams(s.callbackSearch()).get('code')!
    const p2 = JSON.parse(s.session.m.get('skystop.viavia.pkce.v1')!)
    await expect(s.client.exchangeToken({ code: code2, redirectUri: 'https://skystop.vercel.app/connect/viavia/callback', codeVerifier: p2.verifier })).rejects.toMatchObject({ code: 'invalid_grant' })
  })
  it('an unregistered redirect URI is refused at the consent step (ViaVia shows an error page)', async () => {
    const p = setup({ origin: 'http://localhost:4173' })
    await expect(p.connect.start()).rejects.toThrow(/does not know/)
  })
})

describe('disconnect and 401', () => {
  let s: ReturnType<typeof setup>
  beforeEach(async () => { s = setup(); await s.connect.start(); await s.connect.complete(s.callbackSearch()) })

  it('disconnect revokes the token at ViaVia; the old token then gets 401', async () => {
    const t = s.connect.token()!
    expect(await s.connect.disconnect()).toBe(true)
    expect(s.calls).toContain('POST /oauth/revoke')
    expect(s.connect.get()).toEqual({ status: 'none' })
    await expect(s.client.getMe(t)).rejects.toMatchObject({ code: 'unauthorized', status: 401 })
  })
  it('disconnect forgets the token even when ViaVia cannot be reached', async () => {
    const down = createConnect({ client: createViaViaClient({ config: SAMPLE, mockFetch: createMockTransport('down', { delayMs: 0 }) }), session: storage(), local: s.local, origin: () => 'x', navigate: () => {} })
    expect(down.get().status).toBe('connected')
    expect(await down.disconnect()).toBe(false)
    expect(down.get()).toEqual({ status: 'none' })
  })
  it('any 401 on a request with the token → "Connect again" state, username kept', async () => {
    const t = s.connect.token()!
    s.db.save({ ...s.db.load(), tokens: { ...s.db.load().tokens, [t]: { ...s.db.load().tokens[t], revoked: true } } }) // revoked on ViaVia's side
    let seen = 0
    const off = s.connect.subscribe(() => { seen++ })
    await expect(s.client.getMe(t)).rejects.toMatchObject({ code: 'unauthorized' })
    off()
    expect(s.connect.get()).toEqual({ status: 'ended', username: 'sample_traveller' })
    expect(s.connect.token()).toBeNull()
    expect(seen).toBe(1)
  })
  it('getListing with a bad token → 401 → ended; with a good one → purchased flag', async () => {
    expect((await s.client.getListing(42, { token: s.connect.token()! })).data.purchased).toBe(false)
    await expect(s.client.getListing(42, { token: 'nope' })).rejects.toMatchObject({ code: 'unauthorized' })
    expect(s.connect.get().status).toBe('ended')
  })
  it('a 401 on a request without a token does not end the link', async () => {
    const other = createViaViaClient({ config: SAMPLE, mockFetch: async () => new Response(JSON.stringify({ error: { code: 'unauthorized', message: 'x', details: {} } }), { status: 401, headers: { 'Content-Type': 'application/json' } }) })
    other.setUnauthorizedHandler(s.connect.markEnded)
    await expect(other.listListings({ airport: 'SIN', kind: 'destination' })).rejects.toMatchObject({ status: 401 })
    expect(s.connect.get().status).toBe('connected')
  })
  it('after 30 days the token counts as ended without asking ViaVia', () => {
    s.clock.advance(MOCK_TOKEN_TTL_S * 1000)
    expect(s.connect.get()).toEqual({ status: 'ended', username: 'sample_traveller' })
    expect(s.connect.token()).toBeNull()
  })
  it('a corrupt stored connection reads as not connected', () => {
    s.local.setItem('skystop.viavia.connection.v1', '{nope')
    expect(s.connect.get()).toEqual({ status: 'none' })
  })
})

describe('live and sample side by side', () => {
  it('by default OAuth, listings, /me, the wallet, purchases and the PDF all go to real ViaVia', () => {
    const c = resolveConfig({})
    expect([...c.live].sort()).toEqual(['createPurchase', 'exchangeToken', 'getHealth', 'getListing', 'getMe', 'getPurchasePdf', 'listListings', 'listMyPurchases', 'revokeToken', 'topUpWallet'])
  })
  it('a real account is never offered sample purchases, top-ups or owned guides', () => {
    const byDefault = createViaViaClient({ config: resolveConfig({}) })
    expect(['getMe', 'revokeToken', 'createPurchase', 'topUpWallet', 'listMyPurchases', 'getPurchasePdf'].every((op) => usableWithAccount(byDefault, op as 'getMe'))).toBe(true)
    const c = createViaViaClient({ config: resolveConfig({ VITE_VIAVIA_LIVE: 'getHealth,exchangeToken,revokeToken,listListings,getListing,getMe' }) })
    expect(['getMe', 'revokeToken'].every((op) => usableWithAccount(c, op as 'getMe'))).toBe(true)
    expect(['createPurchase', 'topUpWallet', 'listMyPurchases', 'getPurchasePdf'].some((op) => usableWithAccount(c, op as 'getMe'))).toBe(false)
    const sample = createViaViaClient({ config: SAMPLE })
    expect(usableWithAccount(sample, 'createPurchase')).toBe(true)
    const all = createViaViaClient({ config: resolveConfig({ VITE_VIAVIA_LIVE: '*' }) })
    expect(usableWithAccount(all, 'getPurchasePdf')).toBe(true)
  })
  it('a 401 from a sample endpoint does not end a link made with real ViaVia', async () => {
    const local = storage()
    local.setItem('skystop.viavia.connection.v1', JSON.stringify({ status: 'connected', token: 'real', username: 'bert', expiresAt: Date.now() + 1e9, connectedAt: Date.now() }))
    const unauthorized = async () => new Response(JSON.stringify({ error: { code: 'unauthorized', message: 'x', details: {} } }), { status: 401, headers: { 'Content-Type': 'application/json' } })
    const client = createViaViaClient({ config: resolveConfig({ VITE_VIAVIA_LIVE: 'exchangeToken,revokeToken' }), mockFetch: unauthorized, liveFetch: unauthorized })
    const c = createConnect({ client, session: storage(), local, origin: () => 'x', navigate: () => {} })
    client.setUnauthorizedHandler(c.markEnded)
    await expect(client.getMe('real')).rejects.toMatchObject({ status: 401 }) // getMe is sample
    expect(c.get().status).toBe('connected')
    await expect(client.revokeToken('real')).rejects.toMatchObject({ status: 401 }) // revoke is live
    expect(c.get().status).toBe('ended')
  })
  it('in live mode, Connect goes to ViaVia /connect (no sample consent step)', async () => {
    let to = ''
    const c = createConnect({ client: createViaViaClient({ config: resolveConfig({}) }), session: storage(), local: storage(), origin: () => 'https://skystop.vercel.app', navigate: (u) => { to = u }, authorizeMock: () => { throw new Error('sample consent used') } })
    await c.start()
    const u = new URL(to)
    expect(u.origin + u.pathname).toBe('https://viavia.onrender.com/connect')
    expect(u.searchParams.get('redirect_uri')).toBe('https://skystop.vercel.app/connect/viavia/callback')
  })
})
