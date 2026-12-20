// Buying a guide inside SkyStop with the ViaVia wallet (Milestone 4), and the pieces Profile reuses: the top-up
// chooser and opening an owned guide's PDF. Every money step says how much, from which wallet, before it happens.
import { useState } from 'react'
import { CheckCircle2, FileText, Link2, RefreshCw, ShoppingBag, Wallet } from 'lucide-react'
import { Button, Notice, cx, inputCls } from '../../components/ui'
import { useApp } from '../../store'
import { usableWithAccount, viavia, ViaViaError, type GuideSummary, type Money } from '../../api/viavia'
import { useViaViaConnection, viaviaConnect } from './connect'
import { useWallet, walletStore } from './wallet'
import { buyGuide, createKeyStore, parseAmount, showPdf, topUp, topUpChips, TOP_UP_DEFAULTS, TOP_UP_MAX, type BuyOutcome } from './purchase'
import { fmtPrice } from './guides'
import { useSavedGuides } from './savedGuides'
import { SaveGuideControls } from './SavedGuidesUI'

const keys = createKeyStore(typeof sessionStorage === 'undefined' ? { getItem: () => null, setItem: () => {}, removeItem: () => {} } : sessionStorage)
const sampleWallet = () => viavia.sourceOf('createPurchase') === 'mock'
const cents = (m: Money) => Math.round(Number(m) * 100)

// ---- PDF ----------------------------------------------------------------------------------------------------------
/** Opens an owned guide's PDF. The tab is opened at the tap (pop-up blockers allow that), then filled with the file. */
export function usePdfOpener() {
  const [busy, setBusy] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const open = async (token: string, purchaseId: number) => {
    setError(null); setBusy(purchaseId)
    let tab: Window | null = null
    try { tab = window.open('', '_blank'); if (tab) { tab.document.title = 'ViaVia guide'; tab.document.body.textContent = 'Opening your ViaVia guide…' } } catch { tab = null }
    try {
      const r = await viavia.getPurchasePdf(token, purchaseId)
      showPdf(r.data, r.filename, tab)
    } catch (e) {
      tab?.close()
      const code = e instanceof ViaViaError ? e.code : ''
      setError(code === 'not_owner' ? 'This guide belongs to another ViaVia account.'
        : code === 'unauthorized' ? 'Your ViaVia connection has ended. Connect again to open your guides.'
        : code === 'not_found' ? 'ViaVia could not find this purchase.'
        : 'ViaVia could not send the PDF right now. Try again in a moment.')
    } finally { setBusy(null) }
  }
  return { open, busy, error }
}

// ---- Top-up -------------------------------------------------------------------------------------------------------
/** Chips (from a shortfall, or 10 / 25 / 50) plus an own amount. Calls ViaVia and updates the shared balance. */
export function TopUpChooser({ token, shortfall, onDone }: { token: string; shortfall?: Money; onDone?: (balance: Money) => void }) {
  const chips = shortfall ? topUpChips(shortfall) : TOP_UP_DEFAULTS
  const [busy, setBusy] = useState<Money | null>(null)
  const [own, setOwn] = useState('')
  const [error, setError] = useState<string | null>(null)
  const go = async (amount: Money) => {
    setBusy(amount); setError(null)
    const r = await topUp(viavia, token, amount)
    setBusy(null)
    if (r.ok) { walletStore.setBalance(token, r.balance); onDone?.(r.balance) } else setError(r.message)
  }
  const ownAmount = parseAmount(own)
  return (
    <div className="grid gap-3">
      <div role="group" aria-label="Top-up amount" className="flex flex-wrap gap-2">
        {chips.map((a) => (
          <button key={a} type="button" disabled={!!busy} onClick={() => void go(a)}
            className={cx('press min-h-11 rounded-full border px-4 text-sub font-semibold tabular-nums transition-colors disabled:opacity-50', a === chips[0] && shortfall ? 'btn-coral border-transparent' : 'border-line bg-ink-tint text-ink')}>
            {busy === a ? 'Adding…' : `+ ${fmtPrice(a)}`}</button>))}
      </div>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (ownAmount) void go(ownAmount) }}>
        <label className="sr-only" htmlFor={`topup-${shortfall ?? 'any'}`}>Other amount in euros</label>
        <input id={`topup-${shortfall ?? 'any'}`} inputMode="decimal" autoComplete="off" placeholder="Other amount, e.g. 15" value={own} onChange={(e) => setOwn(e.target.value)} className={cx(inputCls, 'flex-1')} />
        <Button type="submit" variant="secondary" className="shrink-0 px-4" disabled={!ownAmount || !!busy}>Add</Button>
      </form>
      {own && !ownAmount && <p className="text-cap text-muted-text">Enter an amount from €0.01 to €{TOP_UP_MAX}.</p>}
      {error && <Notice tone="warn">{error}</Notice>}
      <p className="text-cap text-muted-text">{sampleWallet() ? 'Sample wallet: no real money.' : 'ViaVia simulates top-ups: no real payment is taken.'}</p>
    </div>
  )
}

