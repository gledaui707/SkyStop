// Regression: ViaVia guides must be reachable from every way into a flight (Find my journey, Home → View layover,
// My flights → saved flight) and show the same numbers. The saved-flight path goes through tripFromPlan.
import { describe, it, expect, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { AIRPORTS } from '../../data/catalogue'
import type { Airport, Plan } from '../../data/types'
import { SAMPLE_JOURNEYS, findSampleJourney } from '../../data/journeys'
import { journeyDraft } from '../onboarding/handoff'
import { cityAccessFor } from '../../data/cityAccess'
import { layoverGuideFit } from '../../domain/cityTime'
import { simulate, updatesStore } from '../flightUpdates/updates'
import { tripFromPlan } from './guideTrip'

const TZ: Record<string, string> = { SIN: 'Asia/Singapore', LIS: 'Europe/Lisbon', LHR: 'Europe/London', DXB: 'Asia/Dubai' }
const ap = (code: string): Airport => ({ code, name: code, timezone: TZ[code], city: code, country: '', image: '' as never, terminals: '', note: '' })
const TODAY = new Date('2026-12-11T09:00:00Z')

/** A saved flight exactly as Journey's "Save to My flights" stores it. */
const savedFrom = (ref: string): Plan => {
  const j = findSampleJourney(ref, TODAY)!
  const d = journeyDraft(j)
  return { ...d, id: `p-${ref}`, revision: 1, updatedAt: '2026-12-11T09:00:00Z', activityIds: [] } as Plan
}

beforeEach(() => {
  AIRPORTS.splice(0, AIRPORTS.length, ...Object.keys(TZ).map(ap))
  for (const id of Object.keys(updatesStore.all())) updatesStore.remove(id)
})

describe('saved flight → guide trip', () => {
  it.each(SAMPLE_JOURNEYS.map((s) => [s.ref] as const))('%s: same layover, destination and time in the city as Find my journey', (ref) => {
    const j = findSampleJourney(ref, TODAY)!
    const t = tripFromPlan(savedFrom(ref))
    expect(t.connection).toBe(j.connection)
    expect(t.destination).toBe(j.destination)
    expect(t.layover.usableMin).toBe(j.layover.usableMin)
    expect(t.layover.arrivalLocal).toBe(j.layover.arrivalLocal.slice(0, 16))
    const rec = cityAccessFor(t.connection)!
    expect(layoverGuideFit(t.layover.usableMin, rec.access)).toEqual(layoverGuideFit(j.layover.usableMin, rec.access))
  })
  it('known values: AXR7KD 500, BQ3LMV 108, CJ8NWT 40 (too short), DH5PRZ 170 min in the city', () => {
    const fit = (ref: string) => { const t = tripFromPlan(savedFrom(ref)); return layoverGuideFit(t.layover.usableMin, cityAccessFor(t.connection)!.access) }
    expect(fit('AXR7KD')).toMatchObject({ minutes: 500, eligible: true })
    expect(fit('BQ3LMV')).toMatchObject({ minutes: 108, eligible: true })
    expect(fit('CJ8NWT')).toMatchObject({ minutes: 40, eligible: false })
    expect(fit('DH5PRZ')).toMatchObject({ minutes: 170, eligible: true })
  })
  it('a flight update changes the time in the city (the saved flight reads the flight as it is now)', () => {
    const p = savedFrom('AXR7KD')
    updatesStore.set(simulate(p, 'earlier-departure')!)
    expect(tripFromPlan(p).layover.usableMin).toBeLessThan(findSampleJourney('AXR7KD', TODAY)!.layover.usableMin)
  })
  it('a flight entered by hand without a destination has no destination guides', () => {
    const p = { ...savedFrom('AXR7KD'), destination: undefined, bookingRef: undefined }
    expect(tripFromPlan(p).destination).toBeNull()
  })
})

describe('every way into a flight shows ViaVia guides', () => {
  const src = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8')
  it('Home → View layover and My flights → saved flight open the saved-flight screen', () => {
    expect(src('../../screens/Discover.tsx')).toMatch(/onOpen=\{\(p\) => go\(\{ name: 'plan', id: p\.id \}\)\}/)
    expect(src('../../screens/MyFlights.tsx')).toMatch(/go\(\{ name: 'plan', id: p\.id \}\)/)
  })
  it('the saved-flight screen and Find my journey both render CityTime and JourneyGuides', () => {
    for (const f of ['../../screens/Plans.tsx', '../../screens/Journey.tsx']) {
      expect(src(f)).toMatch(/<CityTime\b/)
      expect(src(f)).toMatch(/<JourneyGuides\b/)
    }
    expect(src('../../screens/Plans.tsx')).toMatch(/tripFromPlan\(p\)/)
  })
})
