// ViaVia account linking on SkyStop's own screens (plan pieces F and G): the Profile section (connect, "Connected as
// @user", wallet balance, disconnect, "Connect again" after a 401) and the screen ViaVia redirects back to.
import { useEffect, useState } from 'react'
import { BookOpen, ChevronRight, Download, FileText, Link2, Plus, Unlink, Wallet } from 'lucide-react'
import { Button, EmptyState, Notice, Pill, SectionHeader, Sheet, Skeleton, Surface, cx } from '../../components/ui'
import { useApp, type Route } from '../../store'
import { viavia, viaviaUsesSampleData } from '../../api/viavia'
import { MOCK_USERNAME } from '../../api/viavia.mock'
import { connectMessage, useViaViaConnection, viaviaConnect, type CallbackResult } from './connect'
import { errorText, useViaViaQuery } from './useViaVia'
import { fmtGuideLength, fmtPrice } from './guides'
import { useWallet } from './wallet'
import { TopUpChooser, usePdfOpener } from './BuyGuide'
import { usableWithAccount, type PurchaseList } from '../../api/viavia'
import { useSavedGuides } from './savedGuides'
import { SaveGuideControls, SavedGuidesList } from './SavedGuidesUI'

/** True while ViaVia's own sign-in is simulated by the sample account. */
const sampleAccount = () => viavia.sourceOf('exchangeToken') === 'mock'

/** Starts linking; resolves only on failure (on success the tab leaves for ViaVia). */
async function startConnect(returnTo: Route | null, setError: (e: string | null) => void, setBusy: (b: boolean) => void) {
  setError(null); setBusy(true)
  try { await viaviaConnect.start(returnTo) } catch (e) {
    setBusy(false)
    setError(e instanceof Error && /does not know/.test(e.message)
      ? 'ViaVia does not accept connections from this address yet. Use skystop.vercel.app or localhost:5173.'
      : 'SkyStop could not open ViaVia. Try again.')
  }
}

