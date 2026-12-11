// Airport-to-city access times for SkyStop's connecting airports (Assignment 3, plan piece A).
// One reviewed module, used by both the public API (api/v1/airports/[iata]/city-access) and the Journey screen, so the
// numbers live in one place. The shape of `access` is exactly `CityAccess` in docs/integration/skystop-v1.yaml.
//
// Rules (AGENTS.md rule 8): every value is either `official` (published by the airport, rail operator or border
// authority; URL in `sources`) or `planning_estimate` (SkyStop's own labelled estimate, used where no official figure
// exists, e.g. immigration queues). Values approved by the student on 11 Dec 2026; sources read that day. None of the
// source pages shows a "last updated" date. Numbers are for planning, not a guarantee.

export type Verification = 'official' | 'planning_estimate'
export interface MinMax { min: number; max: number }

/** Response body of `GET /airports/{iata}/city-access` (skystop-v1.yaml `CityAccess`). */
export interface CityAccess {
  airport: { iata: string; name: string; timezone: string }
  city: { code: string; name: string }
  mode: string
  to_city_minutes: MinMax
  from_city_minutes: MinMax
  immigration_allowance_minutes: number
  verification: { to_city_minutes: Verification; from_city_minutes: Verification; immigration_allowance_minutes: Verification }
  sources: string[]
  updated_at: string
}

/** What a source says, for review and for the traveller-facing "where this comes from" note. Not sent by the API. */
export interface Evidence { value: string; url: string; says: string }
export interface CityAccessRecord { access: CityAccess; evidence: Evidence[]; notes: string[] }

export const SUPPORTED_CITY_ACCESS = ['SIN', 'LIS', 'LHR', 'DXB'] as const
export type CityAccessAirport = (typeof SUPPORTED_CITY_ACCESS)[number]

const REVIEWED = '2026-12-11T00:00:00Z'

const SRC = {
  changiLeaving: 'https://www.changiairport.com/en/at-changi/transport-and-directions/leaving-the-airport.html',
  changiTransfer: 'https://www.changiairport.com/au/en/experience/travel-inspiration/how-to-choose-the-right-airport-transfer.html',
  metroAirport: 'https://www.metrolisboa.pt/en/lisboa-by-metro-from-airport/',
  metroTimetable: 'https://www.metrolisboa.pt/en/travel/timetables-and-frequency/',
  hexJourneyTime: 'https://www.heathrowexpress.com/the-route/journey-time',
  heathrowRail: 'https://www.heathrow.com/transport-and-directions/by-rail-or-train',
  borderForce: 'https://www.gov.uk/government/statistics/clearance-of-passengers-at-the-border-within-published-service-standards',
  dxbMetro: 'https://dubaiairports.ae/transport/metro',
  dxbTaxi: 'https://dubaiairports.ae/transport/taxi',
}

