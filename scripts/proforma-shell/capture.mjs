// Captures the project workspace on the local mock (scripts/visual-battery/mock-supabase.mjs + vite on 5199),
// for the proforma workspace reorganization (docs/progress/2026-12-01-project-shell.md).
//
//   node scripts/proforma-shell/capture.mjs <out dir> <before|after> [fid,fid]
//
// before: the planner as it was (dock tabs, export menu, feedback).
// after: every project tab, the dock tabs inside Site Planner, and the Financial impact card.
import fs from 'node:fs';
import { chromium } from 'playwright';

const [, , OUT, MODE = 'after', FIDS] = process.argv;
if (!OUT) { console.error('usage: capture.mjs <out dir> <before|after> [fids]'); process.exit(2); }
fs.mkdirSync(OUT, { recursive: true });
const PARCELS = [
  { ogc_fid: 469303, address: '535 MAIN ST', zoning: 'MUG-A' },
  { ogc_fid: 553450, address: '2600 W HEIMAN ST', zoning: 'RM40' },
  { ogc_fid: 682644, address: '4701 BOWFIELD DR', zoning: 'R8' },
].filter(p => !FIDS || FIDS.split(',').includes(String(p.ogc_fid)));

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
const report = {};
for (const p of PARCELS) {
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(String(e).slice(0, 200)));
  const shot = async name => { await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/${p.ogc_fid}_${name}.png` }); };
  const clickIf = async (testid) => { const l = page.getByTestId(testid).first(); if (await l.isVisible().catch(() => false)) { await l.click(); return true; } return false; };
  // the planner deep link for the before run is harmless (the old build ignores it); after starts on Overview
  await page.goto(`http://localhost:5199/${MODE === 'after' ? '' : '?projectTab=planner'}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(2500);
  if (await page.getByTestId('landing-start').first().isVisible().catch(() => false)) { await page.getByTestId('landing-start').first().click(); await page.waitForTimeout(2000); }
  const skip = page.getByText('Skip Tour').first();
  if (await skip.isVisible().catch(() => false)) { await skip.click(); await page.waitForTimeout(600); }
  await page.evaluate(parcel => document.dispatchEvent(new CustomEvent('openParcelDrawer', { detail: parcel })), p);
  await page.waitForTimeout(1200);
  await page.getByText('Site Planner', { exact: true }).first().click({ timeout: 10000 });
  await page.waitForSelector('canvas[data-export="site-plan"]', { timeout: 45000, state: 'attached' });
  await page.waitForTimeout(12000);
  const r = { tabs: {}, errors: errs };
  if (MODE === 'before') {
    await shot('planner');
    for (const t of ['tabulation', 'schemes', 'flags', 'results', 'profile', 'financials']) {
      const tab = page.getByTestId(`dock-tab-${t}`);
      if (await tab.getAttribute('aria-expanded') !== 'true') await tab.click();
      await page.waitForTimeout(t === 'financials' ? 3000 : 800);
      await shot(`dock-${t}`);
    }
    if (await clickIf('export-menu')) { await shot('export-menu'); await page.keyboard.press('Escape'); }
  } else {
    for (const t of ['overview', 'planner', 'compliance', 'renders', 'financials', 'documents']) {
      await page.getByTestId(`project-tab-${t}`).click();
      await page.waitForTimeout(t === 'financials' || t === 'overview' ? 3000 : 1000);
      r.tabs[t] = await page.getByTestId(`project-page-${t}`).isVisible().catch(() => false) || t === 'planner';
      await shot(`tab-${t}`);
    }
    await page.getByTestId('project-tab-planner').click();
    for (const t of ['tabulation', 'schemes', 'flags', 'results', 'profile', 'financials']) {
      const tab = page.getByTestId(`dock-tab-${t}`);
      if (await tab.getAttribute('aria-expanded') !== 'true') await tab.click();
      await page.waitForTimeout(t === 'financials' ? 3000 : 800);
      await shot(`dock-${t}`);
    }
    r.impact = await page.getByTestId('financial-impact').getAttribute('data-state').catch(() => null);
    if (await clickIf('export-menu')) { await shot('export-menu'); await page.keyboard.press('Escape'); }
  }
  report[p.ogc_fid] = r;
  console.log(p.ogc_fid, JSON.stringify(r));
  await page.close();
}
fs.writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 2));
await browser.close();
