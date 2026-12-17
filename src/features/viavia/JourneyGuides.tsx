// Journey screen additions for Assignment 3 (plan piece G): the time a traveller has in the city during the layover,
// ViaVia layover guides (or why there are none), ViaVia guides for the final destination, and a guide detail sheet.
// Built from the existing design-system components; every loading, empty, error and waking state is handled here.
import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { BookOpen, Building2, ChevronRight, Clock, ExternalLink, Info, Moon, RefreshCw, Star } from 'lucide-react'
import { Button, EmptyState, Notice, Pill, SectionHeader, Sheet, Skeleton, cx } from '../../components/ui'
import { fmtDur } from '../../data/time'
import { airportInfo } from '../../data/airportDirectory'
import { interestsStore } from '../../data/interests'
import { verificationLabel, type CityAccessRecord } from '../../data/cityAccess'
import { layoverGuideFit, LAYOVER_GUIDE_MIN } from '../../domain/cityTime'
import type { ResolvedJourney } from '../../data/journeys'

/** What the guides need from a trip: a looked-up journey (Journey screen) or a saved flight (tripFromPlan). */
export type GuideTrip = Pick<ResolvedJourney, 'connection'> & { destination?: string | null; layover: Pick<ResolvedJourney['layover'], 'arrivalLocal' | 'usableMin'> }
import { viavia, viaviaUsesSampleData, type GuideDetail, type GuideSummary, type ListingList } from '../../api/viavia'
import { errorText, useViaViaQuery, useWakeStatus, type QueryState } from './useViaVia'
import { fmtGuideLength, fmtPrice, fmtRating, isNightLayover, orderByInterests } from './guides'

const cityName = (code: string) => airportInfo(code)?.city ?? code

// ---- Time in the city ---------------------------------------------------------------------------------------------

