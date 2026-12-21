import { describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { downloadName, downloadSavedGuide, getGuidePdf, listSavedGuides, parseSavedFileName, saveGuidePdf, savedFileName, SAVED_GUIDES_BUCKET } from './savedGuides'

/** A Storage stand-in that keeps files per path and records which bucket each call used. */
function fakeStorage() {
  const files = new Map<string, { blob: Blob; created_at: string }>()
  const buckets: string[] = []
  const err = (message: string) => ({ data: null, error: { message } })
  const api = {
    upload: async (path: string, blob: Blob, o: { upsert?: boolean; contentType?: string }) => {
      if (files.has(path) && !o.upsert) return err('The resource already exists')
      files.set(path, { blob, created_at: new Date(Date.UTC(2026, 11, 20, files.size)).toISOString() }); return { data: { path }, error: null }
    },
    list: async (folder: string) => {
      const data = [...files.entries()].filter(([p]) => p.startsWith(folder + '/')).map(([p, f]) => ({ name: p.slice(folder.length + 1), created_at: f.created_at, metadata: { size: f.blob.size } }))
      return { data, error: null }
    },
    download: async (path: string) => files.has(path) ? { data: files.get(path)!.blob, error: null } : err('Object not found'),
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
  it('gives the kept copy back unchanged', async () => {
    const { sb } = fakeStorage()
    const s = await saveGuidePdf(sb, 'u', 4, 'Guide', pdf())
    expect(await (await downloadSavedGuide(sb, s.path)).text()).toBe(await pdf().text())
  })
})

describe('where the PDF comes from', () => {
  const skystop = new Blob(['skystop']), via = new Blob(['viavia'])
  it('uses the SkyStop copy first and does not ask ViaVia', async () => {
    const fromViaVia = vi.fn(async () => via), keep = vi.fn()
    expect(await getGuidePdf({ fromSkyStop: async () => skystop, fromViaVia, keep })).toBe(skystop)
    expect(fromViaVia).not.toHaveBeenCalled(); expect(keep).not.toHaveBeenCalled()
  })
  it('asks ViaVia when there is no copy, and keeps the PDF for next time', async () => {
    const keep = vi.fn()
    expect(await getGuidePdf({ fromSkyStop: null, fromViaVia: async () => via, keep })).toBe(via)
    expect(keep).toHaveBeenCalledWith(via)
  })
  it('falls back to ViaVia when the copy cannot be read', async () => {
    expect(await getGuidePdf({ fromSkyStop: async () => { throw new Error('gone') }, fromViaVia: async () => via, keep: null })).toBe(via)
  })
  it('fails when neither side can give it, and keeps nothing', async () => {
    const keep = vi.fn()
    await expect(getGuidePdf({ fromSkyStop: null, fromViaVia: async () => { throw new Error('down') }, keep })).rejects.toThrow('down')
    await expect(getGuidePdf({ fromSkyStop: null, fromViaVia: null, keep })).rejects.toThrow()
    expect(keep).not.toHaveBeenCalled()
  })
})
