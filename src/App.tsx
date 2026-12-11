import { House, Bookmark, Plane } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import { AppProvider, useApp, tabOf, type Tab } from './store'
import { Home, FindFlight, Airports } from './screens/Discover'
import { Trip } from './screens/Trip'
import { FindJourney, JourneyOverview } from './screens/Journey'
import { Welcome } from './screens/Welcome'
import { Results, FlightDetails, Compare } from './screens/Flights'
import { Airport } from './screens/Airport'
import { PlanMap } from './features/wayfinding/PlanMap'
import { DirectionsMap } from './features/wayfinding/DirectionsMap'
import { Builder } from './screens/Builder'
import { Plans, PlanDetail } from './screens/Plans'
import { MyFlights } from './screens/MyFlights'
import { Profile } from './screens/Profile'
import { AccountAccess } from './features/access/AccountAccess'
import { cx } from './components/ui'
import { SSLoader } from './features/splash/SSLoader'
import { viaviaWaker } from './api/viavia'
import { ViaViaCallback } from './features/viavia/ViaViaAccount'

function Screen() {
  const { route: r } = useApp()
  switch (r.name) {
    case 'welcome': return <Welcome />
    case 'access': return <AccountAccess />
    case 'discover': return <Home />
    case 'find': return <FindFlight />
    case 'trip': return <Trip key={(r.airport ?? '') + (r.templateId ?? '')} airport={r.airport} templateId={r.templateId} />
    case 'booking': return <FindJourney />
    case 'journey': return <JourneyOverview refCode={r.ref} />
    case 'airports': return <Airports />
    case 'results': return <Results key={r.origin + r.destination + r.date} {...r} />
    case 'flight': return <FlightDetails {...r} />
    case 'compare': return <Compare {...r} />
    // One airport, three map modes: Explore (the Airport screen's map), the itinerary's route, and directions.
    case 'airport': return r.map === 'plan' ? <PlanMap key={r.code} code={r.code} />
      : r.map === 'directions' ? <DirectionsMap key={r.code} code={r.code} leg={r.leg} venue={r.venue} branch={r.branch} />
      : <Airport key={r.code} code={r.code} view={r.view} venue={r.venue} />
    case 'builder': return <Builder />
    case 'plans': return <Plans />
    case 'plan': return <PlanDetail id={r.id} />
    case 'flights': return <MyFlights />
    case 'profile': return <Profile />
    case 'viaviaCallback': return <ViaViaCallback search={r.search} />
  }
}

/** Airports tab icon: a map pin with a plane inside. */
function AirportsIcon({ size = 22, strokeWidth = 2 }: { size?: number; strokeWidth?: number }) {
  return (
    <span aria-hidden="true" className="relative inline-block" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
        <path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0" />
      </svg>
      <Plane size={Math.round(size * 0.42)} strokeWidth={1.5} fill="currentColor" className="absolute left-1/2 top-[42%] -translate-x-1/2 -translate-y-1/2" />
    </span>
  )
}

const TABS: { id: Tab; label: string; icon: typeof House | typeof AirportsIcon }[] = [
  { id: 'home', label: 'Home', icon: House },
  { id: 'airports', label: 'Airports', icon: AirportsIcon },
  { id: 'plans', label: 'My Plans', icon: Bookmark },
]

/** Confirmation toast: floats at the top in the same dark style as the tooltips, and leaves after 5 seconds. */
function Toast() {
  const { notice, setNotice } = useApp()
  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(null), 5000)
    return () => clearTimeout(t)
  }, [notice, setNotice])
  if (!notice) return null
  return (
    <div className="vt-toast pointer-events-none fixed inset-x-0 top-0 z-[60] mx-auto flex max-w-[480px] justify-center px-4 pt-[calc(var(--safe-top)+0.5rem)]">
      <div role="status" aria-live="polite" onClick={() => setNotice(null)}
        className="glass-medium anim-toast pointer-events-auto flex max-w-full items-center gap-2.5 rounded-card py-3 pl-3.5 pr-4 text-sub font-medium text-ink">
        <span className="btn-coral grid size-6 shrink-0 place-items-center rounded-full"><Check size={14} strokeWidth={3} /></span>
        <span className="min-w-0">{notice}</span>
      </div>
    </div>
  )
}

/** Progressive blur under the status bar and header, shown only once the page is scrolled: content scrolling up blurs
 *  and fades into a dark band instead of meeting a hard edge. The whole app is dark, so the status bar stays white. */
function TopBlur() {
  const { route } = useApp()
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    let raf = 0
    const check = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => setScrolled(window.scrollY > 4)) }
    check()
    window.addEventListener('scroll', check, { passive: true })
    return () => { cancelAnimationFrame(raf); window.removeEventListener('scroll', check) }
  }, [route])
  useEffect(() => {
    let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    if (!meta) { meta = document.createElement('meta'); meta.name = 'theme-color'; document.head.appendChild(meta) }
    meta.content = '#150e0c'
    try { window.parent?.postMessage({ type: 'skystop-statusbar', tone: 'dark' }, '*') } catch { /* not framed */ }
  }, [])
  const layers = [[16, 0, 30], [8, 20, 50], [4, 40, 70], [2, 60, 88], [1, 75, 100]] as const
  return (
    <div data-top-blur aria-hidden="true" className={cx('pointer-events-none fixed inset-x-0 top-0 z-10 mx-auto h-[calc(var(--safe-top)+4.75rem)] max-w-[480px] transition-opacity duration-300', scrolled ? 'opacity-100' : 'opacity-0')}>
      {layers.map(([px, solid, end]) => (
        <div key={px} className="absolute inset-0" style={{ backdropFilter: `blur(${px}px)`, WebkitBackdropFilter: `blur(${px}px)`,
          maskImage: `linear-gradient(to bottom, black ${solid}%, transparent ${end}%)`, WebkitMaskImage: `linear-gradient(to bottom, black ${solid}%, transparent ${end}%)` }} />))}
      <div className="absolute inset-0" style={{ background: 'linear-gradient(to bottom, rgb(21 14 12 / 0.8), rgb(21 14 12 / 0.4) 55%, transparent)' }} />
    </div>
  )
}

