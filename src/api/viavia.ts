// Typed client for ViaVia's API (Assignment 3, plan piece E). Contract: docs/integration/viavia-v1.yaml (v1).
// Types below are hand-written from that file; the contract tests (viavia.contract.test.ts) check the mock fixtures
// against the YAML schemas, so drift shows up as a failing test.
//
// Live or mock, per endpoint: every operation goes to real ViaVia only when it is switched on, so endpoints can go live
// one by one as ViaVia deploys them (with CORS on). Everything else is served by the labelled sample data in
// viavia.mock.ts, through the same request/response path.
//   (default)                                            LIVE_BY_DEFAULT: the operations ViaVia has deployed and SkyStop has tested
//   VITE_VIAVIA_LIVE=getHealth,listListings,getListing   replaces the default list ("*" = all)
//   VITE_VIAVIA_MOCK=1                                   force every operation to the sample data
//   VITE_VIAVIA_BASE_URL=…                               default https://viavia.onrender.com/api/v1
//   ?viavia_live=getHealth,exchangeToken                 replaces the list for this browser tab (testing)
//   VITE_VIAVIA_CONNECT_URL=…                            default <base origin>/connect (the OAuth consent page)
//   ?viavia=mock | ?viavia=live                          override for this browser tab (kept across the OAuth redirect)
//   ?viavia_scenario=cold|down|empty|error|slow|declined mock only: exercise the waking / error / empty / declined states
import { createMockTransport, type MockScenario } from './viavia.mock'

// ---- Contract types (viavia-v1.yaml components/schemas) -------------------------------------------------------------
export type Money = string // EUR with exactly two decimals, e.g. "12.00"
export type GuideKind = 'destination' | 'layover'
export interface City { code: string; name: string }
export interface Health { status: 'ok'; version: string }
export interface GuideSummary {
  id: number
  title: string
  place: string | null
  city_code: string | null
  kind: GuideKind
  duration_minutes: number | null
  min_layover_minutes: number | null
  categories: string[]
  price_eur: Money
  rating_avg: number | null
  review_count: number
  cover_url: string
  creator: { username: string }
  /** Only present when the request carried a valid token. */
  purchased?: boolean
  available: boolean
  updated_at: string
}
export interface GuideDetail extends GuideSummary { description: string }
export interface ListingList { city: City | null; listings: GuideSummary[] }
export interface Me { username: string; wallet_balance_eur: Money }
export interface WalletBalance { wallet_balance_eur: Money }
export interface Purchase { id: number; listing_id: number; price_eur: Money; channel: 'web' | 'skystop'; purchased_at: string; guide: GuideSummary }
export interface PurchaseResult { purchase: Purchase; wallet_balance_eur: Money }
export interface PurchaseList { purchases: Purchase[] }
export interface TokenResponse { access_token: string; token_type: 'Bearer'; expires_in: number; scope: string; username: string }
export interface ApiErrorBody { error: { code: string; message: string; details: Record<string, unknown> } }

/** Error codes from the contract, plus the client's own: timeout, network, bad_response, http_error. */
export type ViaViaErrorCode =
  | 'invalid_param' | 'unauthorized' | 'not_found' | 'listing_unavailable' | 'invalid_amount' | 'missing_idempotency_key'
  | 'idempotency_key_mismatch' | 'insufficient_funds' | 'own_listing' | 'already_purchased' | 'not_owner'
  | 'invalid_request' | 'invalid_grant' | 'rate_limited' | 'internal_error'
  | 'timeout' | 'network' | 'bad_response' | 'http_error'

export const OPERATIONS = ['getHealth', 'listListings', 'getListing', 'getMe', 'topUpWallet', 'createPurchase', 'listMyPurchases', 'getPurchasePdf', 'exchangeToken', 'revokeToken'] as const
export type Operation = (typeof OPERATIONS)[number]
export type Source = 'live' | 'mock'

export class ViaViaError extends Error {
  readonly code: ViaViaErrorCode | (string & {})
  readonly status: number
  readonly details: Record<string, unknown>
  readonly retryAfterSec?: number
  constructor(code: string, message: string, status = 0, details: Record<string, unknown> = {}, retryAfterSec?: number) {
    super(message); this.name = 'ViaViaError'; this.code = code; this.status = status; this.details = details; this.retryAfterSec = retryAfterSec
  }
  /** Worth retrying later (ViaVia asleep, unreachable or overloaded), as opposed to a wrong request. */
  get transient() { return ['timeout', 'network', 'rate_limited', 'internal_error'].includes(this.code) || this.status >= 500 }
}

