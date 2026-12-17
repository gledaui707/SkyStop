// Buying a ViaVia guide and topping up the wallet (Milestone 4; ViaVia SPEC I-09 – I-11, viavia-v1.yaml).
// Pure logic, no React: the guide sheet and Profile use it, and purchase.test.ts covers every answer ViaVia can give.
import { ViaViaError, type Money, type Purchase, type ViaViaClient } from '../../api/viavia'

// ---- Idempotency keys ---------------------------------------------------------------------------------------------
// One key per purchase attempt of a guide, kept (in sessionStorage) until ViaVia gives a definite answer. A timeout,
// a dropped connection or a 5xx leaves the outcome unknown, so the retry reuses the key and ViaVia never charges twice.
type KV = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
const KEY_PREFIX = 'skystop.viavia.purchase-key.'
export function createKeyStore(store: KV, uuid: () => string = () => crypto.randomUUID()) {
  return {
    keyFor(listingId: number): string {
      const k = KEY_PREFIX + listingId
      let v: string | null = null
      try { v = store.getItem(k) } catch { /* storage blocked */ }
      if (v) return v
      v = uuid()
      try { store.setItem(k, v) } catch { /* this page only */ }
      return v
    },
    done(listingId: number) { try { store.removeItem(KEY_PREFIX + listingId) } catch { /* ignore */ } },
  }
}
export type KeyStore = ReturnType<typeof createKeyStore>

// ---- Buying -------------------------------------------------------------------------------------------------------
export type BuyOutcome =
  | { kind: 'bought'; purchase: Purchase; balance: Money; replayed: boolean }
  | { kind: 'owned'; purchaseId: number | null }
  | { kind: 'short'; shortfall: Money; price: Money | null; balance: Money | null }
  | { kind: 'unavailable' }
  | { kind: 'own' }
  | { kind: 'not_found' }
  | { kind: 'ended' }
  /** Outcome unknown (timeout, network, 5xx, busy): try again; the same key is reused. */
  | { kind: 'retry'; message: string; retryAfterSec?: number }
  | { kind: 'failed'; message: string }

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null)

export async function buyGuide(client: Pick<ViaViaClient, 'createPurchase'>, keys: KeyStore, token: string, listingId: number): Promise<BuyOutcome> {
  const key = keys.keyFor(listingId)
  try {
    const r = await client.createPurchase(token, listingId, key)
    keys.done(listingId)
    return { kind: 'bought', purchase: r.data.purchase, balance: r.data.wallet_balance_eur, replayed: r.replayed }
  } catch (e) {
    if (!(e instanceof ViaViaError)) throw e
    const unknownOutcome = e.transient || e.code === 'timeout' || e.code === 'network' || e.code === 'bad_response'
    if (!unknownOutcome) keys.done(listingId) // a definite "no": the next attempt is a new purchase with a new key
    switch (e.code) {
      case 'already_purchased': return { kind: 'owned', purchaseId: typeof e.details.purchase_id === 'number' ? e.details.purchase_id : null }
      case 'insufficient_funds': return { kind: 'short', shortfall: str(e.details.shortfall_eur) ?? '0.01', price: str(e.details.price_eur), balance: str(e.details.wallet_balance_eur) }
      case 'listing_unavailable': return { kind: 'unavailable' }
      case 'own_listing': return { kind: 'own' }
      case 'not_found': return { kind: 'not_found' }
      case 'unauthorized': return { kind: 'ended' }
      case 'rate_limited': return { kind: 'retry', message: 'ViaVia is busy.', retryAfterSec: e.retryAfterSec }
      case 'idempotency_key_mismatch': return { kind: 'failed', message: 'The purchase did not go through. Nothing was charged. Try again.' }
    }
    if (unknownOutcome) return { kind: 'retry', message: 'ViaVia did not confirm the purchase. Try again: you will not be charged twice.' }
    return { kind: 'failed', message: 'The purchase did not go through. Try again later.' }
  }
}

// ---- Wallet -------------------------------------------------------------------------------------------------------
export const TOP_UP_MAX = '500.00'
const cents = (m: Money) => Math.round(Number(m) * 100)
const money = (c: number) => (c / 100).toFixed(2)

/** Top-up choices for a shortfall: the shortfall rounded up to whole euros, then 10, 25 and 50 above it. */
export function topUpChips(shortfall: Money): Money[] {
  const first = Math.max(100, Math.ceil(cents(shortfall) / 100) * 100)
  return [first, ...[1000, 2500, 5000].filter((c) => c > first)].filter((c) => c <= cents(TOP_UP_MAX)).slice(0, 3).map(money)
}
export const TOP_UP_DEFAULTS: Money[] = ['10.00', '25.00', '50.00']

/** What a traveller typed → ViaVia's format ("25.00"), or null. Accepts 25, 25.5, 25,50 and €25. */
export function parseAmount(input: string): Money | null {
  const t = input.trim().replace(/^€\s*/, '').replace(',', '.')
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(t)) return null
  const c = Math.round(Number(t) * 100)
  return c >= 1 && c <= cents(TOP_UP_MAX) ? money(c) : null
}

export async function topUp(client: Pick<ViaViaClient, 'topUpWallet'>, token: string, amount: Money): Promise<{ ok: true; balance: Money } | { ok: false; ended?: boolean; message: string }> {
  try { return { ok: true, balance: (await client.topUpWallet(token, amount)).data.wallet_balance_eur } } catch (e) {
    const code = e instanceof ViaViaError ? e.code : ''
    if (code === 'unauthorized') return { ok: false, ended: true, message: 'Your ViaVia connection has ended. Connect again.' }
    if (code === 'invalid_amount') return { ok: false, message: `Top up between €0.01 and €${TOP_UP_MAX}.` }
    return { ok: false, message: 'The top-up did not go through. Check your balance and try again.' }
  }
}

// ---- Opening the PDF ----------------------------------------------------------------------------------------------
/** Opens the PDF in a tab that was opened at the tap (so pop-up blockers allow it), or downloads it if there is none. */
export function showPdf(blob: Blob, filename: string, tab: Window | null) {
  const url = URL.createObjectURL(blob.type === 'application/pdf' ? blob : new Blob([blob], { type: 'application/pdf' }))
  if (tab && !tab.closed) tab.location.href = url
  else {
    const a = document.createElement('a')
    a.href = url; a.download = filename; a.rel = 'noopener'
    document.body.appendChild(a); a.click(); a.remove()
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
