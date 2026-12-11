// Saved flight → the trip the ViaVia guide components need, so Home → View layover and My flights → saved flight show
// the same "Time in {city}" and guides as Add flight → Find my journey. Usable time comes from the one time calculation
// (computeItinerary), so it includes any flight update and matches the plan's own time budget.
import { computeItinerary, type PlanLike } from '../../data/itinerary'
import { withUpdate } from '../flightUpdates/updates'
import type { Plan } from '../../data/types'
import type { GuideTrip } from './JourneyGuides'

export function tripFromPlan(p: PlanLike & Pick<Plan, 'destination'>): GuideTrip {
  const now = withUpdate(p)
  return {
    connection: p.airport,
    destination: p.destination ?? null,
    layover: { arrivalLocal: now.arrival.slice(0, 16), usableMin: computeItinerary(p).hero.usable },
  }
}