export interface Result<T> { data: T; source: Source; status: number; headers: Headers }
export type Transport = (url: string, init: RequestInit) => Promise<Response>

// ---- Configuration ------------------------------------------------------------------------------------------------
export const VIAVIA_DEFAULT_BASE = 'https://viavia.onrender.com/api/v1'
/** Live on viavia.onrender.com and checked from SkyStop (ViaVia reports 14 and 17 Dec 2026; docs/VALIDATION.md;
 *  `node tests/contract/viavia-live.mjs`). Add an operation here when ViaVia reports it live and it has been tested end
 *  to end. Wallet top-ups, purchases, owned guides and the PDF are built (Milestone 4) and deployed on Render (401
 *  without a token, 17 Dec 2026), but not yet tested with a real account and real wallet: until they are, they stay
 *  sample and the screens hide them for a real account. */
export const LIVE_BY_DEFAULT: readonly Operation[] = ['getHealth', 'exchangeToken', 'revokeToken', 'listListings', 'getListing', 'getMe', 'topUpWallet', 'createPurchase', 'listMyPurchases', 'getPurchasePdf']
/** An account operation can be used with the stored token only when it goes to the system that issued the token. */
export const usableWithAccount = (client: { sourceOf: (op: Operation) => Source }, op: Operation) => client.sourceOf(op) === client.sourceOf('exchangeToken')
export interface ViaViaConfig { baseUrl: string; connectUrl: string; live: ReadonlySet<Operation>; scenario: MockScenario }
/** OAuth client id registered at ViaVia (SPEC 3.8 `ApiClient`). */
export const VIAVIA_CLIENT_ID = 'skystop'

/** Reads the build env and the page's query string. Exported for tests. */
export function resolveConfig(env: Record<string, string | undefined>, search = ''): ViaViaConfig {
  const q = new URLSearchParams(search)
  const baseUrl = (env.VITE_VIAVIA_BASE_URL || VIAVIA_DEFAULT_BASE).replace(/\/+$/, '')
  const split = (v: string) => v.split(',').map((s) => s.trim()).filter(Boolean)
  const list = q.get('viavia_live') !== null ? split(q.get('viavia_live')!) : env.VITE_VIAVIA_LIVE ? split(env.VITE_VIAVIA_LIVE) : [...LIVE_BY_DEFAULT]
  let live = new Set<Operation>(list.includes('*') ? OPERATIONS : OPERATIONS.filter((o) => list.includes(o)))
  if (env.VITE_VIAVIA_MOCK === '1' || env.VITE_VIAVIA_MOCK === 'true') live = new Set()
  if (q.get('viavia') === 'mock') live = new Set()
  if (q.get('viavia') === 'live') live = new Set(OPERATIONS)
  const s = q.get('viavia_scenario')
  const scenario: MockScenario = s === 'cold' || s === 'down' || s === 'empty' || s === 'error' || s === 'slow' || s === 'declined' ? s : 'normal'
  const connectUrl = env.VITE_VIAVIA_CONNECT_URL || `${new URL(baseUrl).origin}/connect`
  return { baseUrl, connectUrl, live, scenario }
}

// ---- Client -------------------------------------------------------------------------------------------------------
export const TIMEOUT_MS = 15_000
interface Req {
  method?: 'GET' | 'POST'
  query?: Record<string, string | number | undefined>
  json?: unknown
  form?: Record<string, string>
  /** Bearer token of the connected ViaVia account. A 401 on a request with a token calls the unauthorized handler. */
  token?: string
  headers?: Record<string, string>
  timeoutMs?: number
  signal?: AbortSignal
  /** The answer is a file (the PDF), not JSON. Errors are still JSON. */
  binary?: boolean
}

const isErrorBody = (b: unknown): b is ApiErrorBody => {
  const e = (b as ApiErrorBody | null)?.error
  return !!e && typeof e.code === 'string' && typeof e.message === 'string'
}

export interface ClientOptions { config: ViaViaConfig; liveFetch?: Transport; mockFetch?: Transport }

