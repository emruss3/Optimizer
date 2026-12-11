import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';

// Run against the local fixture app. Google and Esri are intercepted with
// synthetic content, so no real key, imagery, or provider call is needed.
const out = process.env.SHOTS_DIR ?? '/tmp/pp-google-3d-smoke';
await mkdir(out, { recursive: true });
const shot = name => path.join(out, name);

const lon = -86.76, lat = 36.18;
const radians = x => x * Math.PI / 180;
const p = radians(lat), l = radians(lon), c = Math.cos(p), s = Math.sin(p), cl = Math.cos(l), sl = Math.sin(l);
const n = 6378137 / Math.sqrt(1 - .0066943799901413165 * s * s);
const center = [(n + 140) * c * cl, (n + 140) * c * sl, (n * (1 - .0066943799901413165) + 140) * s];
const ecefFromEnu = [-sl, cl, 0, 0, -s * cl, -s * sl, c, 0, c * cl, c * sl, s, 0, ...center, 1];
const radius = 20000;
const tile = {
  asset: { version: '1.1' }, geometricError: 0,
  root: { boundingVolume: { sphere: [0, 0, 0, radius * 1.5] }, geometricError: 0,
    transform: ecefFromEnu, refine: 'REPLACE', content: { uri: 'fixture.gltf?session=local-fixture' } },
};
const verts = Buffer.from(new Float32Array([-radius, 0, -radius, -radius, 0, radius, radius, 0, radius, -radius, 0, -radius, radius, 0, radius, radius, 0, -radius]).buffer);
const gltf = {
  asset: { version: '2.0', copyright: 'Synthetic test data' },
  extensionsUsed: ['KHR_materials_unlit'],
  buffers: [{ byteLength: verts.length, uri: 'data:application/octet-stream;base64,' + verts.toString('base64') }],
  bufferViews: [{ buffer: 0, byteLength: verts.length, target: 34962 }],
  accessors: [{ bufferView: 0, componentType: 5126, count: 6, type: 'VEC3', min: [-radius,0,-radius], max: [radius,0,radius] }],
  materials: [{ doubleSided: true, extensions: { KHR_materials_unlit: {} }, pbrMetallicRoughness: { baseColorFactor: [0.08,0.28,0.16,1] } }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }], nodes: [{ mesh: 0 }], scenes: [{ nodes: [0] }], scene: 0,
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 820 }, acceptDownloads: true });
const importantErrors = [];
page.on('console', m => { if (/THREE.WebGLProgram|Shader Error|Failed to load tile|GoogleCloudAuth/.test(m.text())) importantErrors.push(m.text()); });
page.on('pageerror', err => importantErrors.push(err.message));
let rootRequests = 0, exportImageryRequests = 0, reject = false;
await page.route('https://tile.googleapis.com/**', async r => {
  const path = new URL(r.request().url()).pathname;
  if (path.endsWith('/root.json')) {
    rootRequests++;
    await r.fulfill(reject ? { status: 403, json: {} } : { json: tile });
    return;
  }
  await r.fulfill({ json: gltf });
});
await page.route('https://services.arcgisonline.com/**', async r => {
  exportImageryRequests++;
  await r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><rect width="1024" height="1024" fill="#556648"/></svg>' });
});
try {
  await page.goto('http://localhost:5200/?projectTab=planner', {waitUntil:'domcontentloaded'});
  const trial = page.getByTestId('landing-start').first();
  await trial.waitFor({ timeout: 15000 }).catch(() => {});
  if (await trial.isVisible()) await trial.click();
  const skip = page.getByText('Skip Tour').first();
  await skip.waitFor({ timeout: 5000 }).catch(() => {});
  if (await skip.isVisible()) await skip.click();
  await page.evaluate(() => document.dispatchEvent(new CustomEvent('openParcelDrawer', { detail: {ogc_fid:469303,address:'535 MAIN ST',zoning:'MUG-A'} })));
  await page.getByText('Site Planner', {exact:true}).first().click({timeout:15000});
  await page.waitForSelector('canvas[data-export="site-plan"]', {timeout:45000});
  await page.getByText('3D Massing', {exact:true}).first().click({timeout:15000});
  await page.waitForSelector('[data-testid="massing-3d"][data-ready="true"]', {timeout:120000});
  console.log('Parcel 469303 rendered; opening surroundings control');
  const scope = page.getByTestId('massing-3d');
  const selector = page.getByTestId('render-surroundings');
  assert.equal(rootRequests, 0);
  await scope.screenshot({path:shot('illustrated.png'), timeout:90000});
  await page.getByTestId('render-scene').click(); // Surroundings is in the toolbar's Scene panel
  assert.deepEqual(await selector.locator('option').allTextContents(), ['Illustrated', 'Google 3D']);
  assert.equal(exportImageryRequests, 0);
  await selector.selectOption('google');
  await page.waitForSelector('[data-testid="massing-3d"][data-google-status="ready"]', {timeout:90000});
  assert.match(await page.getByTestId('google-3d-attribution').innerText(), /Synthetic test data/);
  await scope.screenshot({path:shot('google-aerial-synthetic.png'), timeout:90000});
  await page.keyboard.press('Escape');
  await page.getByTestId('render-views').click();
  await page.getByTestId('camera-street').click();
  await scope.screenshot({path:shot('google-street-synthetic.png'), timeout:90000});
  assert.equal(rootRequests, 1);
  const downloadPromise = page.waitForEvent('download', {timeout:90000});
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('pp:save-3d-image', { detail: { fileName: 'fallback.png' } })));
  const download = await downloadPromise;
  await download.saveAs(shot('google-export-fallback.png'));
  if (process.env.CHECK_NATIVE_4K === '1') {
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('pp:render-action', { detail: '4k' })));
    const native = page.waitForEvent('download', { timeout: 120000 });
    await page.getByTestId('render-native-4k').click({ timeout: 90000 });
    await (await native).saveAs(shot('native-4k.png'));
    const png = await readFile(shot('native-4k.png'));
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [3840, 2160]);
    await page.getByRole('button', { name: 'Close 4K render' }).click();
  }
  assert.equal(rootRequests, 1);
  assert.deepEqual(importantErrors, []);
  const exportRequestsBeforeRetry = exportImageryRequests;
  reject = true;
  await selector.selectOption('illustrated');
  await page.waitForSelector('[data-testid="massing-3d"][data-google-status="off"]');
  await selector.selectOption('google');
  await page.waitForSelector('[data-testid="massing-3d"][data-google-status="error"][data-satellite="off"]', {timeout:90000});
  // The auth plugin can retry a denied root once before falling back.
  assert.ok(rootRequests >= 2);
  assert.equal(await selector.inputValue(), 'illustrated');
  assert.equal(exportImageryRequests, exportRequestsBeforeRetry);
  console.log('PASS: Google request opt-in/reuse, synthetic aerial and street, tile attribution, export fallback, and denied-request fallback');
} catch (error) {
  await page.screenshot({path:shot('browser-failure.png'), timeout:10000}).catch(() => {});
  console.log({rootRequests, importantErrors, text: ((await page.getByTestId('massing-3d').textContent({timeout:3000}).catch(() => '')) ?? '').slice(0,1300)});
  throw error;
} finally { await browser.close(); }