// ---- Buy panel in the guide sheet -----------------------------------------------------------------------------------
type Step = { s: 'idle' } | { s: 'confirm' } | { s: 'buying' } | { s: 'topup'; shortfall: Money } | { s: 'done'; outcome: BuyOutcome }

export function BuyPanel({ guide, purchased, gone }: { guide: GuideSummary; purchased?: boolean; gone: boolean }) {
  const c = useViaViaConnection()
  const { route } = useApp()
  const token = c.status === 'connected' ? c.token : null
  const wallet = useWallet(token)
  const pdf = usePdfOpener()
  const saved = useSavedGuides()
  const [step, setStep] = useState<Step>({ s: 'idle' })
  const [connecting, setConnecting] = useState(false)
  const [ownedId, setOwnedId] = useState<number | null>(null)
  const price = guide.price_eur
  const balance = wallet.balance

  if (gone) return null
  const priceRow = (
    <div className="flex items-center justify-between gap-3">
      <span className="min-w-0"><span className="block text-cap text-muted-text">Price on ViaVia</span>
        <span className="text-h2 font-bold tabular-nums">{fmtPrice(price)}</span></span>
      {token
        ? <span className="flex items-center gap-1.5 text-right text-cap text-muted-text"><Wallet size={14} aria-hidden="true" />Wallet {balance != null ? <b className="tabular-nums text-ink">{fmtPrice(balance)}</b> : wallet.status === 'error' ? '–' : '…'}</span>
        : <span className="text-right text-cap text-muted-text">PDF guide<br />sold by ViaVia</span>}
    </div>
  )

  // Not connected: connecting is the way to buy.
  if (!token) {
    const start = async () => { setConnecting(true); try { await viaviaConnect.start(route) } catch { setConnecting(false) } }
    return (
      <div className="panel grid gap-3 rounded-card p-4">
        {priceRow}
        <Button icon={Link2} onClick={() => void start()} disabled={connecting}>{connecting ? 'Opening ViaVia…' : c.status === 'ended' ? 'Connect again to buy' : 'Connect ViaVia to buy'}</Button>
        <p className="text-cap text-muted-text">You pay with your ViaVia wallet. You sign in on ViaVia; SkyStop never sees your password.</p>
      </div>
    )
  }

  // Connected to real ViaVia while its purchase operations are routed to sample data (a test list): say so instead of failing.
  if (!usableWithAccount(viavia, 'createPurchase')) return (
    <div className="panel grid gap-3 rounded-card p-4">
      {priceRow}
      <p className="text-sub text-muted-text">{purchased ? 'You own this guide on ViaVia. ' : ''}Buying and opening guides in SkyStop starts once ViaVia's purchases are live. For now, use the ViaVia website.</p>
    </div>
  )

  const outcome = step.s === 'done' ? step.outcome : null
  const ownedPurchaseId = ownedId ?? (outcome?.kind === 'bought' ? outcome.purchase.id : outcome?.kind === 'owned' ? outcome.purchaseId : null)
  const owned = purchased || outcome?.kind === 'bought' || outcome?.kind === 'owned'

  const openPdf = async () => {
    let id = ownedPurchaseId
    if (id == null) { // owned, but the purchase id is not known here yet (bought on the website, or 409 without details)
      try { id = (await viavia.listMyPurchases(token)).data.purchases.find((p) => p.listing_id === guide.id)?.id ?? null; setOwnedId(id) } catch { id = null }
    }
    if (id != null) void pdf.open(token, id)
  }
  const buy = async () => {
    setStep({ s: 'buying' })
    const r = await buyGuide(viavia, keys, token, guide.id)
    if (r.kind === 'bought') walletStore.setBalance(token, r.balance)
    if (r.kind === 'short') { setStep({ s: 'topup', shortfall: r.shortfall }); if (r.balance) walletStore.setBalance(token, r.balance); return }
    setStep({ s: 'done', outcome: r })
  }
  const tapBuy = () => {
    if (balance != null && cents(balance) < cents(price)) setStep({ s: 'topup', shortfall: ((cents(price) - cents(balance)) / 100).toFixed(2) })
    else setStep({ s: 'confirm' })
  }

  if (owned) return (
    <div className="panel grid gap-3 rounded-card p-4">
      <p className="flex items-center gap-2 text-card font-semibold"><CheckCircle2 size={20} aria-hidden="true" className="shrink-0 text-success" />
        {outcome?.kind === 'bought' ? (outcome.replayed ? 'Already bought: you were not charged again' : `Bought for ${fmtPrice(outcome.purchase.price_eur)}`) : 'You own this guide'}</p>
      {outcome?.kind === 'bought' && <p className="text-sub text-muted-text">Wallet balance now {fmtPrice(outcome.balance)}. The guide is also in My guides on your Profile.</p>}
      <Button icon={FileText} onClick={() => void openPdf()} disabled={pdf.busy != null}>{pdf.busy != null ? 'Opening…' : 'Open PDF'}</Button>
      {ownedPurchaseId != null && <SaveGuideControls saved={saved} token={token} purchaseId={ownedPurchaseId} title={guide.title} />}
      {pdf.error && <Notice tone="warn">{pdf.error}</Notice>}
      {saved.error && <Notice tone="warn">{saved.error}</Notice>}
    </div>
  )

  return (
    <div className="panel grid gap-3 rounded-card p-4">
      {priceRow}
      {step.s === 'idle' && <Button icon={ShoppingBag} onClick={tapBuy}>Buy for {fmtPrice(price)}</Button>}

      {step.s === 'confirm' && (<>
        <p className="text-sub">Pay <b>{fmtPrice(price)}</b> from your ViaVia wallet{balance != null ? <> (balance {fmtPrice(balance)} → {fmtPrice(((cents(balance) - cents(price)) / 100).toFixed(2))})</> : null}?</p>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={() => setStep({ s: 'idle' })}>Cancel</Button>
          <Button onClick={() => void buy()}>Pay {fmtPrice(price)}</Button>
        </div>
      </>)}

      {step.s === 'buying' && <Button disabled>Buying…</Button>}

      {step.s === 'topup' && (<>
        <p className="text-sub">Your wallet is <b className="tabular-nums">{fmtPrice(step.shortfall)}</b> short for this guide. Top up, then buy.</p>
        <TopUpChooser token={token} shortfall={step.shortfall} onDone={() => setStep({ s: 'confirm' })} />
        <Button variant="tertiary" onClick={() => setStep({ s: 'idle' })}>Not now</Button>
      </>)}

      {outcome && (<>
        <Notice tone={outcome.kind === 'retry' ? 'info' : 'warn'}>{
          outcome.kind === 'unavailable' ? 'This guide is no longer sold on ViaVia. Nothing was charged.'
          : outcome.kind === 'own' ? 'This is your own guide on ViaVia, so you cannot buy it.'
          : outcome.kind === 'not_found' ? 'ViaVia could not find this guide. Nothing was charged.'
          : outcome.kind === 'ended' ? 'Your ViaVia connection has ended. Connect again to buy.'
          : outcome.kind === 'retry' ? (outcome.retryAfterSec ? `${outcome.message} Try again in ${outcome.retryAfterSec} seconds.` : outcome.message)
          : 'message' in outcome ? outcome.message : ''}</Notice>
        {(outcome.kind === 'retry' || outcome.kind === 'failed') && <Button variant="secondary" icon={RefreshCw} onClick={() => void buy()}>Try again</Button>}
      </>)}

      <p className="text-cap text-muted-text">{sampleWallet() ? 'Sample purchase: SkyStop test data, no real money.' : 'Paid from your ViaVia wallet. ViaVia sends the PDF; the creator gets 90 %.'}</p>
    </div>
  )
}
