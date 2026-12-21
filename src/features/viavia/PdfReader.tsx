// A PDF reader inside SkyStop: the guide's pages on SkyStop's own screen, so Open never depends on what the browser does
// with PDF files (many download them, and phones show only the first page in a frame). Drawn with PDF.js, which is loaded
// only when a guide is opened.
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { Download, X, ZoomIn, ZoomOut } from 'lucide-react'
import { IconButton, Notice, Skeleton } from '../../components/ui'

const ZOOMS = [1, 1.5, 2, 3]
/** Phones limit how large a canvas may be; past this a page is drawn a little softer instead of staying blank. */
const MAX_CANVAS_PIXELS = 12_000_000

/** Loads PDF.js (the build for older browsers too) and its worker from SkyStop's own site. */
async function openDocument(blob: Blob) {
  const [pdfjs, worker, data] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'), blob.arrayBuffer()])
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  return pdfjs.getDocument({ data: new Uint8Array(data) })
}

export function PdfReader({ blob, title, onClose, onDownload }: { blob: Blob; title: string; onClose: () => void; onDownload: () => void }) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [failed, setFailed] = useState(false)
  const [zoom, setZoom] = useState(0)
  const [width, setWidth] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const close = useRef(onClose); close.current = onClose

  useEffect(() => {
    let live = true
    let stop: (() => void) | null = null
    setDoc(null); setFailed(false)
    openDocument(blob).then(async (task) => {
      stop = () => { void task.destroy() }
      if (!live) return stop()
      const d = await task.promise
      if (live) setDoc(d)
    }).catch(() => { if (live) setFailed(true) })
    return () => { live = false; stop?.() }
  }, [blob])

  // Escape closes the reader only, not the sheet under it; focus goes back to where it was.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    box.current?.focus()
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close.current() } }
    window.addEventListener('keydown', h, true)
    return () => { window.removeEventListener('keydown', h, true); before?.focus?.() }
  }, [])

  useEffect(() => {
    const el = box.current
    if (!el) return
    const o = new ResizeObserver(() => setWidth(el.clientWidth))
    o.observe(el)
    return () => o.disconnect()
  }, [])

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={title} className="anim-fade fixed inset-0 z-[70] flex flex-col bg-[#17100e] text-ink">
      <div className="flex items-center gap-2 border-b border-white/[0.08] bg-[#2a1d1a] px-3 pb-2.5 pt-[calc(var(--safe-top,0px)+0.625rem)]">
        <IconButton label="Close guide" icon={X} tone="plain" size="sm" iconSize={18} onClick={onClose} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-body font-semibold">{title}</h2>
          {doc && <p className="text-cap text-muted-text">{doc.numPages} {doc.numPages === 1 ? 'page' : 'pages'}</p>}
        </div>
        <IconButton label="Zoom out" icon={ZoomOut} tone="plain" size="sm" iconSize={18} onClick={() => setZoom((z) => z - 1)} disabled={!doc || zoom === 0} />
        <IconButton label="Zoom in" icon={ZoomIn} tone="plain" size="sm" iconSize={18} onClick={() => setZoom((z) => z + 1)} disabled={!doc || zoom === ZOOMS.length - 1} />
        <IconButton label="Download" icon={Download} tone="plain" size="sm" iconSize={18} onClick={onDownload} />
      </div>
      <div ref={box} tabIndex={-1} className="min-h-0 flex-1 overflow-auto overscroll-contain outline-none">
        {failed ? <div className="p-5"><Notice tone="warn">This PDF could not be shown here. You can still download it.</Notice></div>
          : !doc || !width ? <div role="status" aria-label="Opening your guide" className="grid gap-3 p-3"><Skeleton className="h-[70dvh] w-full" /></div>
          : <div className="grid w-max min-w-full justify-center gap-2 p-2 pb-[calc(var(--safe-bottom)+1rem)]">
              {Array.from({ length: doc.numPages }, (_, i) => <Page key={i} doc={doc} n={i + 1} width={Math.floor((Math.min(width, 900) - 16) * ZOOMS[zoom])} />)}
            </div>}
      </div>
    </div>, document.body)
}

/** One page, drawn when it comes near the screen and cleared when it leaves (long guides would fill a phone's memory). */
function Page({ doc, n, width }: { doc: PDFDocumentProxy; n: number; width: number }) {
  const holder = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [near, setNear] = useState(n === 1)
  const [ratio, setRatio] = useState(842 / 595)
  const [text, setText] = useState('')
  const [links, setLinks] = useState<{ url: string; box: [number, number, number, number] }[]>([])
  const [bad, setBad] = useState(false)

  useEffect(() => {
    const o = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { rootMargin: '600px' })
    o.observe(holder.current!)
    return () => o.disconnect()
  }, [])

  useEffect(() => {
    const c = canvas.current
    if (!near || !c) return
    let live = true
    let stop: (() => void) | null = null
    void (async () => {
      try {
        const page = await doc.getPage(n)
        if (!live) return
        const base = page.getViewport({ scale: 1 })
        const wanted = (width / base.width) * Math.min(window.devicePixelRatio || 1, 3)
        const view = page.getViewport({ scale: Math.min(wanted, Math.sqrt(MAX_CANVAS_PIXELS / (base.width * base.height))) })
        setRatio(base.height / base.width)
        c.width = Math.floor(view.width); c.height = Math.floor(view.height)
        const task = page.render({ canvas: c, viewport: view })
        stop = () => task.cancel()
        await task.promise
        const [content, notes] = await Promise.all([page.getTextContent(), page.getAnnotations()])
        if (!live) return
        setBad(false)
        setText(content.items.map((t) => ('str' in t ? t.str + (t.hasEOL ? '\n' : '') : '')).join(' '))
        setLinks(notes.filter((a) => a.subtype === 'Link' && /^https?:\/\//i.test(a.url ?? '')).map((a) => {
          const [x1, y1] = base.convertToViewportPoint(a.rect[0], a.rect[1]) as [number, number]
          const [x2, y2] = base.convertToViewportPoint(a.rect[2], a.rect[3]) as [number, number]
          return { url: a.url as string, box: [Math.min(x1, x2) / base.width, Math.min(y1, y2) / base.height, Math.abs(x2 - x1) / base.width, Math.abs(y2 - y1) / base.height] }
        }))
      } catch { if (live) setBad(true) }
    })()
    return () => { live = false; stop?.(); c.width = 0; c.height = 0 }
  }, [doc, n, width, near])

  return (
    <div ref={holder} role="group" aria-label={`Page ${n} of ${doc.numPages}`} className="relative overflow-hidden rounded-[4px] bg-white" style={{ width, height: Math.round(width * ratio) }}>
      <canvas ref={canvas} aria-hidden="true" className="block size-full" />
      {bad && <p className="absolute inset-0 grid place-items-center text-sub text-black/60">This page could not be shown.</p>}
      <p className="sr-only">{text}</p>
      {links.map((l, i) => <a key={i} href={l.url} target="_blank" rel="noopener noreferrer" aria-label={`Link: ${l.url}`} className="absolute"
        style={{ left: `${l.box[0] * 100}%`, top: `${l.box[1] * 100}%`, width: `${l.box[2] * 100}%`, height: `${l.box[3] * 100}%` }} />)}
    </div>
  )
}