const FOCUSED = new Set<string>(['viaviaCallback', 'builder', 'trip', 'booking', 'journey', 'results', 'flight', 'compare'])

function Shell() {
  const { route, switchTab, catalogue, reload } = useApp()
  const active = tabOf(route)
  // The onboarding and Account Access do not need the airport data: they open at once while it loads.
  if (catalogue.status !== 'ready' && route.name !== 'welcome' && route.name !== 'access') return (
    <div className="mx-auto grid min-h-dvh max-w-[480px] place-items-center px-6 text-center">
      {catalogue.status === 'loading' ? (
        // A quiet wait: the SS loader is reserved for the Get started transition.
        <span role="status" className="sr-only">Loading</span>
      ) : (
        <div role="alert" className="panel anim-rise rounded-surface p-6">
          <p className="text-h2 font-bold">We could not load the airports</p>
          <p className="mt-2 text-body text-muted-text">Check your connection and try again.</p>
          <p className="mt-1 text-cap text-muted-text">{catalogue.error}</p>
          <button onClick={reload} className="btn-coral press mt-5 min-h-[3.25rem] rounded-full px-8 text-body font-bold">Try again</button>
        </div>
      )}
    </div>
  )
  // Re-keying on the route plays a short entrance transition on every navigation (disabled under reduced motion).
  // Task-focused screens (one dominant action in a floating tray, a back button in the header) hide the tab bar, as
  // iOS does for pushed detail screens: the action tray then sits alone at the bottom instead of stacking on the tabs.
  // The route and directions maps are task screens too: the map gets the whole height.
  const focused = FOCUSED.has(route.name) || (route.name === 'airport' && !!route.map)
  const key = Object.entries(route).map(([k, v]) => `${k}:${typeof v === 'object' || typeof v === 'function' ? '' : String(v)}`).join('|')
  if (route.name === 'welcome' || route.name === 'access') return <div className="mx-auto max-w-[480px]"><main key={key} className="anim-fade"><Screen /></main></div>
  return (
    <div data-focused={focused || undefined} className="mx-auto min-h-dvh max-w-[480px] pb-[var(--nav-h)]">
      <main key={key} className="vt-screen anim-screen"><TopBlur /><Screen /></main>
      <Toast />
      {/* Floating capsule tab bar: the selected tab is a coral icon and label (no fill; one primary per screen). */}
      {!focused && <>
      <div aria-hidden="true" className="bottom-fade fixed inset-x-0 bottom-0 z-20 mx-auto h-[calc(var(--nav-h)+1.5rem)] max-w-[480px]" />
      <nav aria-label="Primary" className="vt-tabbar pointer-events-none fixed inset-x-0 bottom-0 z-40 mx-auto max-w-[480px] px-4 pb-[var(--nav-lift)]">
        <div className="glass-medium pointer-events-auto relative mx-auto grid h-16 max-w-[24rem] grid-cols-3 rounded-full p-1.5">
        {TABS.map(({ id, label, icon: Icon }) => {
          const on = active === id
          return (
            <button key={id} onClick={() => switchTab(id)} aria-current={on ? 'page' : undefined}
              className={cx('press relative flex flex-col items-center justify-center gap-0.5 rounded-full text-tab font-semibold transition-colors duration-300',
                on ? 'bg-white/10 text-accent-dark' : 'text-muted-text hover:text-ink')}>
              <Icon size={21} strokeWidth={on ? 2.4 : 1.9} aria-hidden="true" />{label}
            </button>
          )
        })}
        </div>
      </nav>
      </>}
    </div>
  )
}

/** The guest-entry transition (Get started on Account Access): the SS loader over everything while the guest session
 *  and the airport data get ready, then it fades out over Home. Nowhere else shows it. */
function GuestTransition() {
  const { entering } = useApp()
  const [shown, setShown] = useState(false)
  const [leaving, setLeaving] = useState(false)
  useEffect(() => {
    if (entering === 'loading') { setShown(true); setLeaving(false); return }
    if (!shown) return
    if (entering === 'error') { setShown(false); return }
    setLeaving(true)
    const t = setTimeout(() => { setShown(false); setLeaving(false) }, 380)
    return () => clearTimeout(t)
  }, [entering]) // eslint-disable-line react-hooks/exhaustive-deps
  return shown ? <SSLoader leaving={leaving} /> : null
}

export default function App() {
  // Wake ViaVia's server (Render sleeps when idle; ~50 s cold start) while the traveller is still on the first screens.
  useEffect(() => { void viaviaWaker.ensureAwake() }, [])
  return <AppProvider><div aria-hidden="true" className="ambient" /><Shell /><GuestTransition /></AppProvider>
}