export function createViaViaClient({ config, liveFetch = (u, i) => fetch(u, i), mockFetch = createMockTransport(config.scenario) }: ClientOptions) {
  const sourceOf = (op: Operation): Source => (config.live.has(op) ? 'live' : 'mock')
  let onUnauthorized: (() => void) | null = null

  async function request<T>(op: Operation, path: string, r: Req = {}): Promise<Result<T>> {
    const source = sourceOf(op)
    const url = new URL(config.baseUrl + path)
    for (const [k, v] of Object.entries(r.query ?? {})) if (v !== undefined) url.searchParams.set(k, String(v))
    const headers: Record<string, string> = { Accept: 'application/json', ...r.headers }
    if (r.token) headers.Authorization = `Bearer ${r.token}`
    let body: string | undefined
    if (r.json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(r.json) }
    if (r.form) { headers['Content-Type'] = 'application/x-www-form-urlencoded'; body = new URLSearchParams(r.form).toString() }

    // Timeout, combined with the caller's signal (e.g. the screen was left).
    const ctrl = new AbortController()
    let timedOut = false
    const timer = setTimeout(() => { timedOut = true; ctrl.abort() }, r.timeoutMs ?? TIMEOUT_MS)
    const onAbort = () => ctrl.abort()
    r.signal?.addEventListener('abort', onAbort)
    let res: Response
    try {
      res = await (source === 'live' ? liveFetch : mockFetch)(url.toString(), { method: r.method ?? 'GET', headers, body, signal: ctrl.signal })
    } catch (e) {
      if (timedOut) throw new ViaViaError('timeout', 'ViaVia took too long to answer.')
      if (r.signal?.aborted) throw e // cancelled by the caller: not an error to show
      throw new ViaViaError('network', 'ViaVia could not be reached.')
    } finally {
      clearTimeout(timer); r.signal?.removeEventListener('abort', onAbort)
    }

    if (res.ok && r.binary) {
      const blob = await res.blob().catch(() => null)
      if (!blob?.size) throw new ViaViaError('bad_response', 'ViaVia sent an empty file.', res.status)
      return { data: blob as T, source, status: res.status, headers: res.headers }
    }
    const text = await res.text().catch(() => '')
    let parsed: unknown = undefined
    if (text) { try { parsed = JSON.parse(text) } catch { /* not JSON */ } }
    if (!res.ok) {
      const ra = Number(res.headers.get('Retry-After'))
      // Only a 401 from the system that issued the token ends the link (a sample endpoint never knows a real token).
      if (res.status === 401 && r.token && source === sourceOf('exchangeToken')) onUnauthorized?.()
      if (isErrorBody(parsed)) throw new ViaViaError(parsed.error.code, parsed.error.message, res.status, parsed.error.details ?? {}, Number.isFinite(ra) && ra > 0 ? ra : undefined)
      throw new ViaViaError('http_error', `ViaVia answered ${res.status}.`, res.status)
    }
    if (res.status !== 204 && parsed === undefined) throw new ViaViaError('bad_response', 'ViaVia sent a response SkyStop could not read.', res.status)
    return { data: parsed as T, source, status: res.status, headers: res.headers }
  }

  /** Light shape checks on what the screens rely on (the full schema check lives in the contract tests). */
  const expect = <T>(r: Result<T>, ok: (d: T) => boolean): Result<T> => {
    if (!ok(r.data)) throw new ViaViaError('bad_response', 'ViaVia sent a response SkyStop could not read.', r.status)
    return r
  }

  return {
    config,
    sourceOf,
    /** Called when ViaVia rejects the stored token (401): the account link is broken and must be made again. */
    setUnauthorizedHandler(f: (() => void) | null) { onUnauthorized = f },
    health: (o: { timeoutMs?: number; signal?: AbortSignal } = {}) =>
      request<Health>('getHealth', '/health', o).then((r) => expect(r, (d) => d?.status === 'ok')),
    /** Guides for the city of `airport`. For `layover`, `maxMinutes` is required (time in the city, 1–1440). */
    listListings: (p: { airport: string; kind: GuideKind; maxMinutes?: number }, o: { signal?: AbortSignal } = {}) => {
      if (p.kind === 'layover' && !(Number.isInteger(p.maxMinutes) && p.maxMinutes! >= 1)) throw new ViaViaError('invalid_param', 'max_minutes is required for layover guides.', 0, { param: 'max_minutes' })
      const max_minutes = p.kind === 'layover' ? Math.min(1440, p.maxMinutes!) : undefined
      return request<ListingList>('listListings', '/listings', { query: { airport: p.airport.toUpperCase(), kind: p.kind, max_minutes }, ...o })
        .then((r) => expect(r, (d) => Array.isArray(d?.listings) && 'city' in d))
    },
    /** One guide with its description. `airport` lets ViaVia compute `min_layover_minutes`. */
    getListing: (id: number, p: { airport?: string; token?: string } = {}, o: { signal?: AbortSignal } = {}) =>
      request<GuideDetail>('getListing', `/listings/${encodeURIComponent(String(id))}`, { query: { airport: p.airport }, token: p.token, ...o })
        .then((r) => expect(r, (d) => typeof d?.id === 'number' && typeof d.description === 'string')),
    /** The connected user and wallet balance. */
    getMe: (token: string, o: { signal?: AbortSignal } = {}) =>
      request<Me>('getMe', '/me', { token, ...o }).then((r) => expect(r, (d) => typeof d?.username === 'string' && typeof d.wallet_balance_eur === 'string')),
    /** OAuth 2.0 authorization code + PKCE exchange (form-encoded, RFC 6749 4.1.3 / RFC 7636). */
    exchangeToken: (p: { code: string; redirectUri: string; codeVerifier: string }, o: { timeoutMs?: number; signal?: AbortSignal } = {}) =>
      request<TokenResponse>('exchangeToken', '/oauth/token', {
        method: 'POST', form: { grant_type: 'authorization_code', code: p.code, redirect_uri: p.redirectUri, client_id: VIAVIA_CLIENT_ID, code_verifier: p.codeVerifier }, ...o,
      }).then((r) => expect(r, (d) => typeof d?.access_token === 'string' && d.token_type === 'Bearer' && typeof d.username === 'string' && Number.isFinite(d.expires_in))),
    /** Adds money to the (simulated) wallet. `amountEur` as ViaVia wants it: text with two decimals, e.g. "25.00". */
    topUpWallet: (token: string, amountEur: string, o: { signal?: AbortSignal } = {}) => {
      if (!/^\d{1,6}\.\d{2}$/.test(amountEur)) throw new ViaViaError('invalid_amount', 'Amount must have two decimals, e.g. 25.00.', 0)
      return request<WalletBalance>('topUpWallet', '/me/wallet/top-ups', { method: 'POST', token, json: { amount_eur: amountEur }, ...o })
        .then((r) => expect(r, (d) => typeof d?.wallet_balance_eur === 'string'))
    },
    /** Buys a guide. `idempotencyKey`: one per purchase attempt, reused on retries, so a retry never charges twice.
     *  `replayed`: ViaVia answered from an earlier request with the same key (nothing charged this time). */
    createPurchase: (token: string, listingId: number, idempotencyKey: string, o: { signal?: AbortSignal } = {}) =>
      request<PurchaseResult>('createPurchase', '/purchases', { method: 'POST', token, json: { listing_id: listingId }, headers: { 'Idempotency-Key': idempotencyKey }, timeoutMs: 20_000, ...o })
        .then((r) => expect(r, (d) => typeof d?.purchase?.id === 'number' && typeof d.wallet_balance_eur === 'string'))
        .then((r) => ({ ...r, replayed: r.headers.get('Idempotent-Replayed') === 'true' })),
    /** Every guide the user owns (bought on ViaVia or through SkyStop), newest first. */
    listMyPurchases: (token: string, o: { signal?: AbortSignal } = {}) =>
      request<PurchaseList>('listMyPurchases', '/me/purchases', { token, ...o }).then((r) => expect(r, (d) => Array.isArray(d?.purchases))),
    /** The PDF of an owned guide, as a file. ViaVia answers 200 application/pdf (agreed 17 Dec 2026). */
    getPurchasePdf: (token: string, purchaseId: number, o: { signal?: AbortSignal } = {}) =>
      request<Blob>('getPurchasePdf', `/purchases/${encodeURIComponent(String(purchaseId))}/pdf`, { token, binary: true, headers: { Accept: 'application/pdf' }, timeoutMs: 30_000, ...o })
        .then((r) => ({ ...r, filename: filenameOf(r.headers.get('Content-Disposition')) ?? `viavia-guide-${purchaseId}.pdf` })),
    /** Disconnect: revokes the token. Always 204 at ViaVia, also for a token that was already invalid. */
    revokeToken: (token: string, o: { timeoutMs?: number } = {}) =>
      request<void>('revokeToken', '/oauth/revoke', { method: 'POST', token, ...o }),
  }
}
export type ViaViaClient = ReturnType<typeof createViaViaClient>

