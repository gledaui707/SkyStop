// The connected user's ViaVia wallet balance, shared by Profile and the guide sheet so both always show the same
// number. Read from GET /me (never cached across visits: purchases on the ViaVia website change it too); updated in
// place after a purchase or a top-up, from the balance ViaVia returns.
import { useEffect, useSyncExternalStore } from 'react'
import { ViaViaError, viavia, viaviaWaker, type Money } from '../../api/viavia'

export interface WalletState { token: string | null; status: 'idle' | 'loading' | 'ready' | 'error'; balance: Money | null; error?: ViaViaError }
let state: WalletState = { token: null, status: 'idle', balance: null }
const subs = new Set<() => void>()
const set = (s: WalletState) => { state = s; subs.forEach((f) => f()) }

export const walletStore = {
  get: () => state,
  subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f) } },
  /** The balance ViaVia just returned (after a purchase or top-up). */
  setBalance(token: string, balance: Money) { set({ token, status: 'ready', balance }) },
  async refresh(token: string) {
    set({ token, status: 'loading', balance: state.token === token ? state.balance : null })
    try {
      if (viavia.sourceOf('getMe') === 'live' && !(await viaviaWaker.ensureAwake())) throw new ViaViaError('network', 'ViaVia could not be reached.')
      const r = await viavia.getMe(token)
      if (state.token === token) set({ token, status: 'ready', balance: r.data.wallet_balance_eur })
    } catch (e) {
      if (state.token === token) set({ token, status: 'error', balance: null, error: e instanceof ViaViaError ? e : new ViaViaError('network', 'ViaVia could not be reached.') })
    }
  },
}

/** The wallet for `token` (null: not connected). Fetched once per mount of the first screen that asks. */
export function useWallet(token: string | null, { enabled = true }: { enabled?: boolean } = {}): WalletState & { retry: () => void } {
  const s = useSyncExternalStore(walletStore.subscribe, walletStore.get, walletStore.get)
  useEffect(() => {
    if (token && enabled && (s.token !== token || s.status === 'idle' || s.status === 'error')) void walletStore.refresh(token)
    // Refresh when the token changes or a screen opens; not on every state change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, enabled])
  const mine: WalletState = token && enabled && s.token === token ? s : { token, status: token && enabled ? 'loading' : 'idle', balance: null }
  return { ...mine, retry: () => { if (token) void walletStore.refresh(token) } }
}
