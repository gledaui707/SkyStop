// GET /api/v1/health (docs/integration/skystop-v1.yaml). Vercel function, Web handler signature.
import { handleHealth } from '../_lib/skystopApi.js'

export function GET(): Response {
  return handleHealth()
}
