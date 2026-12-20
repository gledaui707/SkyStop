// "Save to SkyStop" and the list of guides kept in SkyStop (see savedGuides.ts). Shown next to every owned guide, and
// in Profile even when ViaVia is down or disconnected, because the copy belongs to the traveller.
import { Download, FileText, Trash2 } from 'lucide-react'
import { Button, Notice, Pill } from '../../components/ui'
import { viavia, viaviaUsesSampleData } from '../../api/viavia'
import type { SavedGuide, useSavedGuides } from './savedGuides'

type Saved = ReturnType<typeof useSavedGuides>

const fmtBytes = (n: number | null) => n == null ? null : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`
const fmtDate = (iso: string | null) => iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : null

/** Next to an owned guide: "Save to SkyStop", or "Saved in SkyStop" with "Open saved copy". */
export function SaveGuideControls({ saved, token, purchaseId, title }: { saved: Saved; token: string; purchaseId: number; title: string }) {
  if (saved.state !== 'ready' || viaviaUsesSampleData('getPurchasePdf')) return null
  const copy = saved.byPurchase(purchaseId)
  const busy = saved.busy === purchaseId
  if (copy) return (
    <div className="flex flex-wrap items-center gap-2">
      <Pill tone="success">Saved in SkyStop</Pill>
      <Button variant="tertiary" size="sm" icon={FileText} onClick={() => void saved.open(copy)} disabled={saved.busy != null}>{busy ? 'Opening…' : 'Open saved copy'}</Button>
    </div>
  )
  return (
    <Button variant="tertiary" size="sm" icon={Download} className="justify-self-start" disabled={saved.busy != null}
      onClick={() => void saved.save(purchaseId, title, async () => (await viavia.getPurchasePdf(token, purchaseId)).data)}>
      {busy ? 'Saving…' : 'Save to SkyStop'}</Button>
  )
}

/** Every guide kept in SkyStop. Works without ViaVia. */
export function SavedGuidesList({ saved, intro }: { saved: Saved; intro?: string }) {
  if (saved.state !== 'ready' || saved.items.length === 0) return null
  return (
    <div className="grid gap-2.5">
      {intro && <p className="text-sub text-muted-text">{intro}</p>}
      <ul className="grid gap-2.5">{saved.items.map((s: SavedGuide) => (
        <li key={s.path} className="panel grid gap-2 rounded-card p-3.5">
          <p className="text-card font-semibold leading-snug">{s.title}</p>
          <p className="text-cap text-muted-text">{['Saved in SkyStop', fmtDate(s.savedAt), fmtBytes(s.bytes)].filter(Boolean).join(' · ')}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" icon={FileText} onClick={() => void saved.open(s)} disabled={saved.busy != null}>{saved.busy === s.purchaseId ? 'Opening…' : 'Open'}</Button>
            <Button variant="tertiary" size="sm" icon={Trash2} onClick={() => void saved.remove(s)} disabled={saved.busy != null}>Remove from SkyStop</Button>
          </div>
        </li>))}</ul>
      {saved.error && <Notice tone="warn">{saved.error}</Notice>}
    </div>
  )
}
