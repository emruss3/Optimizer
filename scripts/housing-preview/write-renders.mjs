// Run the app's Vite server and use a Chromium installation from Playwright.
// BASE_URL and CHROMIUM_PATH can select the server and the local browser.
import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const base = process.env.BASE_URL || 'http://127.0.0.1:5199';
const proofRoot = process.env.HOUSING_RENDER_PROOF_DIR;
if (proofRoot && !process.env.HOUSING_RENDER_OUTPUT) throw new Error('Set HOUSING_RENDER_OUTPUT to a scratch directory for offline proofs.');
const out = resolve(process.env.HOUSING_RENDER_OUTPUT || 'public/home-designs/model-v1');
const defaultManifest = resolve('src/features/site-plan/housing/modelPreviewManifest.json');
if (proofRoot && (out === resolve('public/home-designs/model-v1') || (process.env.HOUSING_RENDER_MANIFEST && resolve(process.env.HOUSING_RENDER_MANIFEST) === defaultManifest)))
  throw new Error('Offline proofs cannot overwrite the published catalog.');
await mkdir(out, { recursive: true });
const manifestPath = resolve(process.env.HOUSING_RENDER_MANIFEST ??
  (process.env.HOUSING_RENDER_OUTPUT ? resolve(out, 'manifest.json') : 'src/features/site-plan/housing/modelPreviewManifest.json'));
let previous = {};
try {
  const parsed = JSON.parse(await readFile(manifestPath, 'utf8'));
  if (parsed.schemaVersion !== 1) throw new Error('Unsupported home capture manifest');
  previous = parsed.models;
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
const browser = await chromium.launch({
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--disable-dev-shm-usage'],
});
try {
  const page = await browser.newPage();
  page.on('pageerror', error => console.error(error));
  const trace = process.env.HOUSING_RENDER_TRACE === '1';
  if (trace) page.on('console', msg => { if (msg.text().startsWith('[housing-capture]')) console.log(msg.text()); });
  await page.goto(base + '/scripts/housing-preview/index.html' + (trace ? '?trace' : ''), { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => typeof window.captureHomeModel === 'function', null, { timeout: 45000 });
  const ids = process.argv.length > 2 ? process.argv.slice(2) : await page.evaluate(() => window.catalogIds);
  const assets = new Map();
  const scratch = out !== resolve('public/home-designs/model-v1') && manifestPath !== defaultManifest;
  const flush = async () => {
    for (const [file, bytes] of assets) await writeFile(resolve(out, file), bytes);
    assets.clear();
    await writeFile(manifestPath, JSON.stringify({ schemaVersion: 1, models: Object.fromEntries(Object.entries(models).sort(([a], [b]) => a.localeCompare(b))) }, null, 2) + '\n');
  };
  const models = { ...previous };
  for (const id of ids) {
    const { pictures, proof, assemblySlabs, floors, fingerprint, revision, width, height } = await page.evaluate(({ id, offline }) => window.captureHomeModel(id, offline), { id, offline: !!proofRoot });
    if (!fingerprint || !revision || !pictures.front || !pictures.rear) throw new Error('Incomplete model receipt for ' + id);
    const views = {};
    for (const [view, url] of Object.entries(pictures)) {
      if (!url.startsWith('data:image/webp;base64,')) throw new Error('Non-WebP render for ' + id);
      const bytes = Buffer.from(url.split(',')[1], 'base64');
      assets.set(id + '-' + view + '.webp', bytes);
      views[view] = { sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length };
    }
    if (proofRoot) {
      if (!proof?.glbBase64 || !proof.jobs.front || !proof.jobs.rear) throw new Error('Incomplete offline proof ' + id);
      const glb = Buffer.from(proof.glbBase64, 'base64');
      const hash = createHash('sha256').update(glb).digest('hex');
      for (const [angle, job] of Object.entries(proof.jobs)) {
        if (job.glb.sha256 !== hash || job.glb.bytes !== glb.byteLength) throw new Error('Scene bytes do not match their receipt ' + id);
        const folder = resolve(proofRoot, id, angle);
        await mkdir(folder, { recursive: true });
        await writeFile(resolve(folder, 'scene.glb'), glb);
        await writeFile(resolve(folder, 'render-job.json'), JSON.stringify(job, null, 2));
      }
    }
    models[id] = { fingerprint, revision, width, height, views };
    if (scratch) await flush();
    console.log(id, floors + ' floors, ' + assemblySlabs + ' model pieces, front and rear');
  }
  // Under public/, write only after capture to avoid reloading Vite mid-run.
  if (!scratch) await flush();
} finally {
  await browser.close();
}
