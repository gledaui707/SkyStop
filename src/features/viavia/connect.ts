// Linking a ViaVia account (plan piece F; ViaVia SPEC I-07, I-08; viavia-v1.yaml, OAuth 2.0 authorization code + PKCE).
//
// 1. startConnect(): makes a PKCE verifier (RFC 7636, S256) and a random `state`, keeps them in sessionStorage (this tab
//    only), and sends the whole tab to ViaVia's /connect consent page.
// 2. ViaVia redirects back to /connect/viavia/callback?code=…&state=… (or ?error=access_denied).
// 3. completeConnect(): checks `state` against the stored one (else nothing is exchanged), exchanges code + verifier at
//    POST /oauth/token, and stores token + username in localStorage. The token is never shown, logged or sent elsewhere.
// 4. disconnect(): POST /oauth/revoke, then forgets the token (also when ViaVia cannot be reached).
// Any 401 on a request that carried the token marks the link as ended, and the app asks to "Connect again".
//
// Until ViaVia's /connect and /oauth/token are live, the sample account in viavia.mock.ts stands in for ViaVia's side
// (approves at once, no ViaVia password page). Everything on SkyStop's side runs exactly as it will live.
import { useSyncExternalStore } from 'react'
import { VIAVIA_CLIENT_ID, ViaViaError, viavia, type ViaViaClient } from '../../api/viavia'
import { mockAuthorize } from '../../api/viavia.mock'
import type { Route } from '../../store'

export const CALLBACK_PATH = '/connect/viavia/callback'
export const PENDING_TTL_MS = 10 * 60_000
const PENDING_KEY = 'skystop.viavia.pkce.v1'
const CONNECTION_KEY = 'skystop.viavia.connection.v1'

export type Connection =
  | { status: 'none' }
  | { status: 'connected'; token: string; username: string; expiresAt: number; connectedAt: number }
  /** ViaVia no longer accepts the token (401, expired or revoked elsewhere): show "Connect again". */
  | { status: 'ended'; username: string | null }

export interface Pending<R = unknown> { state: string; verifier: string; redirectUri: string; returnTo: R | null; createdAt: number }

export type CallbackResult<R = unknown> =
  | { ok: true; username: string; returnTo: R | null }
  | { ok: false; reason: 'declined' | 'state_mismatch' | 'expired' | 'invalid_grant' | 'unreachable' | 'failed'; returnTo: R | null }

// ---- PKCE ---------------------------------------------------------------------------------------------------------
export const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
/** 64 characters from the unreserved set (RFC 7636 4.1 allows 43–128). */
export const makeVerifier = () => b64url(crypto.getRandomValues(new Uint8Array(48)))
export const makeState = () => b64url(crypto.getRandomValues(new Uint8Array(24)))
export const challengeFor = async (verifier: string) => b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))

export const redirectUriFor = (origin: string) => `${origin.replace(/\/+$/, '')}${CALLBACK_PATH}`
export function authorizeUrl(connectUrl: string, p: { redirectUri: string; state: string; challenge: string }) {
  const u = new URL(connectUrl)
  u.searchParams.set('client_id', VIAVIA_CLIENT_ID)
  u.searchParams.set('redirect_uri', p.redirectUri)
  u.searchParams.set('response_type', 'code')
  u.searchParams.set('code_challenge', p.challenge)
  u.searchParams.set('code_challenge_method', 'S256')
  u.searchParams.set('state', p.state)
  return u.toString()
}

// ---- Factory (tests pass their own storage, navigation and clock) --------------------------------------------------
export interface ConnectDeps {
  client: ViaViaClient
  /** sessionStorage: the verifier never outlives the tab. */
  session: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
  /** localStorage: the connection, for this browser. */
  local: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
  origin: () => string
  navigate: (url: string) => void
  now?: () => number
  /** The sample account's consent step, used while /oauth/token is in mock mode. */
  authorizeMock?: (url: string) => string
}

