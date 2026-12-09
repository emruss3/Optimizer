import { chromium } from 'playwright';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { read3dReadiness } from './observe-3d.mjs';

// Run against a pinned candidate. The script opens reports, changes only local
// assumptions and never clicks Save. Historical visual fixtures are separate.
const fixture = JSON.parse(await readFile(new URL('./fixtures/mt-view-dec08-publication.json', import.meta.url), 'utf8'));
const url = process.env.BATTERY_URL;
if (!url) throw new Error('Set BATTERY_URL to the candidate app');
const out = path.resolve(process.env.SHOTS_DIR ?? 'mt-view-release');
const mode = process.env.MT_WEBGL ?? 'disabled';
if (!['disabled', 'hardware', 'software', 'context-loss'].includes(mode)) throw new Error('Unknown MT_WEBGL mode');
const repetitions = Number(process.env.MT_RUNS ?? (mode === 'hardware' ? 5 : 1));
const view = process.env.MT_VIEWPORT === 'wide' ? { width: 1920, height: 1080 } : { width: 1366, height: 900 };
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  headless: process.env.MT_HEADED !== '1',
  args: mode === 'disabled' ? ['--disable-webgl'] : mode === 'software' || (mode === 'context-loss' && process.env.MT_CONTEXT_SOFTWARE === '1') ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [],
});
const results = [];
const label = { multifamily: 'apartment', neighborhood: 'townhome' };
const timeout = 60_000;
await mkdir(out, { recursive: true });

