import { describe, it, expect } from 'vitest'
import { LAYOVER_GUIDE_MIN, layoverGuideFit, timeInCity, type CityTravelTimes } from './cityTime'
import { CITY_ACCESS, cityAccessFor } from '../data/cityAccess'
import { SAMPLE_JOURNEYS, resolveJourney } from '../data/journeys'

const TODAY = new Date('2026-12-11T09:00:00Z')
const times = (to: number, from: number, imm: number): CityTravelTimes => ({ to_city_minutes: { max: to }, from_city_minutes: { max: from }, immigration_allowance_minutes: imm })

describe('timeInCity: the four sample bookings', () => {
  // usable = layover − buffer (from the booking); city access from src/data/cityAccess.ts (approved 11 Dec 2026)
  const expected: Record<string, { usable: number; city: number; eligible: boolean }> = {
    AXR7KD: { usable: 620, city: 620 - 30 - 30 - 2 * 30, eligible: true }, // SIN: 500
    BQ3LMV: { usable: 230, city: 230 - 31 - 31 - 2 * 30, eligible: true }, // LIS: 108
    CJ8NWT: { usable: 210, city: 210 - 40 - 40 - 2 * 45, eligible: false }, // LHR: 40, not enough time
    DH5PRZ: { usable: 300, city: 300 - 35 - 35 - 2 * 30, eligible: true }, // DXB: 170
  }
  it.each(SAMPLE_JOURNEYS.map((s) => [s.ref, s] as const))('%s', (ref, spec) => {
    const j = resolveJourney(spec, TODAY)
    const access = cityAccessFor(j.connection)
    expect(access, `city access for ${j.connection}`).not.toBeNull()
    expect(j.layover.usableMin).toBe(expected[ref].usable)
    expect(timeInCity(j.layover.usableMin, access!.access)).toBe(expected[ref].city)
    expect(layoverGuideFit(j.layover.usableMin, access!.access).eligible).toBe(expected[ref].eligible)
  })
  it('gives the documented minutes', () => {
    expect(Object.values(expected).map((e) => e.city)).toEqual([500, 108, 40, 170])
  })
  it('CJ8NWT (London) is 20 minutes short of layover guides', () => {
    expect(layoverGuideFit(210, CITY_ACCESS.LHR.access)).toEqual({ minutes: 40, eligible: false, shortBy: 20 })
  })
})

describe('timeInCity: zero, negative and threshold cases', () => {
  const t = times(30, 30, 30) // 120 min of travel and immigration
  it('is 0 with no usable time', () => { expect(timeInCity(0, t)).toBe(0) })
  it('is 0 when travel exactly uses the layover', () => { expect(timeInCity(120, t)).toBe(0) })
  it('never goes negative', () => { expect(timeInCity(45, t)).toBe(0); expect(timeInCity(-30, t)).toBe(0) })
  it('treats a non-number usable time as 0', () => { expect(timeInCity(Number.NaN, t)).toBe(0) })
  it('uses the maximum travel times, and immigration twice', () => {
    expect(timeInCity(300, { to_city_minutes: { max: 40 }, from_city_minutes: { max: 50 }, immigration_allowance_minutes: 20 })).toBe(300 - 40 - 50 - 40)
  })
  it('59 minutes is below the threshold', () => {
    expect(layoverGuideFit(120 + 59, t)).toEqual({ minutes: 59, eligible: false, shortBy: 1 })
  })
  it('exactly 60 minutes qualifies', () => {
    expect(LAYOVER_GUIDE_MIN).toBe(60)
    expect(layoverGuideFit(120 + 60, t)).toEqual({ minutes: 60, eligible: true, shortBy: 0 })
  })
  it('61 minutes qualifies', () => { expect(layoverGuideFit(120 + 61, t).eligible).toBe(true) })
  it('zero usable time is 60 short', () => { expect(layoverGuideFit(0, t)).toEqual({ minutes: 0, eligible: false, shortBy: 60 }) })
})

describe('city access data', () => {
  it('covers exactly the four connecting airports of the sample bookings', () => {
    expect(Object.keys(CITY_ACCESS).sort()).toEqual([...new Set(SAMPLE_JOURNEYS.map((j) => j.connection))].sort())
  })
  it.each(Object.entries(CITY_ACCESS))('%s is consistent and sourced', (iata, rec) => {
    const a = rec.access
    expect(a.airport.iata).toBe(iata)
    for (const m of [a.to_city_minutes, a.from_city_minutes]) { expect(Number.isInteger(m.min) && Number.isInteger(m.max)).toBe(true); expect(m.min).toBeLessThanOrEqual(m.max); expect(m.min).toBeGreaterThan(0) }
    expect(a.verification.immigration_allowance_minutes).toBe('planning_estimate')
    expect(a.sources.length).toBeGreaterThan(0)
    for (const s of a.sources) expect(s).toMatch(/^https:\/\//)
    // every "official" value must have an official source cited in the evidence
    if (a.verification.to_city_minutes === 'official') expect(rec.evidence.some((e) => a.sources.includes(e.url))).toBe(true)
    for (const e of rec.evidence) expect(a.sources).toContain(e.url)
  })
  it('returns null for airports without reviewed data', () => {
    expect(cityAccessFor('CDG')).toBeNull(); expect(cityAccessFor('sin')).toBeNull()
  })
})