export function createConnect<R = unknown>(d: ConnectDeps) {
  const now = d.now ?? (() => Date.now())
  const listeners = new Set<() => void>()
  let raw: string | null | undefined
  let snap: Connection = { status: 'none' }

  const read = (): Connection => {
    let r: string | null = null
    try { r = d.local.getItem(CONNECTION_KEY) } catch { /* storage blocked */ }
    if (r === raw) return snap
    raw = r
    try {
      const v = r ? JSON.parse(r) as Connection : null
      snap = v && (v.status === 'connected' ? typeof v.token === 'string' && typeof v.username === 'string' : v.status === 'ended') ? v : { status: 'none' }
    } catch { snap = { status: 'none' } }
    return snap
  }
  const write = (c: Connection) => {
    try { if (c.status === 'none') d.local.removeItem(CONNECTION_KEY); else d.local.setItem(CONNECTION_KEY, JSON.stringify(c)) } catch { /* storage blocked */ }
    listeners.forEach((f) => f())
  }

  /** The current link. A token past its 30-day lifetime counts as ended. */
  const get = (): Connection => {
    const c = read()
    if (c.status === 'connected' && c.expiresAt <= now()) return { status: 'ended', username: c.username }
    return c
  }
  const token = () => { const c = get(); return c.status === 'connected' ? c.token : null }

  /** Called on any 401 to a request that carried the token. */
  const markEnded = () => { const c = read(); if (c.status === 'connected') write({ status: 'ended', username: c.username }) }

  let inflight: { key: string; promise: Promise<CallbackResult<R>> } | null = null

  return {
    get,
    token,
    markEnded,
    subscribe(f: () => void) { listeners.add(f); return () => { listeners.delete(f) } },
    /** For the storage event: another tab connected or disconnected. */
    changed() { listeners.forEach((f) => f()) },

    /** Sends the tab to ViaVia's consent page. `returnTo` is where the app goes once connected. */
    async start(returnTo: R | null = null) {
      const pending: Pending<R> = { state: makeState(), verifier: makeVerifier(), redirectUri: redirectUriFor(d.origin()), returnTo, createdAt: now() }
      d.session.setItem(PENDING_KEY, JSON.stringify(pending))
      const url = authorizeUrl(d.client.config.connectUrl, { redirectUri: pending.redirectUri, state: pending.state, challenge: await challengeFor(pending.verifier) })
      d.navigate(d.client.sourceOf('exchangeToken') === 'mock' && d.authorizeMock ? d.authorizeMock(url) : url)
    },

    /** Handles the callback's query string once (repeat calls with the same query share the first result). */
    complete(search: string): Promise<CallbackResult<R>> {
      if (inflight?.key === search) return inflight.promise
      const promise = (async (): Promise<CallbackResult<R>> => {
        const q = new URLSearchParams(search)
        let pending: Pending<R> | null = null
        try { pending = JSON.parse(d.session.getItem(PENDING_KEY) || 'null') } catch { /* corrupt */ }
        d.session.removeItem(PENDING_KEY) // one attempt per verifier
        const returnTo = pending?.returnTo ?? null
        // `state` must be the one this tab sent, or the code is not exchanged (CSRF / login mix-up).
        if (!pending || !q.get('state') || q.get('state') !== pending.state) return { ok: false, reason: 'state_mismatch', returnTo }
        if (q.get('error')) return { ok: false, reason: q.get('error') === 'access_denied' ? 'declined' : 'failed', returnTo }
        if (now() - pending.createdAt > PENDING_TTL_MS) return { ok: false, reason: 'expired', returnTo }
        const code = q.get('code')
        if (!code) return { ok: false, reason: 'failed', returnTo }
        try {
          const { data } = await d.client.exchangeToken({ code, redirectUri: pending.redirectUri, codeVerifier: pending.verifier })
          write({ status: 'connected', token: data.access_token, username: data.username, expiresAt: now() + data.expires_in * 1000, connectedAt: now() })
          return { ok: true, username: data.username, returnTo }
        } catch (e) {
          const code = e instanceof ViaViaError ? e.code : ''
          return { ok: false, reason: code === 'invalid_grant' ? 'invalid_grant' : e instanceof ViaViaError && e.transient ? 'unreachable' : 'failed', returnTo }
        }
      })()
      inflight = { key: search, promise }
      return promise
    },

    /** Revokes the token at ViaVia, then forgets it here whatever ViaVia answered. Resolves to whether ViaVia confirmed. */
    async disconnect(): Promise<boolean> {
      const t = read().status === 'connected' ? (read() as { token: string }).token : null
      write({ status: 'none' })
      if (!t) return true
      try { await d.client.revokeToken(t, { timeoutMs: 8_000 }); return true } catch { return false }
    },
  }
}
export type ConnectApi<R = unknown> = ReturnType<typeof createConnect<R>>

/** Whether this page load is ViaVia's redirect back to SkyStop. */
export const isCallbackPath = (pathname: string) => pathname.replace(/\/+$/, '') === CALLBACK_PATH

export const connectMessage: Record<Extract<CallbackResult, { ok: false }>['reason'], string> = {
  declined: 'You did not allow SkyStop to use your ViaVia account. Nothing was connected.',
  state_mismatch: 'This ViaVia sign-in did not start in this tab, so SkyStop did not use it. Start again from here.',
  expired: 'The ViaVia sign-in took too long and expired. Start again.',
  invalid_grant: 'ViaVia did not accept the sign-in (it was already used or has expired). Start again.',
  unreachable: 'ViaVia did not answer. Check your connection and start again.',
  failed: 'Connecting to ViaVia did not work. Start again.',
}

// ---- App instance -------------------------------------------------------------------------------------------------
const memory = (): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> => { const m = new Map<string, string>(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v) }, removeItem: (k) => { m.delete(k) } } }
const safe = (s: () => Storage) => { try { const x = s(); x.getItem('x'); return x } catch { return memory() } }

export const viaviaConnect = createConnect<Route>({
  client: viavia,
  session: typeof sessionStorage === 'undefined' ? memory() : safe(() => sessionStorage),
  local: typeof localStorage === 'undefined' ? memory() : safe(() => localStorage),
  origin: () => window.location.origin,
  // The desktop preview shows the app in a same-origin frame: the whole tab goes to ViaVia, never the frame.
  navigate: (url) => { try { (window.top ?? window).location.assign(url) } catch { window.location.assign(url) } },
  authorizeMock: (url) => mockAuthorize(url, { scenario: viavia.config.scenario }),
})
viavia.setUnauthorizedHandler(viaviaConnect.markEnded)
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => { if (e.key === CONNECTION_KEY || e.key === null) viaviaConnect.changed() })

export function useViaViaConnection(): Connection {
  return useSyncExternalStore(viaviaConnect.subscribe, viaviaConnect.get, viaviaConnect.get)
}
