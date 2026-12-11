// Probe the deployed same-origin route. No user credentials or saved-option writes.
import assert from 'node:assert/strict';

const app = new URL(process.env.APP_URL || 'https://optimizer-omega-three.vercel.app');
const route = new URL('/api/public-planner', app);
async function read(call, args) {
  const start = Date.now();
  const response = await fetch(route, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ call, args }), signal: AbortSignal.timeout(24_000),
  });
  const data = await response.json().catch(() => null);
  assert.ok(response.ok, `${call}: HTTP ${response.status}, ${data?.message ?? 'no JSON'}`);
  return { data, ms: Date.now() - start };
}

for (const [p_query, id] of [
  ['3004 Brightwood Ave', 594571], ['11708002800', 594571], ['2700 W Heiman St', 554126],
  ['5525 Mt View Rd', 660125], ['1710 Meharry Blvd', 488278],
]) {
  const { data, ms } = await read('find_planner_parcels', { p_query, p_limit: 10 });
  assert.ok(Array.isArray(data) && data.some(p => p.ogc_fid === id), `${p_query} did not return ${id}`);
  console.log(`Lookup ${id}: ${ms} ms`);
}

const exact = await read('parcel_by_id', { p_ogc_fid: 594571 });
assert.equal(exact.data?.[0]?.ogc_fid, 594571);
console.log(`Exact ID 594571: ${exact.ms} ms`);

const parcel = await read('get_parcel_by_id', { p_ogc_fid: 594571 });
assert.ok((Array.isArray(parcel.data) ? parcel.data[0] : parcel.data)?.geometry, 'Brightwood parcel geometry is missing');
const pricing = await read('fn_plan_financials_app', {
  p_ogc_fid: 594571, p_plan: { product: 'sfd', n_homes: 1, home_sf: 1800 }, p_opt: {},
});
assert.equal(pricing.data?.available, true);
assert.equal(pricing.data?.units, 1);
console.log(`Single-home pricing API control: ${pricing.ms} ms (not a drawn-plan receipt)`);
