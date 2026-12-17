// LIVE contract check of ViaVia's API (docs/integration/viavia-v1.yaml) from SkyStop's side. Read-only: GET requests
// only. No purchases, no top-ups, no revokes. Responses are validated against the contract's schemas with Ajv.
// Optional VIAVIA_TOKEN (a connected account's bearer token) adds /me and /me/purchases; it is never printed.
// Usage: node tests/contract/viavia-live.mjs   (BASE=… for another ViaVia, ORIGIN=… for the CORS origin)
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

const BASE = (process.env.BASE || 'https://viavia.onrender.com/api/v1').replace(/\/+$/, '');
const ORIGIN = process.env.ORIGIN || 'https://skystop.vercel.app';
const TOKEN = process.env.VIAVIA_TOKEN;

const contract = parse(readFileSync(new URL('../../docs/integration/viavia-v1.yaml', import.meta.url), 'utf8'));
const ajv = new Ajv2020({ strict: false, allErrors: true });
addFormats.default(ajv);
ajv.addSchema({ $id: 'viavia', components: contract.components }, 'viavia');
const valid = (schema, data) => { const v = ajv.getSchema(`viavia#/components/schemas/${schema}`); return v(data) ? '' : ajv.errorsText(v.errors); };

let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? '  -> ' + detail : ''}`); };
const get = async (path, headers = {}) => {
  const t0 = Date.now();
  const r = await fetch(BASE + path, { headers: { Origin: ORIGIN, Accept: 'application/json', ...headers }, redirect: 'manual', signal: AbortSignal.timeout(90_000) });
  const text = await r.text();
  let body; try { body = JSON.parse(text); } catch { body = undefined; }
  return { status: r.status, headers: r.headers, body, text, ms: Date.now() - t0 };
};
const common = (name, r) => {
  check(`${name}: API-Version: 1`, r.headers.get('api-version') === '1', String(r.headers.get('api-version')));
  check(`${name}: CORS allows ${ORIGIN}`, r.headers.get('access-control-allow-origin') === ORIGIN, String(r.headers.get('access-control-allow-origin')));
};
const errorCase = async (name, path, status, code, headers) => {
  const r = await get(path, headers);
  check(`${name}: ${status} ${code}`, r.status === status && r.body?.error?.code === code, `${r.status} ${r.body?.error?.code ?? r.text.slice(0, 80)}`);
  check(`${name}: Error schema`, valid('Error', r.body) === '', valid('Error', r.body));
  common(name, r);
};

// Wake ViaVia (Render free plan sleeps after 15 minutes).
const h = await get('/health');
check(`GET /health 200 (${h.ms} ms)`, h.status === 200 && valid('Health', h.body) === '', `${h.status} ${valid('Health', h.body)}`);
common('/health', h);

// What SkyStop's sample bookings ask for: layover guides with SkyStop's max_minutes, destination guides.
const LAYOVER = { SIN: 500, LIS: 108, DXB: 170 };
const DEST = ['CDG', 'JFK', 'SIN', 'HND'];
const seen = [];
for (const [ap, max] of Object.entries(LAYOVER)) {
  const r = await get(`/listings?airport=${ap}&kind=layover&max_minutes=${max}`);
  check(`layover ${ap} ≤${max}: 200 ListingList`, r.status === 200 && valid('ListingList', r.body) === '', `${r.status} ${valid('ListingList', r.body)}`);
  common(`layover ${ap}`, r);
  const l = r.body?.listings ?? [];
  check(`layover ${ap}: every guide is a layover guide that fits`, l.every((g) => g.kind === 'layover' && g.duration_minutes <= max));
  console.log(`      ${ap} → city ${r.body?.city?.code ?? 'null'}, ${l.length} layover guide(s)`);
  seen.push(...l.map((g) => [g.id, ap]));
}
for (const ap of DEST) {
  const r = await get(`/listings?airport=${ap}&kind=destination`);
  check(`destination ${ap}: 200 ListingList`, r.status === 200 && valid('ListingList', r.body) === '', `${r.status} ${valid('ListingList', r.body)}`);
  const l = r.body?.listings ?? [];
  check(`destination ${ap}: every guide is a destination guide`, l.every((g) => g.kind === 'destination'));
  console.log(`      ${ap} → city ${r.body?.city?.code ?? 'null'}, ${l.length} destination guide(s)`);
  seen.push(...l.map((g) => [g.id, null]));
}
check('the PDF URL never appears in a listing', !JSON.stringify(seen).includes('.pdf'));

// Detail of one guide (with the airport, for min_layover_minutes).
if (seen.length) {
  const [id, ap] = seen[0];
  const r = await get(`/listings/${id}${ap ? `?airport=${ap}` : ''}`);
  check(`GET /listings/${id}: 200 GuideDetail`, r.status === 200 && valid('GuideDetail', r.body) === '', `${r.status} ${valid('GuideDetail', r.body)}`);
  check(`GET /listings/${id}: no purchased flag without a token`, r.body && !('purchased' in r.body));
  check(`GET /listings/${id}: no PDF URL`, !r.text.includes('.pdf'));
} else check('at least one guide for SkyStop\'s airports', false, 'no guides listed');

// Errors SkyStop handles.
{ const r = await get('/listings?airport=ZZZ&kind=destination'); check('unknown airport: 200, city null, no guides', r.status === 200 && r.body?.city === null && r.body?.listings?.length === 0, `${r.status} ${r.text.slice(0, 80)}`); }
await errorCase('lower-case airport', '/listings?airport=sin&kind=destination', 400, 'invalid_param');
await errorCase('unknown kind', '/listings?airport=SIN&kind=day', 400, 'invalid_param');
await errorCase('unknown guide', '/listings/999999999', 404, 'not_found');
await errorCase('/me without a token', '/me', 401, 'unauthorized');
await errorCase('/me with a bad token', '/me', 401, 'unauthorized', { Authorization: 'Bearer not-a-token' });
await errorCase('/me/purchases without a token', '/me/purchases', 401, 'unauthorized');
await errorCase('PDF without a token', '/purchases/1/pdf', 401, 'unauthorized');

if (TOKEN) {
  const auth = { Authorization: `Bearer ${TOKEN}` };
  const me = await get('/me', auth);
  check('/me with the token: 200 Me', me.status === 200 && valid('Me', me.body) === '', `${me.status} ${valid('Me', me.body)}`);
  const mine = await get('/me/purchases', auth);
  check('/me/purchases: 200', mine.status === 200, `${mine.status}`);
} else console.log('      (set VIAVIA_TOKEN to also check /me and /me/purchases with a real account)');

console.log(failed ? `\n${failed} check(s) failed` : '\nAll passed');
process.exit(failed ? 1 : 0);
