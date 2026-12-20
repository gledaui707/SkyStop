// Bought ViaVia guides the traveller chose to keep in SkyStop ("Save to SkyStop", owner decision 20 Dec 2026).
// The PDF is copied once from ViaVia into SkyStop's private Storage bucket 'viavia-guides', under the user's own folder
// (migration 202612200001). The copy stays when ViaVia is down, slow or disconnected, and only its owner can read it.
// No table: the file name carries the purchase id and the title, so the list needs no ViaVia call.
import { useCallback, useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { getSupabase } from '../../api/client'
import { useApp } from '../../store'
import { showPdf } from './purchase'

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
/** The bucket is created by migration 202612200001; until it runs, saving is not offered. */
export const bucketMissing = (message: string) => /bucket not found/i.test(message)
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

export async function removeSavedGuide(sb: SupabaseClient, path: string): Promise<void> {
  const { error } = await sb.storage.from(SAVED_GUIDES_BUCKET).remove([path])
  if (error) throw new Error(error.message)
}

// ---- React --------------------------------------------------------------------------------------------------------
type Listeners = Set<() => void>
const listeners: Listeners = new Set()
const changed = () => listeners.forEach((f) => f())

export type SavedState = 'off' | 'loading' | 'ready' | 'unavailable' | 'error'

/** The traveller's saved guides. `off`: no SkyStop session yet. `unavailable`: the bucket does not exist yet. */
export function useSavedGuides() {
  const { account } = useApp()
  const uid = account.userId ?? null
  const [state, setState] = useState<SavedState>(uid ? 'loading' : 'off')
  const [items, setItems] = useState<SavedGuide[]>([])
  const [busy, setBusy] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)

  useEffect(() => { const f = () => setTick((t) => t + 1); listeners.add(f); return () => { listeners.delete(f) } }, [])
  useEffect(() => {
    if (!uid) { setState('off'); setItems([]); return }
    let live = true
    listSavedGuides(getSupabase(), uid)
      .then((r) => { if (live) { setItems(r); setState('ready') } })
      .catch((e: unknown) => { if (live) setState(bucketMissing(e instanceof Error ? e.message : '') ? 'unavailable' : 'error') })
    return () => { live = false }
  }, [uid, tick])

  const byPurchase = useCallback((purchaseId: number) => items.find((s) => s.purchaseId === purchaseId) ?? null, [items])

  /** Copies the PDF into SkyStop. `fetchPdf` gets it from ViaVia (with the traveller's token). */
  const save = async (purchaseId: number, title: string, fetchPdf: () => Promise<Blob>) => {
    if (!uid) return
    setError(null); setBusy(purchaseId)
    try {
      const blob = await fetchPdf()
      const s = await saveGuidePdf(getSupabase(), uid, purchaseId, title, blob)
      setItems((xs) => [s, ...xs.filter((x) => x.purchaseId !== purchaseId)])
      changed()
    } catch (e) {
      const m = e instanceof Error ? e.message : ''
      setError(bucketMissing(m) ? 'Saving guides in SkyStop is not switched on yet.'
        : /exceeded|too large|size/i.test(m) ? 'This PDF is too large to keep in SkyStop (20 MB at most).'
        : 'SkyStop could not save this guide. Check your connection and try again.')
    } finally { setBusy(null) }
  }

  /** Opens the copy kept in SkyStop. The tab opens at the tap so pop-up blockers allow it. */
  const open = async (s: SavedGuide) => {
    setError(null); setBusy(s.purchaseId)
    let tab: Window | null = null
    try { tab = window.open('', '_blank'); if (tab) { tab.document.title = s.title; tab.document.body.textContent = 'Opening your saved guide…' } } catch { tab = null }
    try { showPdf(await downloadSavedGuide(getSupabase(), s.path), downloadName(s.title), tab) }
    catch { tab?.close(); setError('SkyStop could not open the saved copy. Check your connection and try again.') }
    finally { setBusy(null) }
  }

  const remove = async (s: SavedGuide) => {
    setError(null); setBusy(s.purchaseId)
    try { await removeSavedGuide(getSupabase(), s.path); setItems((xs) => xs.filter((x) => x.path !== s.path)); changed() }
    catch { setError('SkyStop could not remove the saved copy. Try again.') }
    finally { setBusy(null) }
  }

  return { state, items, byPurchase, save, open, remove, busy, error }
}
