// LIVE contract check of SkyStop's API (docs/integration/skystop-v1.yaml) on a deployed URL. Read-only: GET requests
// only, no data is written. Also checks the vercel.json rewrite (app paths load the SPA, /api/* does not).
// The key is read from the environment and never printed.
// Usage: CITY_ACCESS_API_KEY=… BASE=https://skystop.vercel.app node tests/contract/skystop-live.mjs
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

const BASE = (process.env.BASE || 'https://skystop.vercel.app').replace(/\/+$/, '');
const KEY = process.env.CITY_ACCESS_API_KEY;
if (!KEY) { console.error('Set CITY_ACCESS_API_KEY in the environment (the same value as in Vercel).'); process.exit(2); }

const contract = parse(readFileSync(new URL('../../docs/integration/skystop-v1.yaml', import.meta.url), 'utf8'));
const ajv = new Ajv2020({ strict: false, allErrors: true });
addFormats.default(ajv);
ajv.addSchema({ $id: 'skystop', components: contract.components }, 'skystop');
const valid = (schema, data) => { const v = ajv.getSchema(`skystop#/components/schemas/${schema}`); return v(data) ? '' : ajv.errorsText(v.errors); };

let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? '  -> ' + detail : ''}`); };
const get = async (path, headers = {}) => {
  const t0 = Date.now();
  const r = await fetch(BASE + path, { headers, redirect: 'manual' });
  const text = await r.text();
  let body; try { body = JSON.parse(text); } catch { body = undefined; }
  return { status: r.status, headers: r.headers, body, text, ms: Date.now() - t0 };
};
const withKey = { 'X-Api-Key': KEY };
const common = (name, r) => {
  check(`${name}: API-Version: 1`, r.headers.get('api-version') === '1', String(r.headers.get('api-version')));
  check(`${name}: no CORS header (server to server)`, r.headers.get('access-control-allow-origin') === null);
};
const errorCase = async (name, path, headers, status, code) => {
  const r = await get(path, headers);
  check(`${name}: ${status} ${code}`, r.status === status && r.body?.error?.code === code, `${r.status} ${r.body?.error?.code ?? r.text.slice(0, 80)}`);
  check(`${name}: Error schema`, valid('Error', r.body) === '', valid('Error', r.body));
  common(name, r);
};

console.log(`SkyStop API live check against ${BASE}/api/v1\n`);
const h = await get('/api/v1/health');
check('health: 200', h.status === 200, `${h.status} ${h.text.slice(0, 80)}`);
check('health: Health schema', valid('Health', h.body) === '', valid('Health', h.body));
common('health', h);
console.log(`      (${h.ms} ms)`);

for (const iata of ['SIN', 'LIS', 'LHR', 'DXB']) {
  const r = await get(`/api/v1/airports/${iata}/city-access`, withKey);
  check(`${iata}: 200`, r.status === 200, `${r.status} ${r.text.slice(0, 80)}`);
  check(`${iata}: CityAccess schema`, valid('CityAccess', r.body) === '', valid('CityAccess', r.body));
  check(`${iata}: airport.iata matches`, r.body?.airport?.iata === iata);
  common(iata, r);
}

await errorCase('no key', '/api/v1/airports/SIN/city-access', {}, 401, 'invalid_api_key');
await errorCase('wrong key', '/api/v1/airports/SIN/city-access', { 'X-Api-Key': 'not-the-key' }, 401, 'invalid_api_key');
await errorCase('lower-case iata', '/api/v1/airports/sin/city-access', withKey, 400, 'invalid_param');
await errorCase('four letters', '/api/v1/airports/SING/city-access', withKey, 400, 'invalid_param');
await errorCase('unsupported airport', '/api/v1/airports/CDG/city-access', withKey, 404, 'airport_not_supported');

// vercel.json: app paths load the single-page app; /api/* is never rewritten to it
const cb = await get('/connect/viavia/callback');
check('rewrite: /connect/viavia/callback loads the app (200 HTML)', cb.status === 200 && /<div id="root"|<!doctype html/i.test(cb.text), `${cb.status}`);
check('rewrite: /api/v1/health is JSON, not the app', h.body !== undefined && !/<!doctype html/i.test(h.text));

console.log(`\n${failed ? `${failed} FAILED` : 'All passed'}`);
process.exit(failed ? 1 : 0);
