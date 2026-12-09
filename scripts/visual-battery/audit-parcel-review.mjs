import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { chromium } from 'playwright';
import JSZip from 'jszip';
import ExcelJS from 'exceljs';

const app = process.env.BATTERY_URL;
if (!app) throw new Error('Set BATTERY_URL to a pinned deployment or the local fixture build');
const out = process.env.SHOTS_DIR ?? 'audit-parcel-review';
const mode = process.env.AUDIT_WEBGL ?? 'software';
if (!['software', 'disabled', 'context-loss', 'hardware'].includes(mode)) throw new Error('Unknown AUDIT_WEBGL mode');
const viewport = process.env.AUDIT_WIDE === '1' ? { width:1920, height:1080 } : { width:1366, height:900 };
const parcels = [
  { id:660125, address:'5525 MT VIEW RD', zoning:'RM15', key:'mt-view', layout:true },
  { id:488278, address:'1710 MEHARRY BLVD', zoning:'RM20', key:'meharry', layout:true },
  { id:682644, address:'4701 BOWFIELD DR', zoning:'R8', key:'bowfield', layout:false },
].filter(p => !process.env.AUDIT_PARCEL || process.env.AUDIT_PARCEL === p.key);
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  headless: true,
  args: mode === 'disabled' ? ['--disable-webgl'] : mode === 'hardware' ? [] : ['--use-angle=swiftshader','--enable-unsafe-swiftshader'],
});
const timeout = Number(process.env.AUDIT_TIMEOUT_MS ?? 75_000);
await mkdir(out, { recursive:true });
const report = { mode, viewport, parcels:[] };
const shot = (page, p, name) => process.env.AUDIT_SCREENSHOTS === '0' ? Promise.resolve() : page.screenshot({ path:join(out,`${p.key}-${name}.png`), timeout:25_000 });
try {
  for (const p of parcels) {
    const context = await browser.newContext({ viewport, acceptDownloads:true });
    const page = await context.newPage();
    const item = { ...p, errors:[] };
    page.on('crash', () => item.errors.push('Browser rendering process crashed'));
    report.parcels.push(item);
    page.on('pageerror', e => item.errors.push(e.message));
    const t = id => page.getByTestId(id);
    const tab = name => t(`project-tab-${name}`).click({ timeout });
    const footer = () => t('project-footer').innerText({ timeout });
    const waitDrawn = () => page.waitForFunction(() =>
      /\d+ (apartments|lots|townhomes)/i.test(document.querySelector('[data-testid="planner-headline"]')?.textContent ?? ''), null, { timeout });
    const view3d = () => page.getByRole('button', { name:'3D Massing', exact:true }).click({ timeout });
    try {
      await page.goto(new URL('/?projectTab=planner', app).href, { waitUntil:'domcontentloaded', timeout });
      if (await t('landing-start').first().isVisible()) await t('landing-start').first().click();
      if (await page.getByText('Skip Tour', { exact:true }).first().isVisible()) await page.getByText('Skip Tour', { exact:true }).first().click();
      await page.evaluate(({id,address,zoning}) => document.dispatchEvent(new CustomEvent('openParcelDrawer', {
        detail:{ ogc_fid:id, address, zoning, openPlanner:true },
      })), p);
      await t('site-workspace').waitFor({ timeout });
      await waitDrawn();
      if (p.layout) {
        const toggle = t('inspector-toggle');
        if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
        const apartments = t('layout-option-multifamily');
        await apartments.waitFor({ timeout });
        if (await apartments.getAttribute('aria-checked') !== 'true') await apartments.click();
        await page.waitForFunction(() =>
          /\d+ apartments/i.test(document.querySelector('[data-testid="planner-headline"]')?.textContent ?? ''), null, { timeout });
        if (await toggle.getAttribute('aria-expanded') === 'true') await toggle.click();
      }
      item.build = await page.locator('[title="Build (commit · UTC time)"]').first().textContent();
      item.revision = await footer();
      item.defaultPlan = await t('planner-headline').innerText();
      item.scroll = await page.evaluate(() => {
        const rail = document.querySelector('[data-testid="planner-inspector"]');
        const root = document.querySelector('[data-testid="site-workspace"]');
        return { viewport:innerWidth, document:document.documentElement.scrollWidth,
          workspace:root ? root.scrollWidth - root.clientWidth : null,
          inspector:rail ? rail.scrollWidth - rail.clientWidth : null };
      });
      assert.ok(item.scroll.document <= viewport.width + 2, 'Document overflows horizontally');
      assert.ok((item.scroll.workspace ?? 0) <= 2, 'Workspace overflows horizontally');
      await shot(page, p, 'review-2d');
      if (p.key === 'mt-view' && process.env.AUDIT_MT_VIEW_DRAFT === '1') {
        await t('mt-view-street-entry-draft').click({ timeout });
        const dialog = t('mt-view-draft-dialog');
        const d = id => dialog.getByTestId(id);
        await dialog.waitFor({ timeout });
        assert.equal(await dialog.getAttribute('data-draft'), '8108ff30');
        assert.match(await d('mt-view-draft-count').innerText(), /^2 of 2 entrances/);
        assert.match(await dialog.innerText(), /Existing public sidewalk and driveway crossing are unverified/);
        const sections = await d('mt-view-draft-entry-section').allTextContents();
        assert.equal(sections.length, 2);
        assert.match(sections[0], /1.53% running.*0.33% cross/);
        assert.match(sections[1], /3.72% running.*1.46% cross/);
        item.draft = { sections };
        await shot(page, p, 'street-entry-sections');
        await d('mt-view-draft-3d').click({ timeout });
        if (mode === 'disabled') {
          await d('mt-view-draft-no-3d').getByRole('button', { name: /back to plan/i }).click({ timeout });
        } else {
          const draft3d = dialog.locator('[data-testid="massing-3d"][data-ready="true"]');
          await draft3d.waitFor({ timeout });
          assert.match(await draft3d.getAttribute('data-scene-key'), /660125\|street-entry-study:8108ff30$/);
          const both = dialog.getByRole('button', { name: 'Both entries', exact: true });
          await both.click({ timeout });
          await shot(page, p, 'street-entry-3d');
          await d('camera-grade-evidence').click({ timeout });
          const evidence = d('finished-walking-surfaces');
          assert.equal((await evidence.innerText()).match(/Protected route to mapped frontage/g)?.length, 2);
          assert.match(await evidence.innerText(), /Frontage gap remains/);
          item.draft.model = await evidence.innerText();
          if (mode === 'context-loss') {
            assert.equal(await draft3d.locator('canvas').first().evaluate(cv => {
              const ext = cv.getContext('webgl2')?.getExtension('WEBGL_lose_context');
              ext?.loseContext(); return !!ext;
            }), true);
            await d('mt-view-draft-no-3d').getByRole('button', { name: /back to plan/i }).click({ timeout });
          } else await d('mt-view-draft-section').click({ timeout });
        }
        assert.equal(await d('mt-view-draft-entry-section').count(), 2);
        await d('mt-view-draft-close').click({ timeout });
        await dialog.waitFor({ state: 'detached', timeout });
        assert.equal(await footer(), item.revision, 'Reviewing the concept changed the active option');
        assert.equal(await t('planner-headline').innerText(), item.defaultPlan);
        if (process.env.AUDIT_MT_VIEW_DRAFT_ONLY === '1') {
          assert.deepEqual(item.errors, []);
          console.log(p.key, 'street-entry draft passed');
          await writeFile(join(out, 'audit.json'), JSON.stringify(report, null, 2));
          continue;
        }
      }
      const start = Date.now();
      await view3d();
      if (mode === 'disabled') {
        await t('massing-no-webgl').getByRole('button', { name:/back to 2d/i }).click({ timeout });
      } else {
        const model = page.locator('[data-testid="massing-3d"][data-ready="true"]');
        await model.waitFor({ timeout });
        item.firstFrameObservedMs = Date.now() - start;
        assert.equal(await model.getAttribute('data-look'), 'review');
        item.modelRevision = await model.getAttribute('data-scene-key');
        assert.equal(await footer(), item.revision, 'The selected plan changed before the 3D frame was observed');
        item.renderer = await model.locator('canvas').first().evaluate(cv => {
          const gl = cv.getContext('webgl2');
          const ext = gl?.getExtension('WEBGL_debug_renderer_info');
          return ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
        });
        if (mode === 'hardware') assert.ok(item.renderer && !/swiftshader|llvmpipe|software/i.test(item.renderer));
        await shot(page, p, 'review-3d');
        if (mode === 'context-loss') {
          assert.equal(await model.locator('canvas').first().evaluate(cv => {
            const ext = cv.getContext('webgl2')?.getExtension('WEBGL_lose_context');
            ext?.loseContext(); return !!ext;
          }), true);
          await t('massing-unavailable').getByRole('button', { name:/back to 2d/i }).click({ timeout });
        } else {
          await t('camera-grade-evidence').click({ timeout });
          const grade = page.getByRole('complementary', { name:'Grade evidence' });
          item.grade = await grade.innerText();
          if (p.layout) assert.doesNotMatch(item.grade, /Townhome 1\b/, 'The apartment view showed townhome grading');
          assert.equal(await footer(), item.revision, 'The selected plan changed while checking the grade');
          if (await t('camera-graded-entry').first().isVisible()) {
            await t('camera-graded-entry').first().click();
            await shot(page, p, 'entry');
          }
          if (await t('camera-graded-sidewalk').first().isVisible()) {
            await t('camera-graded-sidewalk').first().click();
            await shot(page, p, 'sidewalk');
          }
          // Confirm the GPU canvas is taken down while Financials has focus.
          await tab('financials');
          await t('massing-3d').waitFor({ state:'detached', timeout });
          await tab('planner');
          await page.getByRole('button', { name:'2D Plan', exact:true }).click({ timeout });
        }
      }
      if (p.layout && (mode === 'disabled' || mode === 'context-loss')) {
        const toggle = t('inspector-toggle');
        if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
        if (await t('layout-option-neighborhood').isVisible()) {
          await t('layout-option-neighborhood').click();
          await page.waitForFunction(() => /\d+ townhomes/i.test(document.querySelector('[data-testid="planner-headline"]')?.textContent ?? ''), null, { timeout });
          item.alternative = await footer();
        }
      }
      await tab('financials');
      await t('project-page').waitFor({ timeout });
      await tab('documents');
      await t('documents-om-generate').waitFor({ timeout });
      if (process.env.AUDIT_EXPORTS === '1') {
        const save = async (id) => {
          const [file] = await Promise.all([
            page.waitForEvent('download', { timeout }),
            t(id).click({ timeout }),
          ]).catch(async error => {
            const messages = await page.getByTestId(/documents-(om-error|om-blocked|workbook-detail)/).allTextContents();
            throw new Error(id + ': ' + (messages.join(' | ') || error.message), { cause: error });
          });
          const name = file.suggestedFilename();
          const path = join(out, name);
          await file.saveAs(path);
          return {name,path};
        };
        const workbook = await save('documents-export-workbook');
        const book = new ExcelJS.Workbook();
        await book.xlsx.readFile(workbook.path);
        const rentalChecks = book.getWorksheet('12 Checks');
        const checks = rentalChecks ?? book.getWorksheet('12 Tie-Out');
        assert.ok(checks, 'The selected workbook lacks its model tie-out');
        const costLabel = rentalChecks ? 'Total development cost' : 'Total cost before selling costs';
        let cost;
        checks.eachRow(row => {
          if (row.getCell(rentalChecks ? 3 : 1).value === costLabel) {
            cost = row.getCell(rentalChecks ? 5 : 2).value;
          }
        });
        assert.ok(typeof cost === 'number' && Number.isFinite(cost) && cost > 0,
          'Workbook lacks the exact development-cost control');
        const displayedCost = '$' + Math.round(cost).toLocaleString('en-US');

        if (/budget needs review/i.test(await t('documents-om-blocked').textContent({timeout:2500}).catch(() => ''))) {
          await t('documents-om-audience').selectOption('ic');
        }
        // Pin the same set of completed media for PPTX and PDF. The fixture
        // also records separately whether live 3D navigation recovers.
        await t('documents-preview-draft').click({ timeout });
        await t('documents-om-preview-close').click({ timeout });
        const deck = await save('documents-om-generate');
        const receipt = deck.name.match(/rev-[a-f0-9]+-case-[a-f0-9]{8}/)?.[0];
        assert.ok(receipt && workbook.name.includes(receipt), 'Files do not share the revision and pricing receipt');
        const archive = await JSZip.loadAsync(await readFile(deck.path));
        const slideFiles = Object.keys(archive.files).filter(name => /^ppt\/slides\/slide\d+\.xml$/.test(name));
        const slides = slideFiles.length;
        const xml = (await Promise.all(slideFiles.map(name => archive.file(name).async('string')))).join('');
        assert.ok(xml.includes(displayedCost), `PPTX does not show workbook development cost ${displayedCost}`);
        await t('documents-preview-draft').click({ timeout });
        await t('documents-om-preview-print').waitFor({ timeout });
        const preview = await page.locator('.om-print-page').count();
        assert.equal(preview, slides, 'The print preview and PPTX have different page counts');
        const pdf = deck.name.replace(/\.pptx$/, '.pdf');
        const bytes = await page.pdf({path:join(out,pdf),preferCSSPageSize:true, printBackground:true});
        assert.equal(bytes.subarray(0,4).toString(), '%PDF');
        const pdfPages = execFileSync(process.env.AUDIT_PDFTOTEXT ?? 'pdftotext', ['-layout', join(out, pdf), '-'], { encoding: 'utf8' })
          .split('\f').filter(page => page.trim());
        assert.equal(pdfPages.length, slides, 'PDF file and PPTX have different page counts');
        assert.ok(pdfPages.some(page => page.includes(displayedCost)), `PDF does not show workbook development cost ${displayedCost}`);
        item.exports = { receipt, slides, preview, developmentCost: cost, pdfPages: pdfPages.length, files:[workbook.name, deck.name, pdf] };
        await t('documents-om-preview-close').click({ timeout });
      }
      await tab('planner');
      if (item.alternative) {
        await t('layout-option-multifamily').click();
        await page.waitForFunction(text => document.querySelector('[data-testid="project-footer"]')?.textContent?.includes(text),
          item.revision.match(/revision \(([a-f0-9]+)\)/)?.[1] ?? item.revision.split('\n').at(-1), { timeout });
      }
      assert.deepEqual(item.errors, [], 'Unhandled browser errors');
    } catch (error) {
      item.failure = String(error);
      try { await shot(page, p, 'failed'); } catch { /* preserve the recorded error */ }
    } finally { await context.close(); }
    console.log(p.key, item.failure ?? 'passed');
    await writeFile(join(out, 'audit.json'), JSON.stringify(report, null, 2));
  }
} finally { await browser.close(); }
if (report.parcels.some(p => p.failure)) process.exitCode = 1;