export const CITY_ACCESS: Record<CityAccessAirport, CityAccessRecord> = {
  SIN: {
    access: {
      airport: { iata: 'SIN', name: 'Singapore Changi', timezone: 'Asia/Singapore' },
      city: { code: 'SIN', name: 'Singapore' },
      mode: 'Taxi',
      to_city_minutes: { min: 20, max: 30 },
      from_city_minutes: { min: 20, max: 30 },
      immigration_allowance_minutes: 30,
      verification: { to_city_minutes: 'official', from_city_minutes: 'official', immigration_allowance_minutes: 'planning_estimate' },
      sources: [SRC.changiLeaving, SRC.changiTransfer],
      updated_at: REVIEWED,
    },
    evidence: [
      { value: 'to/from max 30', url: SRC.changiLeaving, says: 'Taxi: a ride to the city takes about 30 minutes.' },
      { value: 'to/from min 20', url: SRC.changiTransfer, says: 'Taxi rides to the city generally take about 20 to 30 minutes.' },
    ],
    notes: [
      'Changi publishes no end-to-end MRT time to the city, so the taxi figure is used.',
      'The source gives the airport-to-city direction; the same figure is used for the way back.',
      'Passport control (30 min) is a SkyStop planning estimate; no official queue time was found.',
    ],
  },
  LIS: {
    access: {
      airport: { iata: 'LIS', name: 'Lisbon Humberto Delgado', timezone: 'Europe/Lisbon' },
      city: { code: 'LIS', name: 'Lisbon' },
      mode: 'Metro (Red line)',
      to_city_minutes: { min: 18, max: 31 },
      from_city_minutes: { min: 18, max: 31 },
      immigration_allowance_minutes: 30,
      verification: { to_city_minutes: 'official', from_city_minutes: 'official', immigration_allowance_minutes: 'planning_estimate' },
      sources: [SRC.metroAirport, SRC.metroTimetable],
      updated_at: REVIEWED,
    },
    evidence: [
      { value: 'to/from min 18', url: SRC.metroAirport, says: 'Aeroporto to Saldanha (city centre): 18 minutes.' },
      { value: 'to/from max 31', url: SRC.metroAirport, says: 'Aeroporto to Baixa-Chiado: 31 minutes (change at Alameda).' },
      { value: 'service hours', url: SRC.metroTimetable, says: 'Metro opens 06:30 and closes 01:00; Red line every 6 to 10 minutes.' },
    ],
    notes: [
      'Trip times are approximate according to Metro de Lisboa.',
      'The source gives the airport-to-city direction; the same figure is used for the way back.',
      'Passport control (30 min) is a SkyStop planning estimate, applied twice as in the shared formula.',
    ],
  },
  LHR: {
    access: {
      airport: { iata: 'LHR', name: 'London Heathrow', timezone: 'Europe/London' },
      city: { code: 'LON', name: 'London' },
      mode: 'Elizabeth line',
      to_city_minutes: { min: 27, max: 40 },
      from_city_minutes: { min: 27, max: 40 },
      immigration_allowance_minutes: 45,
      verification: { to_city_minutes: 'official', from_city_minutes: 'official', immigration_allowance_minutes: 'planning_estimate' },
      sources: [SRC.hexJourneyTime, SRC.heathrowRail, SRC.borderForce],
      updated_at: REVIEWED,
    },
    evidence: [
      { value: 'to/from min 27', url: SRC.hexJourneyTime, says: 'Elizabeth line: average journey time of around 27 minutes.' },
      { value: 'to/from max 40', url: SRC.heathrowRail, says: 'Elizabeth line: journeys to Central London take under 40 minutes.' },
      { value: 'immigration basis', url: SRC.borderForce, says: 'Border Force standard: 95% of non-EEA passengers cleared within 45 minutes (a target, not a measured time).' },
    ],
    notes: [
      'Elizabeth line chosen over Heathrow Express: it reaches central London directly (Heathrow Express ends at Paddington).',
      'Passport control (45 min) is a SkyStop planning estimate based on the Border Force service standard.',
    ],
  },
  DXB: {
    access: {
      airport: { iata: 'DXB', name: 'Dubai International', timezone: 'Asia/Dubai' },
      city: { code: 'DXB', name: 'Dubai' },
      mode: 'Taxi (metro closed 00:00 to 05:00)',
      to_city_minutes: { min: 25, max: 35 },
      from_city_minutes: { min: 25, max: 35 },
      immigration_allowance_minutes: 30,
      verification: { to_city_minutes: 'planning_estimate', from_city_minutes: 'planning_estimate', immigration_allowance_minutes: 'planning_estimate' },
      sources: [SRC.dxbMetro, SRC.dxbTaxi],
      updated_at: REVIEWED,
    },
    evidence: [
      { value: 'metro hours', url: SRC.dxbMetro, says: 'Red Line at DXB: 05:00 to midnight (Friday to 01:00, Sunday from 08:00).' },
      { value: 'taxi', url: SRC.dxbTaxi, says: 'Taxis are available 24/7 at each terminal.' },
    ],
    notes: [
      'Neither Dubai Airports nor RTA publishes a journey time to the city, so all times are SkyStop planning estimates.',
      'Passport control (30 min) is a SkyStop planning estimate.',
    ],
  },
}

export const isCityAccessAirport = (iata: string): iata is CityAccessAirport => (SUPPORTED_CITY_ACCESS as readonly string[]).includes(iata)
/** City access for an airport, or null when SkyStop has no reviewed data for it. */
export const cityAccessFor = (iata: string): CityAccessRecord | null => (isCityAccessAirport(iata) ? CITY_ACCESS[iata] : null)

/** Traveller-facing label for a verification value. */
export const verificationLabel = (v: Verification) => (v === 'official' ? 'Official figure' : 'SkyStop planning estimate')
