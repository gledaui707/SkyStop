// Presentation rules for ViaVia guides inside SkyStop (Assignment 3, plan piece G). Pure; tested in guides.test.ts.
import type { Category } from '../../data/types'
import type { GuideSummary } from '../../api/viavia'

/** ViaVia category → SkyStop interest (agreed with ViaVia, INTEGRATION_VIAVIA.md). Used only to order guides. */
export const VIAVIA_TO_SKYSTOP: Record<string, Category[]> = {
  Food: ['Food'],
  'City Trips': ['Shopping', 'Sights'],
  Luxury: ['Shopping'],
  'Wellness & Relaxation': ['Rest'],
  Culture: ['Sights'],
}

export const matchesInterests = (g: Pick<GuideSummary, 'categories'>, interests: Category[]) =>
  g.categories.some((c) => (VIAVIA_TO_SKYSTOP[c] ?? []).some((s) => interests.includes(s)))

/** Guides matching the traveller's interests first, otherwise ViaVia's order (rating, then newest). Never hides any. */
export function orderByInterests<T extends Pick<GuideSummary, 'categories'>>(list: T[], interests: Category[]): T[] {
  if (!interests.length) return list
  return [...list].sort((a, b) => Number(!matchesInterests(a, interests)) - Number(!matchesInterests(b, interests)))
}

/** A layover that starts between 22:00 and 05:00 local time: guides are still shown, with a note. */
export function isNightLayover(arrivalLocal: string): boolean {
  const h = Number(arrivalLocal.slice(11, 13))
  return Number.isFinite(h) && (h >= 22 || h < 5)
}

/** Guide length: whole days for multi-day guides, otherwise hours and minutes. */
export function fmtGuideLength(min: number | null): string | null {
  if (min == null || min <= 0) return null
  if (min >= 1440 && min % 1440 === 0) return min === 1440 ? '1 day' : `${min / 1440} days`
  const h = Math.floor(min / 60), m = min % 60
  return h ? `${h}h${m ? ` ${m}m` : ''}` : `${m}m`
}

export const fmtPrice = (eur: string) => `€${eur}`
export const fmtRating = (g: Pick<GuideSummary, 'rating_avg' | 'review_count'>) =>
  g.rating_avg == null || !g.review_count ? 'No reviews yet' : `${g.rating_avg.toFixed(1)} (${g.review_count} ${g.review_count === 1 ? 'review' : 'reviews'})`
