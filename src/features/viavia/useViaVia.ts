// React glue for the ViaVia client: one query hook that waits for ViaVia to be awake, reports loading / waking /
// ready / error, cancels when the screen goes away, and keeps successful answers for the rest of the session.
import { useEffect, useState } from 'react'
import { ViaViaError, viavia, viaviaWaker, type Operation, type Result, type Source, type WakeStatus } from '../../api/viavia'

export type QueryState<T> =
  | { status: 'loading' | 'waking'; data?: undefined; source?: undefined; error?: undefined }
  | { status: 'ready'; data: T; source: Source; error?: undefined }
  | { status: 'error'; error: ViaViaError; data?: undefined; source?: undefined }

const cache = new Map<string, { data: unknown; source: Source }>()
const pending = (): QueryState<never> => ({ status: viaviaWaker.status === 'waking' ? 'waking' : 'loading' })

/** `key` null: nothing to load (e.g. not enough time for layover guides). `keep: false` for answers that change
 *  (the wallet balance): fetched again on every mount and retry. */
export function useViaViaQuery<T>(key: string | null, run: (signal: AbortSignal) => Promise<Result<T>>, { keep = true, op }: { keep?: boolean; op?: Operation } = {}): QueryState<T> & { retry: () => void } {
  const [tick, setTick] = useState(0)
  const [state, setState] = useState<QueryState<T>>(() => {
    const hit = key && keep ? cache.get(key) : undefined
    return hit ? { status: 'ready', data: hit.data as T, source: hit.source } : pending()
  })

  useEffect(() => {
    if (!key) return
    const hit = keep ? cache.get(key) : undefined
    if (hit) { setState({ status: 'ready', data: hit.data as T, source: hit.source }); return }
    let live = true
    const ctrl = new AbortController()
    setState(pending())
    const unsub = viaviaWaker.subscribe((s) => {
      if (live) setState((p) => (p.status === 'loading' || p.status === 'waking' ? { status: s === 'waking' ? 'waking' : 'loading' } : p))
    })
    ;(async () => {
      try {
        // Sample data does not need real ViaVia awake; a live operation waits for it (Render cold start).
        if ((!op || viavia.sourceOf(op) === 'live') && !(await viaviaWaker.ensureAwake())) throw new ViaViaError('network', 'ViaVia could not be reached.')
        const r = await run(ctrl.signal)
        if (keep) cache.set(key, { data: r.data, source: r.source })
        if (live) setState({ status: 'ready', data: r.data, source: r.source })
      } catch (e) {
        if (!live || ctrl.signal.aborted) return
        const err = e instanceof ViaViaError ? e : new ViaViaError('network', 'ViaVia could not be reached.')
        if (err.code === 'network' || err.code === 'timeout') viaviaWaker.reset() // check /health again next time
        setState({ status: 'error', error: err })
      }
    })()
    return () => { live = false; ctrl.abort(); unsub() }
    // `run` is recreated every render; the key identifies the request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, tick])

  return { ...state, retry: () => setTick((t) => t + 1) }
}

/** The shared "is ViaVia awake?" status, for the waking-up notice. */
export function useWakeStatus(): WakeStatus {
  const [s, setS] = useState(viaviaWaker.status)
  useEffect(() => viaviaWaker.subscribe(setS), [])
  return s
}

/** Traveller-facing text for a ViaVia error, chosen by `error.code` (never by the message). */
export function errorText(e: ViaViaError): string {
  switch (e.code) {
    case 'unauthorized': return 'Your ViaVia connection has ended. Connect again to use your ViaVia account.'
    case 'rate_limited': return e.retryAfterSec ? `ViaVia is busy. Try again in ${e.retryAfterSec} seconds.` : 'ViaVia is busy. Try again in a moment.'
    case 'not_found': return 'This guide is no longer on ViaVia.'
    case 'listing_unavailable': return 'This guide is no longer sold on ViaVia.'
    case 'invalid_param': return 'SkyStop asked ViaVia for something it could not answer. Try again later.'
    default: return 'ViaVia is not answering right now. Your journey and plans in SkyStop still work.'
  }
}