export function ViaViaAccount() {
  const c = useViaViaConnection()
  const { route } = useApp()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [left, setLeft] = useState<'confirmed' | 'local' | null>(null)
  const token = c.status === 'connected' ? c.token : null
  // The balance changes (top-ups, purchases): always fetched fresh. A 401 here ends the link (handled in the client).
  // The wallet is asked only from the system that issued the token: a real account never gets a sample balance.
  const walletLive = viavia.sourceOf('getMe') === viavia.sourceOf('exchangeToken')
  const me = useWallet(token, { enabled: walletLive })
  const [topping, setTopping] = useState(false)
  const [guidesOpen, setGuidesOpen] = useState(false)
  const [savedOpen, setSavedOpen] = useState(false)
  const saved = useSavedGuides()
  useEffect(() => { if (c.status !== 'none') setLeft(null) }, [c.status])

  const disconnect = async () => {
    setBusy(true); setError(null)
    const confirmed = await viaviaConnect.disconnect()
    setBusy(false); setLeft(confirmed ? 'confirmed' : 'local')
  }
  const connect = () => void startConnect(route, setError, setBusy)

  return (
    <section aria-label="ViaVia" className="grid gap-3">
      <SectionHeader kind="label" action={sampleAccount() ? <Pill tone="warning">Sample account</Pill> : undefined}>ViaVia</SectionHeader>
      <Surface className="grid grid-cols-[minmax(0,1fr)] gap-4 p-4">
        <div className="flex items-start gap-3.5">
          <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-[0.8rem] bg-accent-tint text-accent-dark"><BookOpen size={20} /></span>
          <div className="min-w-0 flex-1">
            {c.status === 'connected' ? (<>
              <p className="text-card font-semibold [overflow-wrap:anywhere]">Connected as @{c.username}</p>
              <p className="text-sub text-muted-text">SkyStop can show your guides and buy with your ViaVia wallet.</p>
            </>) : c.status === 'ended' ? (<>
              <p className="text-card font-semibold">Connection ended</p>
              <p className="text-sub text-muted-text">ViaVia no longer accepts SkyStop's access{c.username ? ` for @${c.username}` : ''}. Connect again to buy guides with your wallet.</p>
            </>) : (<>
              <p className="text-card font-semibold">Travel guides from ViaVia</p>
              <p className="text-sub text-muted-text">Connect your ViaVia account to buy guides with your ViaVia wallet. You sign in on ViaVia; SkyStop never sees your password.</p>
            </>)}
          </div>
        </div>

        {c.status === 'connected' && !walletLive && <p className="text-cap text-muted-text">Your wallet balance shows here once ViaVia's wallet is live.</p>}
        {c.status === 'connected' && walletLive && (
          <div className="flex min-h-[3.25rem] items-center gap-3 rounded-control bg-ink-tint px-4">
            <Wallet size={18} aria-hidden="true" className="shrink-0 text-muted-text" />
            <span className="flex-1 text-sub text-muted-text">Wallet balance</span>
            {me.status === 'ready' && me.balance != null ? <span className="text-body font-semibold tabular-nums">{fmtPrice(me.balance)}</span>
              : me.status === 'error' ? <button type="button" onClick={me.retry} className="min-h-9 text-sub font-semibold text-accent-dark">Try again</button>
              : <Skeleton className="h-5 w-16" />}
          </div>
        )}
        {c.status === 'connected' && me.status === 'error' && me.error && me.error.code !== 'unauthorized' && <p role="status" className="text-cap text-muted-text">{errorText(me.error)}</p>}
        {token && walletLive && usableWithAccount(viavia, 'topUpWallet') && (topping
          ? <div className="grid gap-2"><p className="text-sub font-semibold">Top up your ViaVia wallet</p><TopUpChooser token={token} onDone={() => setTopping(false)} />
              <Button variant="tertiary" size="sm" onClick={() => setTopping(false)}>Close</Button></div>
          : <Button variant="secondary" size="sm" icon={Plus} onClick={() => setTopping(true)} className="justify-self-start">Top up wallet</Button>)}
        {token && usableWithAccount(viavia, 'listMyPurchases') && (
          <button type="button" onClick={() => setGuidesOpen(true)} className="press flex min-h-[3.25rem] items-center gap-3 rounded-control bg-ink-tint px-4 text-left">
            <FileText size={18} aria-hidden="true" className="shrink-0 text-muted-text" />
            <span className="flex-1 text-sub font-semibold">My ViaVia guides</span>
            <ChevronRight size={18} aria-hidden="true" className="text-muted-text" />
          </button>
        )}

        {saved.state === 'ready' && saved.items.length > 0 && (
          <button type="button" onClick={() => setSavedOpen(true)} className="press flex min-h-[3.25rem] items-center gap-3 rounded-control bg-ink-tint px-4 text-left">
            <Download size={18} aria-hidden="true" className="shrink-0 text-muted-text" />
            <span className="flex-1 text-sub font-semibold">Saved in SkyStop</span>
            <span className="text-sub text-muted-text tabular-nums">{saved.items.length}</span>
            <ChevronRight size={18} aria-hidden="true" className="text-muted-text" />
          </button>
        )}

        {sampleAccount() && c.status !== 'connected' && (
          <Notice>ViaVia's sign-in is not live yet. Connecting uses a <strong>sample account</strong> (@{MOCK_USERNAME}) kept in this browser: no ViaVia page opens and no real wallet is used.</Notice>
        )}
        {left === 'confirmed' && <p role="status" className="text-sub text-muted-text">Disconnected. SkyStop can no longer use your ViaVia account.</p>}
        {left === 'local' && <Notice tone="warn">Disconnected on this device, but ViaVia did not confirm. You can also remove SkyStop's access on ViaVia.</Notice>}
        {error && <Notice tone="warn">{error}</Notice>}

        {c.status === 'connected'
          ? <Button variant="secondary" icon={Unlink} onClick={() => void disconnect()} disabled={busy}>{busy ? 'Disconnecting…' : 'Disconnect ViaVia'}</Button>
          : <Button icon={Link2} onClick={connect} disabled={busy}>{busy ? 'Opening ViaVia…' : c.status === 'ended' ? 'Connect again' : 'Connect ViaVia'}</Button>}
        {c.status === 'connected' && <p className="text-cap text-muted-text">Connected in this browser only.{walletLive && viaviaUsesSampleData('getMe') ? ' The wallet balance is sample data.' : ''}</p>}
      </Surface>
      {token && <MyGuides token={token} open={guidesOpen} onClose={() => setGuidesOpen(false)} saved={saved} />}
      <Sheet open={savedOpen} onClose={() => setSavedOpen(false)} title="Saved in SkyStop">
        <SavedGuidesList saved={saved} intro="Guides you saved from ViaVia. They open even when ViaVia is down or disconnected, and only you can see them." />
      </Sheet>
    </section>
  )
}

/** Every guide the traveller owns on ViaVia (bought in SkyStop or on the website), with the PDF. */
function MyGuides({ token, open, onClose, saved }: { token: string; open: boolean; onClose: () => void; saved: ReturnType<typeof useSavedGuides> }) {
  const q = useViaViaQuery<PurchaseList>(open ? `purchases:${token.slice(-12)}` : null, (signal) => viavia.listMyPurchases(token, { signal }), { keep: false, op: 'listMyPurchases' })
  const pdf = usePdfOpener()
  return (
    <Sheet open={open} onClose={onClose} title="My ViaVia guides">
      <div className="grid gap-3">
        {viaviaUsesSampleData('listMyPurchases') && <Notice>Sample data: these purchases are SkyStop test data, not your ViaVia account.</Notice>}
        {q.status === 'ready' ? (q.data.purchases.length === 0
          ? <EmptyState icon={BookOpen} title="No guides yet">Guides you buy, in SkyStop or on ViaVia, show here.</EmptyState>
          : <ul className="grid gap-2.5">{q.data.purchases.map((p) => (
              <li key={p.id} className="panel grid gap-2 rounded-card p-3.5">
                <p className="text-card font-semibold leading-snug">{p.guide.title}</p>
                <p className="text-cap text-muted-text">{[p.guide.kind === 'layover' ? 'Layover guide' : 'Destination guide', fmtGuideLength(p.guide.duration_minutes), fmtPrice(p.price_eur),
                  p.channel === 'skystop' ? 'bought in SkyStop' : 'bought on ViaVia', new Date(p.purchased_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })].filter(Boolean).join(' · ')}</p>
                {!p.guide.available && <Pill tone="warning" className="justify-self-start">No longer sold. You keep it.</Pill>}
                <Button variant="secondary" size="sm" icon={FileText} onClick={() => void pdf.open(token, p.id)} disabled={pdf.busy != null} className="justify-self-start">
                  {pdf.busy === p.id ? 'Opening…' : 'Open PDF'}</Button>
                <SaveGuideControls saved={saved} token={token} purchaseId={p.id} title={p.guide.title} />
              </li>))}</ul>)
        : q.status === 'error' ? <div className="grid gap-4"><div role="alert" className="grid gap-2"><p className="text-sub text-muted-text">{errorText(q.error)}</p><Button variant="secondary" size="sm" onClick={q.retry} className="justify-self-start">Try again</Button></div>
            <SavedGuidesList saved={saved} intro="Saved in SkyStop: these open without ViaVia." /></div>
        : <div role="status" aria-label="Loading your guides" className="grid gap-2"><Skeleton className="h-20 w-full" /><Skeleton className="h-20 w-full" /></div>}
        {pdf.error && <Notice tone="warn">{pdf.error}{saved.items.length > 0 ? ' Guides you saved in SkyStop still open from "Open saved copy".' : ''}</Notice>}
        {q.status === 'ready' && saved.error && <Notice tone="warn">{saved.error}</Notice>}
      </div>
    </Sheet>
  )
}

/** /connect/viavia/callback: ViaVia sent the tab back. The code was exchanged at start-up (store init); this shows the
 *  result and continues where the traveller started. */
export function ViaViaCallback({ search }: { search: string }) {
  const { replace, setNotice } = useApp()
  const [result, setResult] = useState<CallbackResult<Route> | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    void viaviaConnect.complete(search).then((r) => {
      if (!live) return
      if (r.ok) { replace(r.returnTo ?? { name: 'profile' }); setNotice(`Connected to ViaVia as @${r.username}`) }
      else setResult(r)
    })
    return () => { live = false }
  }, [search, replace, setNotice])
  const back = () => replace(result?.returnTo ?? { name: 'profile' })

  return (
    <div className="grid min-h-[70dvh] place-items-center px-6 pt-[calc(var(--safe-top)+2rem)] text-center">
      {!result ? (
        <div role="status" className="grid justify-items-center gap-4">
          <span aria-hidden="true" className="size-10 animate-spin rounded-full border-[3px] border-line border-t-accent-dark motion-reduce:animate-none" />
          <p className="text-card font-semibold">Connecting your ViaVia account…</p>
        </div>
      ) : (
        <div role="alert" className="panel anim-rise grid w-full max-w-sm gap-4 rounded-surface p-6">
          <span aria-hidden="true" className={cx('mx-auto grid size-12 place-items-center rounded-full bg-accent-tint text-accent-dark')}><Unlink size={22} /></span>
          <p className="text-h2 font-bold">ViaVia is not connected</p>
          <p className="text-body text-muted-text">{connectMessage[result.ok ? 'failed' : result.reason]}</p>
          {error && <Notice tone="warn">{error}</Notice>}
          <Button icon={Link2} onClick={() => void startConnect(result.returnTo, setError, setBusy)} disabled={busy}>{busy ? 'Opening ViaVia…' : 'Try again'}</Button>
          <Button variant="tertiary" onClick={back}>Back to SkyStop</Button>
        </div>
      )}
    </div>
  )
}