/** "Time in Singapore" inside the Journey time budget: the sum, how it is worked out, and where the numbers come from. */
/** `inset`: drawn inside the Journey's time-budget panel (top rule); otherwise its own panel (saved flight). */
export function CityTime({ j, rec, inset = true }: { j: GuideTrip; rec: CityAccessRecord; inset?: boolean }) {
  const [sources, setSources] = useState(false)
  const a = rec.access
  const { minutes, eligible } = layoverGuideFit(j.layover.usableMin, a)
  const travelLabel = a.verification.to_city_minutes === a.verification.from_city_minutes
    ? verificationLabel(a.verification.to_city_minutes) : 'Official figure and SkyStop planning estimate'
  return (
    <div className={inset ? 'mt-4 border-t border-line pt-4' : 'panel rounded-surface p-5'}>
      <div className="flex items-center gap-3.5">
        <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-full bg-accent-tint text-accent-dark"><Building2 size={20} /></span>
        <div className="min-w-0 flex-1">
          <p className="text-sub font-medium text-muted-text">Time in {a.city.name}</p>
          <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1"><span className="text-h1 font-bold leading-tight tabular-nums">{fmtDur(minutes)}</span>
            <Pill tone={eligible ? 'success' : 'warning'}>{eligible ? 'Time for the city' : 'Too short for the city'}</Pill></p>
        </div>
      </div>
      <p className="mt-3 text-sub text-muted-text">
        {fmtDur(j.layover.usableMin)} usable − {fmtDur(a.to_city_minutes.max)} to the city − {fmtDur(a.from_city_minutes.max)} back
        − 2 × {fmtDur(a.immigration_allowance_minutes)} passport control = <b className="text-ink">{fmtDur(minutes)} in {a.city.name}</b></p>
      <ul className="mt-2 grid gap-0.5 text-cap text-muted-text">
        <li>Getting there: {a.mode}</li>
        <li>Travel times: {travelLabel}</li>
        <li>Passport control: {verificationLabel(a.verification.immigration_allowance_minutes)}</li>
      </ul>
      <button type="button" onClick={() => setSources(true)} aria-haspopup="dialog"
        className="press -mb-2 inline-flex min-h-11 items-center gap-1.5 text-sub font-semibold text-accent-dark underline underline-offset-2">How SkyStop estimates this</button>
      <Portal><Sheet open={sources} onClose={() => setSources(false)} title={`Time in ${a.city.name}: sources`}>
        <div className="grid gap-4 pb-2 pt-1">
          <p className="text-sub text-muted-text">SkyStop counts the longer travel time each way, and allows for passport control on arrival and before departure. These are planning numbers, not a guarantee.</p>
          <dl className="panel grid divide-y divide-line rounded-card">
            {[['To the city', a.to_city_minutes, a.verification.to_city_minutes], ['Back to the airport', a.from_city_minutes, a.verification.from_city_minutes]].map(([label, mm, v]) => (
              <div key={label as string} className="flex items-baseline justify-between gap-3 px-4 py-3">
                <dt className="text-sub">{label as string}<span className="block text-cap text-muted-text">{verificationLabel(v as 'official')}</span></dt>
                <dd className="text-body font-semibold tabular-nums">{(mm as { min: number }).min}–{(mm as { max: number }).max} min</dd>
              </div>))}
            <div className="flex items-baseline justify-between gap-3 px-4 py-3">
              <dt className="text-sub">Passport control, each time<span className="block text-cap text-muted-text">{verificationLabel(a.verification.immigration_allowance_minutes)}</span></dt>
              <dd className="text-body font-semibold tabular-nums">{a.immigration_allowance_minutes} min</dd>
            </div>
          </dl>
          <ul className="grid gap-3">
            {rec.evidence.map((e) => (
              <li key={e.value + e.url} className="text-sub">
                <p className="text-ink">{e.says}</p>
                <a href={e.url} target="_blank" rel="noopener noreferrer" className="press inline-flex min-h-11 items-center gap-1 break-all text-cap font-semibold text-accent-dark underline underline-offset-2">
                  {new URL(e.url).hostname}<ExternalLink size={13} aria-hidden="true" /><span className="sr-only">(opens in a new tab)</span></a>
              </li>))}
          </ul>
          <ul className="grid list-disc gap-1.5 pl-5 text-cap text-muted-text">{rec.notes.map((n) => <li key={n}>{n}</li>)}</ul>
          <p className="text-cap text-muted-text">Sources checked on {new Date(a.updated_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}.</p>
        </div>
      </Sheet></Portal>
    </div>
  )
}

/** Sheets render on <body>: the screen's entrance animations create stacking contexts that would trap a fixed sheet. */
const Portal = ({ children }: { children: ReactNode }) => (typeof document === 'undefined' ? <>{children}</> : createPortal(children, document.body))

// ---- ViaVia guides on the Journey screen ----------------------------------------------------------------------------

export function JourneyGuides({ j, rec }: { j: GuideTrip; rec: CityAccessRecord | null }) {
  const [open, setOpen] = useState<{ guide: GuideSummary; airport?: string } | null>(null)
  const wake = useWakeStatus()
  const fit = rec ? layoverGuideFit(j.layover.usableMin, rec.access) : null
  const layoverCity = rec?.access.city.name ?? cityName(j.connection)
  const destCity = j.destination ? cityName(j.destination) : ''

  const layover = useViaViaQuery<ListingList>(fit?.eligible ? `layover:${j.connection}:${fit.minutes}` : null,
    (signal) => viavia.listListings({ airport: j.connection, kind: 'layover', maxMinutes: fit!.minutes }, { signal }), { op: 'listListings' })
  const destination = useViaViaQuery<ListingList>(j.destination ? `destination:${j.destination}` : null,
    (signal) => viavia.listListings({ airport: j.destination!, kind: 'destination' }, { signal }), { op: 'listListings' })
  const sample = viaviaUsesSampleData('listListings')
  const interests = interestsStore.get()

  return (
    <section aria-labelledby="viavia-guides" className="anim-rise grid grid-cols-[minmax(0,1fr)] gap-4 [animation-delay:240ms]">
      <div>
        <SectionHeader action={sample ? <Pill tone="warning">Sample data</Pill> : undefined}><span id="viavia-guides">Guides from ViaVia</span></SectionHeader>
        <p className="text-sub text-muted-text">Routes written by ViaVia's travel creators, for your layover and your trip.</p>
      </div>
      {sample && (
        <Notice>ViaVia is not connected yet. The guides below are <b className="text-ink">sample data</b> for testing SkyStop, not real ViaVia guides.</Notice>
      )}
      {wake === 'waking' && !sample && (
        <div role="status" className="panel flex items-center gap-3 rounded-card p-3.5">
          <span aria-hidden="true" className="btn-coral grid size-10 shrink-0 place-items-center rounded-full motion-safe:animate-pulse"><RefreshCw size={18} /></span>
          <p className="min-w-0 text-sub"><b>ViaVia is waking up…</b><span className="block text-muted-text">Its server sleeps when nobody uses it. This can take up to a minute.</span></p>
        </div>
      )}

      {/* layover guides, or why there are none */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
        <h3 className="text-card font-semibold">ViaVia guides for a few hours in {layoverCity}</h3>
        {!rec ? (
          <ReasonLine>SkyStop has no travel times between {cityName(j.connection)} airport and the city yet, so it cannot tell whether a city visit fits.</ReasonLine>
        ) : !fit!.eligible ? (
          <ReasonLine>No layover guides: after travel and passport control you would have about {fmtDur(fit!.minutes)} in {layoverCity}. Guides start at {fmtDur(LAYOVER_GUIDE_MIN)}.</ReasonLine>
        ) : (<>
          <p className="-mt-1 text-sub text-muted-text">Guides that fit in {fmtDur(fit!.minutes)} in the city.</p>
          {isNightLayover(j.layover.arrivalLocal) && (
            <p className="flex gap-2.5 text-cap text-muted-text"><Moon size={16} aria-hidden="true" className="mt-px shrink-0 text-accent-dark" />
              <span>Night-time layover: you land at {j.layover.arrivalLocal.slice(11, 16)}. Guides are not filtered by time of day, so check what is open before you leave the airport.</span></p>
          )}
          <GuideList q={layover} interests={interests} empty={`No ViaVia guides for ${layoverCity} yet.`} label={`Layover guides for ${layoverCity}`}
            onOpen={(guide) => setOpen({ guide, airport: j.connection })} />
        </>)}
      </div>

      {/* destination guides (a saved flight entered by hand may have no destination) */}
      {j.destination && <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
        <h3 className="text-card font-semibold">Guides for {destCity}</h3>
        <GuideList q={destination} interests={interests} empty={`No ViaVia guides for ${destCity} yet.`} label={`Guides for ${destCity}`}
          onOpen={(guide) => setOpen({ guide })} />
      </div>}

      <Portal><GuideSheet key={open ? `${open.guide.id}:${open.airport ?? ''}` : 'closed'} open={open} onClose={() => setOpen(null)} usableMin={j.layover.usableMin} /></Portal>
    </section>
  )
}

const ReasonLine = ({ children }: { children: ReactNode }) => (
  <p className="panel flex gap-3 rounded-card p-3.5 text-sub text-muted-text"><Clock size={18} aria-hidden="true" className="mt-px shrink-0 text-accent-dark" /><span>{children}</span></p>
)

const SHOW = 4
function GuideList({ q, interests, empty, label, onOpen }: {
  q: QueryState<ListingList> & { retry: () => void }; interests: ReturnType<typeof interestsStore.get>; empty: string; label: string; onOpen: (g: GuideSummary) => void
}) {
  const [all, setAll] = useState(false)
  if (q.status === 'loading' || q.status === 'waking') return (
    <div role="status" aria-label={`Loading ${label.toLowerCase()}`} className="grid gap-2">
      {[0, 1].map((i) => <div key={i} className="panel flex items-center gap-3 rounded-card p-2.5"><Skeleton className="size-[4.5rem] shrink-0" /><span className="grid flex-1 gap-2"><Skeleton className="h-4 w-3/4" /><Skeleton className="h-3 w-1/2" /></span></div>)}
    </div>
  )
  if (q.status === 'error') return (
    <div role="alert" className="panel grid gap-3 rounded-card p-3.5">
      <p className="text-sub"><b>{label} could not load.</b><span className="block text-muted-text">{errorText(q.error)}</span></p>
      <Button variant="secondary" size="sm" icon={RefreshCw} onClick={q.retry} className="justify-self-start">Try again</Button>
    </div>
  )
  const list = orderByInterests(q.data!.listings, interests)
  if (!list.length) return <EmptyState icon={BookOpen} title={empty}>When ViaVia creators publish guides here, they will show up on this journey.</EmptyState>
  const shown = all ? list : list.slice(0, SHOW)
  return (
    <>
      <ul aria-label={label} className="grid gap-2">
        {shown.map((g) => (
          <li key={g.id}>
            <button type="button" onClick={() => onOpen(g)} className="panel press flex w-full items-center gap-3 rounded-card p-2.5 text-left">
              <GuideCover g={g} className="relative size-[4.5rem] shrink-0 rounded-control" iconSize={24} />
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 text-card font-semibold leading-tight">{g.title}</span>
                <span className="mt-1 block truncate text-sub text-muted-text">{[fmtGuideLength(g.duration_minutes), g.categories.join(', ')].filter(Boolean).join(' · ')}</span>
                <span className="flex items-center gap-1 text-cap text-muted-text">
                  {g.rating_avg != null && g.review_count > 0 && <Star size={12} aria-hidden="true" className="shrink-0 text-warning" fill="currentColor" />}{fmtRating(g)} · <b className="font-semibold text-ink">{fmtPrice(g.price_eur)}</b></span>
              </span>
              <ChevronRight size={18} aria-hidden="true" className="shrink-0 text-muted" />
            </button>
          </li>))}
      </ul>
      {list.length > SHOW && (
        <Button variant="tertiary" size="sm" className="justify-self-start" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${list.length} guides`}</Button>)}
    </>
  )
}

/** The guide's cover photo over a coral placeholder; the placeholder stays when the photo cannot load. */
function GuideCover({ g, className, iconSize }: { g: Pick<GuideSummary, 'cover_url'>; className?: string; iconSize: number }) {
  return (
    <span aria-hidden="true" className={cx('block overflow-hidden bg-[linear-gradient(135deg,rgb(234_81_57/0.42),rgb(246_160_77/0.16))]', className)}>
      <BookOpen size={iconSize} className="absolute left-1/2 top-[42%] -translate-x-1/2 -translate-y-1/2 text-white/70" />
      <img src={g.cover_url} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.visibility = 'hidden' }} className="absolute inset-0 size-full object-cover" />
    </span>
  )
}

// ---- Guide detail sheet -----------------------------------------------------------------------------------------------

function GuideSheet({ open, onClose, usableMin }: { open: { guide: GuideSummary; airport?: string } | null; onClose: () => void; usableMin: number }) {
  const g = open?.guide
  const detail = useViaViaQuery<GuideDetail>(open ? `listing:${open.guide.id}:${open.airport ?? ''}` : null,
    (signal) => viavia.getListing(open!.guide.id, { airport: open!.airport }, { signal }), { op: 'getListing' })
  const d = detail.status === 'ready' ? detail.data : null
  const gone = detail.status === 'error' && (detail.error.code === 'listing_unavailable' || detail.error.code === 'not_found')
  const sample = viaviaUsesSampleData('getListing')
  const minLayover = d?.min_layover_minutes ?? null
  return (
    <Sheet open={!!g} onClose={onClose} title={g?.title ?? ''} bare>
      {g && (<>
        <div className="relative h-[13rem] overflow-hidden rounded-t-tray">
          <GuideCover g={g} className="absolute inset-0" iconSize={48} />
          <div aria-hidden="true" className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/50 to-transparent" />
          <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[55%] bg-gradient-to-t from-[#2a1d1a] via-[#2a1d1a]/60 to-transparent" />
          <div className="absolute inset-x-5 bottom-3">
            <p className="text-cap font-semibold uppercase tracking-[0.08em] text-ink/85">{g.kind === 'layover' ? 'Layover guide' : 'Destination guide'} · ViaVia</p>
            <h2 className="mt-1 text-h2 font-bold leading-tight [text-shadow:0_1px_10px_rgb(0_0_0/0.55)]">{g.title}</h2>
          </div>
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 px-5 pt-3">
          <div className="flex flex-wrap gap-2">
            {fmtGuideLength(g.duration_minutes) && <Pill icon={Clock}>{fmtGuideLength(g.duration_minutes)}</Pill>}
            <Pill icon={g.rating_avg != null && g.review_count > 0 ? Star : undefined}>{fmtRating(g)}</Pill>
            {sample && <Pill tone="warning">Sample data</Pill>}
          </div>
          <p className="text-sub text-muted-text">{[g.place, `by @${g.creator.username}`].filter(Boolean).join(' · ')}</p>
          <p className="text-sub"><span className="text-muted-text">Categories on ViaVia: </span>{g.categories.join(', ')}</p>

          {detail.status === 'loading' || detail.status === 'waking' ? (
            <div role="status" aria-label="Loading the guide" className="grid gap-2"><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-5/6" /><Skeleton className="h-4 w-2/3" /></div>
          ) : detail.status === 'error' ? (
            gone ? <Notice tone="warn">{errorText(detail.error)}</Notice> : (
              <div role="alert" className="grid gap-3">
                <p className="text-sub text-muted-text">{errorText(detail.error)}</p>
                <Button variant="secondary" size="sm" icon={RefreshCw} onClick={detail.retry} className="justify-self-start">Try again</Button>
              </div>)
          ) : (
            <p className="whitespace-pre-line text-body leading-relaxed">{d!.description}</p>
          )}

          {g.kind === 'layover' && minLayover != null && (
            <p className="flex gap-2.5 text-sub text-muted-text"><Info size={17} aria-hidden="true" className="mt-px shrink-0 text-accent-dark" />
              <span>ViaVia: needs a layover of at least <b className="text-ink">{fmtDur(minLayover)}</b> (the guide plus travel and passport control).
                Your usable layover is <b className="text-ink">{fmtDur(usableMin)}</b> after SkyStop's connection buffer.</span></p>
          )}

          {!gone && (
            <div className="panel flex items-center justify-between gap-3 rounded-card p-4">
              <span className="min-w-0"><span className="block text-cap text-muted-text">Price on ViaVia</span>
                <span className="text-h2 font-bold tabular-nums">{fmtPrice(g.price_eur)}</span></span>
              <span className="text-right text-cap text-muted-text">PDF guide<br />sold by ViaVia</span>
            </div>
          )}
        </div>
      </>)}
    </Sheet>
  )
}
