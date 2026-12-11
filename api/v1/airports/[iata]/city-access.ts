// GET /api/v1/airports/{iata}/city-access (docs/integration/skystop-v1.yaml). Vercel function, Web handler signature.
// Needs the CITY_ACCESS_API_KEY environment variable in Vercel; ViaVia sends the same value as X-Api-Key.
import { handleCityAccess } from '../../../_lib/skystopApi.js'

export function GET(request: Request): Response {
  return handleCityAccess(request, process.env)
}