/** `inline; filename="x.pdf"` → x.pdf (also RFC 5987 filename*=UTF-8''…). Exported for tests. */
export function filenameOf(cd: string | null): string | null {
  if (!cd) return null
  const star = cd.match(/filename\*\s*=\s*UTF-8''([^;]+)/i)
  if (star) { try { return decodeURIComponent(star[1].trim()) } catch { /* fall through */ } }
  const plain = cd.match(/filename\s*=\s*"?([^";]+)"?/i)
  return plain ? plain[1].trim() : null
}

// ---- Waking ViaVia (Render free tier sleeps; the first request can take ~50 s) -----------------------------------------
export type WakeStatus = 'idle' | 'checking' | 'waking' | 'up' | 'down'
export interface WakeOptions { firstTimeoutMs?: number; retryTimeoutMs?: number; deadlineMs?: number; pauseMs?: number }

/** Calls /health once with a short timeout; if that fails, reports "waking" and keeps trying until the deadline. */
export function createWaker(client: Pick<ViaViaClient, 'health'>, o: WakeOptions = {}) {
  const { firstTimeoutMs = 5_000, retryTimeoutMs = 20_000, deadlineMs = 75_000, pauseMs = 3_000 } = o
  let status: WakeStatus = 'idle'
  let inflight: Promise<boolean> | null = null
  const subs = new Set<(s: WakeStatus) => void>()
  const set = (s: WakeStatus) => { status = s; subs.forEach((f) => f(s)) }
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

  async function run(): Promise<boolean> {
    const start = Date.now()
    set('checking')
    try { await client.health({ timeoutMs: firstTimeoutMs }); set('up'); return true } catch { /* maybe asleep */ }
    set('waking')
    while (Date.now() - start < deadlineMs) {
      const left = deadlineMs - (Date.now() - start)
      const t0 = Date.now()
      try { await client.health({ timeoutMs: Math.min(retryTimeoutMs, left) }); set('up'); return true } catch { /* keep trying */ }
      // A fast failure (network error, 5xx) waits before trying again; a timeout already waited.
      const spent = Date.now() - t0
      if (spent < pauseMs && Date.now() - start + pauseMs < deadlineMs) await sleep(pauseMs - spent)
      else if (spent < pauseMs) break
    }
    set('down'); return false
  }

  return {
    get status() { return status },
    subscribe(f: (s: WakeStatus) => void) { subs.add(f); return () => { subs.delete(f) } },
    /** Resolves true once ViaVia answers /health. Shared by all callers; after "down", a new call tries again. */
    ensureAwake(): Promise<boolean> {
      if (status === 'up') return Promise.resolve(true)
      if (!inflight) inflight = run().finally(() => { inflight = null })
      return inflight
    },
    /** Forget "up" (e.g. after a request failed with a network error) so the next call checks again. */
    reset() { if (!inflight) set('idle') },
  }
}

