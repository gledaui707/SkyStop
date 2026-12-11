import { describe, it, expect } from 'vitest'
import { fmtGuideLength, fmtRating, isNightLayover, matchesInterests, orderByInterests } from './guides'

const g = (id: number, categories: string[]) => ({ id, categories })

describe('ordering by interests', () => {
  const list = [g(1, ['Culture']), g(2, ['Food']), g(3, ['Wellness & Relaxation']), g(4, ['Luxury', 'City Trips'])]
  it('keeps ViaVia order without interests', () => { expect(orderByInterests(list, [])).toBe(list) })
  it('puts matching guides first, stable, never hides any', () => {
    expect(orderByInterests(list, ['Food']).map((x) => x.id)).toEqual([2, 1, 3, 4])
    expect(orderByInterests(list, ['Rest', 'Shopping']).map((x) => x.id)).toEqual([3, 4, 1, 2])
    expect(orderByInterests(list, ['Sights'])).toHaveLength(4)
  })
  it('maps the agreed categories (Dining→Food, Shopping→City Trips/Luxury, Relaxation→Wellness, Attractions→Culture/City Trips)', () => {
    expect(matchesInterests(g(0, ['Food']), ['Food'])).toBe(true)
    expect(matchesInterests(g(0, ['City Trips']), ['Shopping'])).toBe(true)
    expect(matchesInterests(g(0, ['City Trips']), ['Sights'])).toBe(true)
    expect(matchesInterests(g(0, ['Luxury']), ['Shopping'])).toBe(true)
    expect(matchesInterests(g(0, ['Wellness & Relaxation']), ['Rest'])).toBe(true)
    expect(matchesInterests(g(0, ['Culture']), ['Sights'])).toBe(true)
    expect(matchesInterests(g(0, ['Culture']), ['Food'])).toBe(false)
    expect(matchesInterests(g(0, ['Unknown new category']), ['Food', 'Rest', 'Shopping', 'Sights'])).toBe(false)
  })
})

describe('night-time layover', () => {
  it.each([['2026-12-23T00:45', true], ['2026-12-23T22:00', true], ['2026-12-23T04:59', true], ['2026-12-23T05:00', false], ['2026-12-23T11:15', false], ['2026-12-23T21:59', false]])('%s → %s', (t, night) => {
    expect(isNightLayover(t)).toBe(night)
  })
})

describe('formatting', () => {
  it('guide length', () => {
    expect(fmtGuideLength(2880)).toBe('2 days'); expect(fmtGuideLength(1440)).toBe('1 day'); expect(fmtGuideLength(4320)).toBe('3 days')
    expect(fmtGuideLength(90)).toBe('1h 30m'); expect(fmtGuideLength(120)).toBe('2h'); expect(fmtGuideLength(45)).toBe('45m')
    expect(fmtGuideLength(720)).toBe('12h'); expect(fmtGuideLength(null)).toBeNull()
  })
  it('rating', () => {
    expect(fmtRating({ rating_avg: 4.6, review_count: 18 })).toBe('4.6 (18 reviews)')
    expect(fmtRating({ rating_avg: 5, review_count: 1 })).toBe('5.0 (1 review)')
    expect(fmtRating({ rating_avg: null, review_count: 0 })).toBe('No reviews yet')
  })
})
