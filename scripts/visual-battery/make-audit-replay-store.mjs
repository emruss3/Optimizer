import { readFile, writeFile } from 'node:fs/promises';

const dest = process.argv[2];
if (!dest) throw new Error('Pass an output path for the temporary mock store');
const read = async relative => JSON.parse(await readFile(new URL(relative, import.meta.url), 'utf8'));
const store = await read('./fixtures/mock_store.json');
// Preserve the historical replay. Overlay the newer apartment captures in
// a separate store so differences between fixture vintages remain visible.
for (const [id, name] of [[660125,'mt-view-dec08-court'],[488278,'meharry-dec08-frontage']]) {
  const captured = await read(`../../src/features/site-plan/render3d/__fixtures__/${name}.json`);
  const key = `rpc:fn_generate_mf_site_plan_v2:${id}:multifamily`;
  store[key] = {...store[key], ...captured.plan};
  store[`rpc:fn_parcel_topo:${id}:`] = captured.topo;
}
await writeFile(dest, JSON.stringify(store));
