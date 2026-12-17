import { describe, it, expect } from 'vitest'
import { ViaViaError, createViaViaClient, filenameOf, resolveConfig, type Transport } from '../../api/viavia'
import { createMockTransport, memoryStore, mockAuthorize } from '../../api/viavia.mock'
import { buyGuide, createKeyStore, parseAmount, topUp, topUpChips } from './purchase'

const storage = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) }, removeItem: (k: string) => { m.delete(k) }, m } }
let n = 0
const keys = () => createKeyStore(storage(), () => `key-${String(++n).padStart(8, '0')}`)

/** A client on the sample account, with a hook to break the next requests (timeouts, 5xx) before they reach "ViaVia". */
async function setup() {
  const db = memoryStore()
  const mock = createMockTransport('normal', { delayMs: 0, store: db })
  const sent: { key: string | null; listing: number }[] = []
  let failNext: Array<'network' | 'after' | 500> = []
  const fetcher: Transport = async (u, i = {}) => {
    if (new URL(u).pathname.endsWith('/purchases') && i.method === 'POST') sent.push({ key: new Headers(i.headers).get('Idempotency-Key'), listing: JSON.parse(String(i.body)).listing_id })
    const f = failNext.shift()
    if (f === 'network') throw new TypeError('Failed to fetch')
    if (f === 500) return new Response(JSON.stringify({ error: { code: 'internal_error', message: 'x', details: {} } }), { status: 500 })
    const r = await mock(u, i)
    if (f === 'after') throw new TypeError('connection dropped after ViaVia charged') // ViaVia did the work; the answer was lost
    return r
  }
  const client = createViaViaClient({ config: resolveConfig({ VITE_VIAVIA_MOCK: '1' }), mockFetch: fetcher })
  const redirect = 'http://localhost:5173/connect/viavia/callback'
  const code = new URL(mockAuthorize(`https://viavia.onrender.com/connect?client_id=skystop&redirect_uri=${encodeURIComponent(redirect)}&response_type=code&code_challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM&code_challenge_method=S256&state=s`, { store: db })).searchParams.get('code')!
  const token = (await client.exchangeToken({ code, redirectUri: redirect, codeVerifier: 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk' })).data.access_token
  return { client, token, sent, fail: (...f: typeof failNext) => { failNext = f } }
}

describe('buying a guide (Idempotency-Key)', () => {
  it('buys: one key, balance after the purchase, not replayed', async () => {
    const { client, token, sent } = await setup()
    const r = await buyGuide(client, keys(), token, 9102)
    expect(r).toMatchObject({ kind: 'bought', balance: '0.50', replayed: false, purchase: { listing_id: 9102, channel: 'skystop' } })
    expect(sent).toHaveLength(1); expect(sent[0].key).toMatch(/^[A-Za-z0-9_-]{8,64}$/)
  })
  it('a lost answer is retried with the SAME key: ViaVia replays, the wallet is charged once', async () => {
    const { client, token, sent, fail } = await setup()
    const ks = keys()
    fail('after')
    expect((await buyGuide(client, ks, token, 9102)).kind).toBe('retry')
    const again = await buyGuide(client, ks, token, 9102)
    expect(again).toMatchObject({ kind: 'bought', replayed: true, balance: '0.50' })
    expect(sent.map((s) => s.key)).toEqual([sent[0].key, sent[0].key])
    expect((await client.getMe(token)).data.wallet_balance_eur).toBe('0.50')
  })
  it('network error and 5xx keep the key; a definite answer frees it (next attempt = new key)', async () => {
    const { client, token, sent, fail } = await setup()
    const ks = keys()
    fail('network', 500)
    expect((await buyGuide(client, ks, token, 9101)).kind).toBe('retry')
    expect((await buyGuide(client, ks, token, 9101)).kind).toBe('retry')
    expect((await buyGuide(client, ks, token, 9101)).kind).toBe('short') // 402: definite
    await buyGuide(client, ks, token, 9101)
    expect(new Set(sent.map((s) => s.key)).size).toBe(2)
    expect(sent[0].key).toBe(sent[2].key)
  })
  it('402 gives the shortfall; topping up that amount then buying works', async () => {
    const { client, token } = await setup()
    const r = await buyGuide(client, keys(), token, 9101)
    expect(r).toEqual({ kind: 'short', shortfall: '6.50', price: '15.00', balance: '8.50' })
    const chips = topUpChips('6.50'); expect(chips).toEqual(['7.00', '10.00', '25.00'])
    expect(await topUp(client, token, chips[0])).toEqual({ ok: true, balance: '15.50' })
    expect(await buyGuide(client, keys(), token, 9101)).toMatchObject({ kind: 'bought', balance: '0.50' })
  })
  it('409 owned (with purchase id), 410 unavailable, 404 not found', async () => {
    const { client, token } = await setup()
    const first = await buyGuide(client, keys(), token, 9107)
    const owned = await buyGuide(client, keys(), token, 9107)
    expect(owned).toEqual({ kind: 'owned', purchaseId: first.kind === 'bought' ? first.purchase.id : -1 })
    expect(await buyGuide(client, keys(), token, 9199)).toEqual({ kind: 'unavailable' })
    expect(await buyGuide(client, keys(), token, 1)).toEqual({ kind: 'not_found' })
  })
  it('403 own_listing, 422 key mismatch, 401 ended, 429 busy are mapped', async () => {
    const reply = (status: number, code: string, headers: Record<string, string> = {}) => ({
      createPurchase: async () => { throw new ViaViaError(code, 'x', status, {}, headers['Retry-After'] ? Number(headers['Retry-After']) : undefined) },
    })
    expect(await buyGuide(reply(403, 'own_listing'), keys(), 't', 1)).toEqual({ kind: 'own' })
    expect((await buyGuide(reply(422, 'idempotency_key_mismatch'), keys(), 't', 1)).kind).toBe('failed')
    expect(await buyGuide(reply(401, 'unauthorized'), keys(), 't', 1)).toEqual({ kind: 'ended' })
    expect(await buyGuide(reply(429, 'rate_limited', { 'Retry-After': '30' }), keys(), 't', 1)).toMatchObject({ kind: 'retry', retryAfterSec: 30 })
  })
  it('a bad token on a purchase ends the link (401 from the token issuer)', async () => {
    const { client } = await setup()
    let ended = 0; client.setUnauthorizedHandler(() => { ended++ })
    expect(await buyGuide(client, keys(), 'not-a-token', 9102)).toEqual({ kind: 'ended' })
    expect(ended).toBe(1)
  })
  it('keys are per guide and survive in storage until done', () => {
    const s = storage(), ks = createKeyStore(s, () => `k-${Math.random().toString(36).slice(2, 12)}`)
    const a = ks.keyFor(1), b = ks.keyFor(2)
    expect(a).not.toBe(b); expect(createKeyStore(s).keyFor(1)).toBe(a)
    ks.done(1); expect(ks.keyFor(1)).not.toBe(a)
  })
})

describe('wallet top-up', () => {
  it('amounts are sent as text with two decimals', () => {
    expect(['25', '25.5', '25,50', '€ 7', '0.01', '500'].map(parseAmount)).toEqual(['25.00', '25.50', '25.50', '7.00', '0.01', '500.00'])
    expect(['', '0', '500.01', 'abc', '1.234', '-5'].map(parseAmount)).toEqual([null, null, null, null, null, null])
  })
  it('the client refuses a number-like amount without two decimals (ViaVia wants "25.00")', async () => {
    const { client, token } = await setup()
    expect(() => client.topUpWallet(token, '25')).toThrow(/two decimals/)
  })
  it('chips start at the shortfall rounded up and stay within 500.00', () => {
    expect(topUpChips('0.40')).toEqual(['1.00', '10.00', '25.00'])
    expect(topUpChips('12.00')).toEqual(['12.00', '25.00', '50.00'])
    expect(topUpChips('480.00')).toEqual(['480.00'])
  })
  it('top-up errors are mapped (401 ended, 422 range)', async () => {
    const r = (code: string) => ({ topUpWallet: async () => { throw new ViaViaError(code, 'x', 0) } })
    expect(await topUp(r('unauthorized'), 't', '1.00')).toMatchObject({ ok: false, ended: true })
    expect((await topUp(r('invalid_amount'), 't', '1.00') as { message: string }).message).toMatch(/0\.01.*500\.00/)
  })
})

describe('owned guides and the PDF', () => {
  it('lists purchases newest first and returns the PDF as a file with its name', async () => {
    const { client, token } = await setup()
    await topUp(client, token, '10.00')
    await buyGuide(client, keys(), token, 9107)
    await buyGuide(client, keys(), token, 9102)
    const list = (await client.listMyPurchases(token)).data.purchases
    expect(list.map((p) => p.listing_id)).toEqual([9102, 9107])
    const pdf = await client.getPurchasePdf(token, list[0].id)
    expect(pdf.data.type).toBe('application/pdf'); expect(pdf.data.size).toBeGreaterThan(100)
    expect(pdf.filename).toBe('viavia-9102.pdf')
    await expect(client.getPurchasePdf(token, 424242)).rejects.toMatchObject({ code: 'not_owner', status: 403 })
  })
  it('a 502 from ViaVia storage is an error, not a file', async () => {
    const client = createViaViaClient({ config: resolveConfig({ VITE_VIAVIA_MOCK: '1' }), mockFetch: async () => new Response(JSON.stringify({ error: { code: 'internal_error', message: 'The PDF is temporarily unavailable, try again later.', details: {} } }), { status: 502 }) })
    await expect(client.getPurchasePdf('t', 1)).rejects.toMatchObject({ code: 'internal_error', status: 502 })
  })
  it('reads file names from Content-Disposition', () => {
    expect(filenameOf('inline; filename="48_hours_in_Paris.pdf"')).toBe('48_hours_in_Paris.pdf')
    expect(filenameOf("inline; filename*=UTF-8''Caf%C3%A9.pdf")).toBe('Café.pdf')
    expect(filenameOf(null)).toBeNull()
  })
})