// ---- App instance -------------------------------------------------------------------------------------------------
const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {}
/** The ?viavia= and ?viavia_scenario= overrides, kept for this tab so they survive the OAuth redirect. */
function overrideSearch(): string {
  if (typeof location === 'undefined') return ''
  const KEY = 'skystop.viavia.overrides.v1'
  const q = new URLSearchParams(location.search)
  const keep = new URLSearchParams()
  for (const k of ['viavia', 'viavia_live', 'viavia_scenario']) { const v = q.get(k); if (v) keep.set(k, v) }
  try {
    if ([...keep.keys()].length) sessionStorage.setItem(KEY, keep.toString())
    else return sessionStorage.getItem(KEY) ?? ''
  } catch { /* storage blocked: this page load only */ }
  return keep.toString()
}
export const viaviaConfig = resolveConfig(env, overrideSearch())
export const viavia = createViaViaClient({ config: viaviaConfig })
// Sample data answers at once, so its waking states only need a short deadline (the "down" scenario ends quickly).
export const viaviaWaker = createWaker(viavia, viaviaConfig.live.has('getHealth') ? {} : { firstTimeoutMs: 3_000, retryTimeoutMs: 5_000, deadlineMs: 12_000, pauseMs: 1_000 })
/** True when at least one operation is served from the labelled sample data. */
export const viaviaUsesSampleData = (op: Operation) => viavia.sourceOf(op) === 'mock'
