// Time a traveller has in the city during a layover (Assignment 3, plan piece B). Pure; no data access.
// Same formula as docs/integration/skystop-v1.yaml, so SkyStop and ViaVia agree on what fits:
//   time in city = usable layover − to_city.max − from_city.max − 2 × immigration allowance   (floored at 0)
// where usable layover = layover − connection buffer (computed by the journey, not here).

/** Minimum time in the city before SkyStop asks ViaVia for layover guides. */
export const LAYOVER_GUIDE_MIN = 60

/** The parts of a city-access record the formula needs (skystop-v1.yaml `CityAccess`). */
export interface CityTravelTimes {
  to_city_minutes: { max: number }
  from_city_minutes: { max: number }
  immigration_allowance_minutes: number
}

/** Minutes left for the city after travel both ways and two immigration passages; never negative. */
export function timeInCity(usableMin: number, access: CityTravelTimes): number {
  const usable = Number.isFinite(usableMin) ? Math.floor(usableMin) : 0
  const left = usable - access.to_city_minutes.max - access.from_city_minutes.max - 2 * access.immigration_allowance_minutes
  return Math.max(0, left)
}

/** Whether layover guides apply, and how many minutes are missing when they do not. */
export function layoverGuideFit(usableMin: number, access: CityTravelTimes): { minutes: number; eligible: boolean; shortBy: number } {
  const minutes = timeInCity(usableMin, access)
  const eligible = minutes >= LAYOVER_GUIDE_MIN
  return { minutes, eligible, shortBy: eligible ? 0 : LAYOVER_GUIDE_MIN - minutes }
}
