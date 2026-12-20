import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { bucketMissing, downloadName, listSavedGuides, parseSavedFileName, removeSavedGuide, saveGuidePdf, savedFileName, SAVED_GUIDES_BUCKET } from './savedGuides'

/** A Storage stand-in that keeps files per path and records which bucket each call used. */
function fakeStorage(opts: { missingBucket?: boolean } = {}) {
  const files = new Map<string, { blob: Blob; created_at: string }>()
  const buckets: string[] = []
  const err = (message: string) => ({ data: null, error: { message } })
  const api = {
    upload: async (path: string, blob: Blob, o: { upsert?: boolean; contentType?: string }) => {
      if (opts.missingBucket) return err('Bucket not found')
      if (files.has(path) && !o.upsert) return err('The resource already exists')
      files.set(path, { blob, created_at: new Date(Date.UTC(2026, 11, 20, files.size)).toISOString() }); return { data: { path }, error: null }
    },
    list: async (folder: string) => {
      if (opts.missingBucket) return err('Bucket not found')
      const data = [...files.entries()].filter(([p]) => p.startsWith(folder + '/')).map(([p, f]) => ({ name: p.slice(folder.length + 1), created_at: f.created_at, metadata: { size: f.blob.size } }))
      return { data, error: null }
    },
    download: async (path: string) => files.has(path) ? { data: files.get(path)!.blob, error: null } : err('Object not found'),
    remove: async (paths: string[]) => { paths.forEach((p) => files.delete(p)); return { data: [], error: null } },
  }
  const sb = { storage: { from: (b: string) => { buckets.push(b); return api } } } as unknown as SupabaseClient
  return { sb, files, buckets }
}

const pdf = () => new Blob(['%PDF-1.4 guide'], { type: 'application/pdf' })

describe('saved guide file names', () => {
  it('round-trips the purchase id and any title, including accents and symbols', () => {
    for (const title of ['Singapore Layover in 6 Hours: Hawker Food & Chinatown', 'Lisboa à noite / 2h', '東京 一日']) {
      const name = savedFileName(7001, title)
      expect(name).toMatch(/^7001\.[A-Za-z0-9_-]+\.pdf$/)
      expect(parseSavedFileName(name)).toEqual({ purchaseId: 7001, title })
    }
  })
  it('ignores files that are not saved guides', () => {
    expect(parseSavedFileName('avatar.jpg')).toBeNull()
    expect(parseSavedFileName('abc.def.pdf')).toBeNull()
  })
  it('gives the browser a readable download name', () => {
    expect(downloadName('Paris: 2 days / museums?')).toBe('Paris 2 days museums.pdf')
  })
})

describe('saving guides in SkyStop storage', () => {
  it('saves under the user\'s own folder in the private bucket and lists it back', async () => {
    const { sb, files, buckets } = fakeStorage()
    const s = await saveGuidePdf(sb, 'user-a', 7001, 'Singapore Layover in 6 Hours', pdf())
    expect(s.path.startsWith('user-a/')).toBe(true)
    expect(buckets.every((b) => b === SAVED_GUIDES_BUCKET)).toBe(true)
    expect(files.get(s.path)!.blob.type).toBe('application/pdf')
    const list = await listSavedGuides(sb, 'user-a')
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ purchaseId: 7001, title: 'Singapore Layover in 6 Hours', bytes: pdf().size })
  })
  it('saving the same guide again replaces the copy instead of failing', async () => {
    const { sb } = fakeStorage()
    await saveGuidePdf(sb, 'u', 1, 'Guide', pdf())
    await saveGuidePdf(sb, 'u', 1, 'Guide', pdf())
    expect(await listSavedGuides(sb, 'u')).toHaveLength(1)
  })
  it('lists only this user\'s folder', async () => {
    const { sb } = fakeStorage()
    await saveGuidePdf(sb, 'user-a', 1, 'A', pdf())
    await saveGuidePdf(sb, 'user-b', 2, 'B', pdf())
    expect((await listSavedGuides(sb, 'user-a')).map((s) => s.title)).toEqual(['A'])
  })
  it('wraps a file without a PDF type as a PDF', async () => {
    const { sb, files } = fakeStorage()
    const s = await saveGuidePdf(sb, 'u', 3, 'Guide', new Blob(['%PDF']))
    expect(files.get(s.path)!.blob.type).toBe('application/pdf')
  })
  it('removes a saved copy', async () => {
    const { sb } = fakeStorage()
    const s = await saveGuidePdf(sb, 'u', 4, 'Guide', pdf())
    await removeSavedGuide(sb, s.path)
    expect(await listSavedGuides(sb, 'u')).toEqual([])
  })
  it('reports a missing bucket (migration not run yet) so the app can hide saving', async () => {
    const { sb } = fakeStorage({ missingBucket: true })
    const e = await listSavedGuides(sb, 'u').catch((x: Error) => x)
    expect(e).toBeInstanceOf(Error)
    expect(bucketMissing((e as Error).message)).toBe(true)
    expect(bucketMissing('Object not found')).toBe(false)
  })
})
