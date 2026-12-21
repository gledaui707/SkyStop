// The PDFs of the traveller's own ViaVia guides (owner decisions, 20 and 21 Dec 2026). The first time a guide is opened or
// downloaded, SkyStop keeps a copy in its private Storage bucket 'viavia-guides', under the user's own folder (migration
// 202612200001). After that it opens straight from SkyStop, also when ViaVia is down or disconnected.
// No table: the file name carries the purchase id and the title, so the list needs no ViaVia call.
import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { getSupabase } from '../../api/client'
import { viavia, ViaViaError, viaviaUsesSampleData } from '../../api/viavia'
import { useApp } from '../../store'
import { downloadPdf } from './purchase'

export const SAVED_GUIDES_BUCKET = 'viavia-guides'
const MAX_TITLE = 120

export interface SavedGuide { path: string; purchaseId: number; title: string; savedAt: string | null; bytes: number | null }

// ---- File names ---------------------------------------------------------------------------------------------------
const b64url = (s: string) => {
  let bin = ''
  for (const b of new TextEncoder().encode(s)) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
const unb64url = (s: string) => {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4))
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
}

/** "<purchase id>.<title, base64url>.pdf": safe for Storage keys, and the title survives any language. */
export function savedFileName(purchaseId: number, title: string): string {
  return `${purchaseId}.${b64url(title.trim().slice(0, MAX_TITLE) || 'ViaVia guide')}.pdf`
}

export function parseSavedFileName(name: string): { purchaseId: number; title: string } | null {
  const m = /^(\d+)\.([A-Za-z0-9_-]+)\.pdf$/.exec(name)
  if (!m) return null
  try { return { purchaseId: Number(m[1]), title: unb64url(m[2]) } } catch { return null }
}

/** A readable file name for the browser's download (the stored name is encoded). */
export const downloadName = (title: string) => `${title.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'ViaVia guide'}.pdf`

// ---- Storage ------------------------------------------------------------------------------------------------------
export async function listSavedGuides(sb: SupabaseClient, uid: string): Promise<SavedGuide[]> {
  const { data, error } = await sb.storage.from(SAVED_GUIDES_BUCKET).list(uid, { limit: 1000, sortBy: { column: 'created_at', order: 'desc' } })
  if (error) throw new Error(error.message)
  return (data ?? []).flatMap((f) => {
    const p = parseSavedFileName(f.name)
    if (!p) return []
    const size = (f.metadata as { size?: unknown } | null)?.size
    return [{ path: `${uid}/${f.name}`, ...p, savedAt: f.created_at ?? null, bytes: typeof size === 'number' ? size : null }]
  })
}

export async function saveGuidePdf(sb: SupabaseClient, uid: string, purchaseId: number, title: string, pdf: Blob): Promise<SavedGuide> {
  const path = `${uid}/${savedFileName(purchaseId, title)}`
  const body = pdf.type === 'application/pdf' ? pdf : new Blob([pdf], { type: 'application/pdf' })
  const { error } = await sb.storage.from(SAVED_GUIDES_BUCKET).upload(path, body, { upsert: true, contentType: 'application/pdf' })
  if (error) throw new Error(error.message)
  return { path, purchaseId, title: parseSavedFileName(path.split('/')[1])!.title, savedAt: new Date().toISOString(), bytes: body.size }
}

export async function downloadSavedGuide(sb: SupabaseClient, path: string): Promise<Blob> {
  const { data, error } = await sb.storage.from(SAVED_GUIDES_BUCKET).download(path)
  if (error || !data) throw new Error(error?.message ?? 'No file')
  return data
}

// ---- Where the PDF comes from ---------------------------------------------------------------------------------------
/** The copy kept in SkyStop first (fast, works without ViaVia), otherwise ViaVia. A PDF that came from ViaVia is then
 *  kept in SkyStop for next time; `keep` must never make opening the guide fail. */
export async function getGuidePdf(o: { fromSkyStop: (() => Promise<Blob>) | null; fromViaVia: (() => Promise<Blob>) | null; keep: ((pdf: Blob) => void) | null }): Promise<Blob> {
  if (o.fromSkyStop) {
    try { return await o.fromSkyStop() } catch (e) { if (!o.fromViaVia) throw e }
  }
  if (!o.fromViaVia) throw new Error('No copy of this guide')
  const pdf = await o.fromViaVia()
  o.keep?.(pdf)
  return pdf
}

// ---- React --------------------------------------------------------------------------------------------------------
const listeners = new Set<() => void>()
const changed = () => listeners.forEach((f) => f())

/** Open or download the PDFs of the traveller's own guides. `kept`: the guides SkyStop holds a copy of. */
export function useGuidePdfs() {
  const uid = useApp().account.userId ?? null
  const [kept, setKept] = useState<SavedGuide[]>([])
  const [busy, setBusy] = useState<{ id: number; what: 'open' | 'download' } | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** The guide open in SkyStop's own PDF reader (PdfReader). */
  const [reading, setReading] = useState<{ blob: Blob; title: string } | null>(null)
  const [tick, setTick] = useState(0)

  useEffect(() => { const f = () => setTick((t) => t + 1); listeners.add(f); return () => { listeners.delete(f) } }, [])
  useEffect(() => {
    if (!uid) { setKept([]); return }
    let live = true
    // Without the list, guides simply come from ViaVia.
    listSavedGuides(getSupabase(), uid).then((r) => { if (live) setKept(r) }).catch(() => { if (live) setKept([]) })
    return () => { live = false }
  }, [uid, tick])

  const run = async (what: 'open' | 'download', purchaseId: number, title: string, token: string | null) => {
    setError(null); setBusy({ id: purchaseId, what })
    try {
      const copy = kept.find((s) => s.purchaseId === purchaseId)
      const pdf = await getGuidePdf({
        fromSkyStop: copy ? () => downloadSavedGuide(getSupabase(), copy.path) : null,
        fromViaVia: token ? async () => (await viavia.getPurchasePdf(token, purchaseId)).data : null,
        // Only ViaVia's real PDFs are kept, never the built-in sample PDF.
        keep: uid && !viaviaUsesSampleData('getPurchasePdf')
          ? (blob) => { void saveGuidePdf(getSupabase(), uid, purchaseId, title, blob).then(changed, () => {}) } : null,
      })
      if (what === 'open') setReading({ blob: pdf, title })
      else downloadPdf(pdf, downloadName(title))
    } catch (e) {
      const code = e instanceof ViaViaError ? e.code : ''
      setError(code === 'not_owner' ? 'This guide belongs to another ViaVia account.'
        : code === 'unauthorized' ? 'Your ViaVia connection has ended. Connect again to open your guides.'
        : code === 'not_found' ? 'ViaVia could not find this purchase.'
        : 'The PDF could not be loaded right now. Try again in a moment.')
    } finally { setBusy(null) }
  }
  return {
    kept, busy, error, reading,
    closeReader: () => setReading(null),
    downloadReading: () => { if (reading) downloadPdf(reading.blob, downloadName(reading.title)) },
    open: (purchaseId: number, title: string, token: string | null) => run('open', purchaseId, title, token),
    download: (purchaseId: number, title: string, token: string | null) => run('download', purchaseId, title, token),
  }
}