for (let i = 0; i < repetitions; i++) {
  const ctx = await browser.newContext({ viewport: view, acceptDownloads: true });
  await ctx.addInitScript(() => localStorage.setItem('pp.inspector', 'open'));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const t = id => page.getByTestId(id);
  const result = { mode, viewport: view, options: {}, errors };
  results.push(result);
  const waitAttr = (id, key, value) => page.waitForFunction(([testId, attr, expected]) =>
    document.querySelector(`[data-testid="${testId}"]`)?.getAttribute(attr) === expected, [id, key, value], { timeout });
  const workspaceTab = async tab => {
    await t(`project-tab-${tab}`).click({ timeout });
    await waitAttr('site-workspace', 'data-project-tab', tab);
  };
  const plan = async kind => {
    const expected = fixture[label[kind]];
    const button = t(`layout-option-${kind}`);
    const inspector = t('inspector-toggle');
    if (await inspector.getAttribute('aria-expanded') === 'false') await inspector.click();
    if (await button.getAttribute('aria-checked', { timeout }) !== 'true') await button.click({ timeout });
    await waitAttr(`layout-option-${kind}`, 'aria-checked', 'true');
    await page.waitForFunction(({ revision, units, kind }) =>
      document.querySelector('[data-testid="project-footer"]')?.textContent?.includes(revision)
      && new RegExp(`\\b${units} ${kind === 'multifamily' ? 'apartments' : 'townhomes'}\\b`, 'i')
        .test(document.querySelector('[data-testid="planner-headline"]')?.textContent ?? ''),
    { revision: expected.revision, units: expected.program.units, kind }, { timeout });
    return expected;
  };
  const saveFile = async (button, folder) => {
    await mkdir(folder, { recursive: true });
    const download = page.waitForEvent('download', { timeout: 60_000 });
    await button.click({ timeout });
    const file = await download;
    const name = file.suggestedFilename();
    await file.saveAs(path.join(folder, name));
    return name;
  };
  const docs = async (expected, name, entry) => {
    await workspaceTab('documents');
    const folder = path.join(out, `${i + 1}-${name}`);
    entry.xlsx = await saveFile(t('documents-export-workbook'), folder);
    entry.pptx = await saveFile(t('documents-om-generate'), folder);
    assert.match(entry.pptx, new RegExp(`rev-${expected.revision}-case-[a-f0-9]{8}`));
    assert.ok(entry.xlsx.includes(entry.pptx.match(/rev-[a-f0-9]+-case-[a-f0-9]+/)[0]), 'XLSX and PPTX filenames must share the revision and pricing receipt');
    entry.media = await t('documents-media-manifest').innerText({ timeout });
    await t('documents-preview-draft').click({ timeout });
    await t('documents-om-preview-print').waitFor({ timeout });
    entry.pages = await page.locator('.om-print-page').count();
    const deckArchive = await JSZip.loadAsync(await readFile(path.join(folder, entry.pptx)));
    const slideCount = Object.keys(deckArchive.files).filter(name => /^ppt\/slides\/slide\d+\.xml$/.test(name)).length;
    assert.equal(entry.pages, slideCount, 'Preview PDF and PPTX must contain the same published slides');
    if (mode === 'disabled') assert.equal(entry.pages, expected.publication.pages);
    const cover = await page.locator('.om-print-page').first().innerText();
    assert.ok(cover.includes(expected.revision) && cover.includes(entry.pptx.match(/case-([a-f0-9]{8})/)[1]));
    entry.pdf = entry.pptx.replace(/\.pptx$/, '.pdf');
    await page.pdf({ path: path.join(folder, entry.pdf), preferCSSPageSize: true, printBackground: true });
    await t('documents-om-preview-close').click();
    await workspaceTab('planner');
  };
  const render = async (name, entry) => {
    const samples = [];
    for (const phase of mode === 'disabled' || mode === 'context-loss' ? ['cold'] : ['cold', 'warm']) {
      const start = Date.now();
      await page.getByRole('button', { name: '3D Massing', exact: true }).click({ timeout });
      const state = await page.waitForFunction(read3dReadiness, null, { timeout: 120_000, polling: 250 }).then(h => h.jsonValue());
      const firstUsableMs = Date.now() - start;
      if (mode === 'disabled') {
        assert.equal(state, 'no-webgl');
        await t('massing-no-webgl').getByRole('button', { name: /back to 2d/i }).click();
      } else {
        assert.equal(state, 'ready');
        const canvas = t('massing-3d').locator('canvas').first();
        const gpu = await canvas.evaluate(node => {
          const gl = node.getContext('webgl2');
          const e = gl?.getExtension('WEBGL_debug_renderer_info');
          return e ? String(gl.getParameter(e.UNMASKED_RENDERER_WEBGL)) : null;
        });
        if (mode === 'hardware') assert.ok(gpu && !/swiftshader|llvmpipe|softpipe|software|basic render/i.test(gpu), 'Hardware run requires identified hardware WebGL');
        if (mode === 'context-loss') {
          assert.equal(await canvas.evaluate(node => {
            const ext = node.getContext('webgl2')?.getExtension('WEBGL_lose_context');
            ext?.loseContext();
            return !!ext;
          }), true);
          await t('massing-unavailable').getByRole('button', { name: /back to 2d/i }).click({ timeout });
        } else {
          const bounds = await canvas.boundingBox();
          assert.ok(bounds);
          await page.evaluate(() => {
            window.__mtOrbit = { active: true, last: performance.now(), intervals: [] };
            const sample = time => {
              const s = window.__mtOrbit;
              if (!s.active) return;
              s.intervals.push(time - s.last);
              s.last = time;
              requestAnimationFrame(sample);
            };
            requestAnimationFrame(sample);
          });
          const x = bounds.x + bounds.width * .53, y = bounds.y + bounds.height * .55;
          await page.mouse.move(x, y);
          await page.mouse.down();
          try {
            for (let n = 1; n <= 24; n++) await page.mouse.move(x + n * 4, y - n);
          } finally { await page.mouse.up(); }
          const maxFrameMs = await page.evaluate(() => {
            window.__mtOrbit.active = false;
            return Math.max(0, ...window.__mtOrbit.intervals, performance.now() - window.__mtOrbit.last);
          });
          samples.push({ phase, state, gpu, firstUsableMs, maxFrameMs });
          if (phase === 'warm') {
            for (const key of ['iso', 'street', 'site-drive', 'approach']) {
              if (!await t(`camera-${key}`).isVisible()) continue;
              await t(`camera-${key}`).click();
              await page.waitForTimeout(500);
              const camera = await t('camera-label').innerText();
              (entry.cameras ??= {})[key] = camera;
              await t('massing-3d').screenshot({ path: path.join(out, `${i + 1}-${name}-${key}.png`), timeout });
            }
            if (await t('camera-section').isVisible()) {
              await t('camera-section').click();
              await page.locator('svg[data-sheet="A-03"]').first().waitFor({ timeout });
              await page.screenshot({ path: path.join(out, `${i + 1}-${name}-section.png`), timeout });
              await t('exhibit-sheets').getByRole('button', { name: 'Close sheets', exact: true }).click();
            }
          }
          await page.getByRole('button', { name: '2D Plan', exact: true }).click({ timeout });
        }
        if (mode === 'context-loss') samples.push({ phase, state, firstUsableMs, gpu, contextLost: true });
      }
      if (mode === 'disabled') samples.push({ phase, state, firstUsableMs });
      await page.locator('canvas[data-export="site-plan"]').waitFor({ timeout });
    }
    entry.render = samples;
  };
  try {
    await page.goto(new URL('/?projectTab=planner', url).href, { waitUntil: 'domcontentloaded', timeout });
    if (await t('landing-start').first().isVisible()) await t('landing-start').first().click();
    if (await page.getByText('Skip Tour').first().isVisible()) await page.getByText('Skip Tour').first().click();
    await page.evaluate(parcel => document.dispatchEvent(new CustomEvent('openParcelDrawer', {
      detail: { ogc_fid: parcel.plannerId, address: parcel.address, zoning: parcel.zoning },
    })), fixture.parcel);
    await page.getByText('Site Planner', { exact: true }).first().click({ timeout });
    result.build = await page.locator('[title="Build (commit · UTC time)"]').textContent({ timeout });
    if (process.env.MT_BUILD) assert.ok(result.build.startsWith(process.env.MT_BUILD), 'Unexpected build stamp');
    for (const kind of ['multifamily', 'neighborhood']) {
      const expected = await plan(kind);
      const name = label[kind], entry = result.options[name] = { revision: expected.revision };
      entry.summary = await t('planner-summary').evaluate(node => ({
        text: node.textContent, clientWidth: node.clientWidth, scrollWidth: node.scrollWidth,
      }));
      assert.ok(entry.summary.scrollWidth <= entry.summary.clientWidth + 1, 'Headline metrics overflow the planner summary');
      assert.doesNotMatch(entry.summary.text, /counts differ/i);
      await render(name, entry);
      await workspaceTab('financials');
      const kpiId = kind === 'multifamily' ? 'fin5-kpis' : 'fs-kpis';
      entry.financials = await t(kpiId).innerText({ timeout });
      await docs(expected, name, entry);
      if (kind === 'multifamily' && process.env.MT_VERIFY_OVERRIDE === '1') {
        await workspaceTab('financials');
        await t('fin5-tab-development-budget').click();
        const input = t('fin5-input-hard_cost_psf');
        const base = Number((await input.inputValue({ timeout })).replace(/[^\d.]/g, ''));
        assert.ok(base > 0);
        await input.fill(String(base + 25));
        await input.press('Tab');
        await t('fin5-tab-summary').click();
        const edit = result.options.apartmentOverride = { revision: expected.revision, financials: await t(kpiId).innerText() };
        assert.notEqual(edit.financials, entry.financials);
        await docs(expected, 'apartment-override', edit);
        assert.notEqual(edit.pptx, entry.pptx, 'An input edit must change the pricing receipt');
        await workspaceTab('financials');
        await t('fin5-tab-development-budget').click();
        await t('fin5-reset-hard_cost_psf').click();
        await t('fin5-tab-summary').click();
        assert.equal(await t(kpiId).innerText(), entry.financials);
        await workspaceTab('planner');
      }
    }
    const restored = await plan('multifamily');
    await workspaceTab('financials');
    await t('fin5-kpis').waitFor({ timeout });
    assert.equal(await t('fin5-kpis').innerText(), result.options.apartment.financials);
    result.restored = restored.revision;
    assert.deepEqual(errors, []);
  } catch (error) {
    result.error = String(error);
    process.exitCode = 1;
  } finally {
    await ctx.close();
    await writeFile(path.join(out, 'results.json'), JSON.stringify(results, null, 2));
  }
}
if (mode === 'hardware') {
  const values = results.flatMap(r => Object.values(r.options).flatMap(o => o.render ?? []));
  const elapsed = values.map(x => x.firstUsableMs).sort((a, b) => a - b);
  const p95 = elapsed[Math.ceil(.95 * elapsed.length) - 1];
  const warmMax = Math.max(0, ...values.filter(x => x.phase === 'warm').map(x => x.maxFrameMs));
  console.log(JSON.stringify({ p95, warmMax, samples: values.length }));
  if (values.length !== repetitions * 4 || !(p95 <= 8000) || warmMax > 1000) process.exitCode = 1;
}
await browser.close();
