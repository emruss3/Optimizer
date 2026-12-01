// Edit-to-economics on the local mock (MOCK_SESSION=1 node scripts/visual-battery/mock-supabase.mjs + vite on 5199).
// Signs in, prices the plan, saves a version, edits the plan, and reads the Financial impact card at each step.
// The mock's proforma is a labelled test fixture: this proves the wiring (revision, baseline, staleness), not figures.
//
//   node scripts/proforma-shell/edit-economics.mjs <out dir> [fid]
import fs from 'node:fs';
import { chromium } from 'playwright';

const [, , OUT, FID = '469303'] = process.argv;
fs.mkdirSync(OUT, { recursive: true });
const P = { 469303: { ogc_fid: 469303, address: '535 MAIN ST', zoning: 'MUG-A' }, 553450: { ogc_fid: 553450, address: '2600 W HEIMAN ST', zoning: 'RM40' } }[FID];
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const page = await (await browser.newContext({ viewport: { width: 1600, height: 1000 } })).newPage();
const errs = [];
page.on('pageerror', e => errs.push(String(e).slice(0, 200)));
const log = [];
const card = async (step) => {
  await page.waitForTimeout(400);
  const c = page.getByTestId('financial-impact');
  const read = async id => (await page.getByTestId(id).innerText().catch(() => null))?.replace(/\s+/g, ' ').trim() ?? null;
  const row = {
    step,
    state: await c.getAttribute('data-state').catch(() => null),
    baseline: await c.getAttribute('data-baseline').catch(() => null),
    cost: await read('financial-impact-cost'),
    noi: await read('financial-impact-noi'),
    yoc: await read('financial-impact-yoc'),
    land: await read('financial-impact-land'),
    note: await read('financial-impact-baseline-note'),
    revision: await read('project-revision'),
  };
  log.push(row);
  console.log(JSON.stringify(row));
  await page.screenshot({ path: `${OUT}/${FID}_${step}.png` });
};
const settle = async () => {
  for (let i = 0; i < 40; i++) {
    const s = await page.getByTestId('financial-impact').getAttribute('data-state').catch(() => null);
    const b = await page.getByTestId('financial-impact').getAttribute('data-baseline').catch(() => null);
    if (s && s !== 'loading' && b !== 'loading') return;
    await page.waitForTimeout(500);
  }
};

await page.goto('http://localhost:5199/?projectTab=financials', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2500);
if (await page.getByTestId('landing-start').first().isVisible().catch(() => false)) { await page.getByTestId('landing-start').first().click(); await page.waitForTimeout(2000); }
const skip = page.getByText('Skip Tour').first();
if (await skip.isVisible().catch(() => false)) { await skip.click(); await page.waitForTimeout(600); }
await page.evaluate(parcel => document.dispatchEvent(new CustomEvent('openParcelDrawer', { detail: parcel })), P);
await page.waitForTimeout(1200);
await page.getByText('Site Planner', { exact: true }).first().click({ timeout: 10000 });
await page.waitForSelector('canvas[data-export="site-plan"]', { timeout: 45000, state: 'attached' });
await page.waitForTimeout(12000);
// 1. Financials tab, signed out: the sign-in form
await page.screenshot({ path: `${OUT}/${FID}_0-financials-signed-out.png` });
await page.getByTestId('auth-email').first().fill('owner@mock.test');
await page.getByTestId('auth-password').first().fill('mock-password');
await page.getByTestId('auth-submit').first().click();
await page.waitForTimeout(3000);
await page.screenshot({ path: `${OUT}/${FID}_1-financials-signed-in.png` });
// 2. the planner: the card prices the same plan
await page.getByTestId('project-tab-planner').click();
await settle();
await card('2-priced-no-baseline');
// 3. Save version: the saved plan becomes the baseline
await page.getByRole('button', { name: /Save version/ }).first().click();
await page.waitForTimeout(800);
const confirm = page.getByRole('button', { name: /^Save$/ }).first();
if (await confirm.isVisible().catch(() => false)) await confirm.click();
await page.waitForTimeout(1500);
await settle();
await card('3-saved-same');
// 4. an assumption changes (hold period): both sides reprice under it, so no geometry delta appears
await page.getByTestId('project-tab-financials').click();
await page.getByTestId('financials-hold').selectOption('7');
await page.waitForTimeout(2500);
await page.getByTestId('project-tab-planner').click();
await settle();
await card('4-options-changed');
// 5. a plan edit: select a building on the canvas and delete it
const canvas = page.locator('canvas[data-export="site-plan"]');
const box = await canvas.boundingBox();
const before = await page.evaluate(() => window.__planEvidence?.metrics?.totalUnits ?? null).catch(() => null);
// the largest building sits right of centre on 535 Main; click it, then Delete
await page.mouse.click(box.x + box.width * 0.62, box.y + box.height * 0.42);
await page.waitForTimeout(500);
await page.keyboard.press('Delete');
await page.waitForTimeout(600);
const mid = await page.getByTestId('financial-impact').getAttribute('data-state').catch(() => null);
await settle();
const after = await page.evaluate(() => window.__planEvidence?.metrics?.totalUnits ?? null).catch(() => null);
console.log(JSON.stringify({ unitsBefore: before, unitsAfter: after, stateRightAfterEdit: mid }));
await card('5-after-edit');
// 6. undo: back to the saved plan, the delta returns to none
await page.keyboard.press('Control+z');
await page.waitForTimeout(600);
await settle();
await card('6-after-undo');
// 7. trip through the other tabs and back: the planner was not remounted (selection and view kept)
for (const t of ['overview', 'compliance', 'documents', 'planner']) { await page.getByTestId(`project-tab-${t}`).click(); await page.waitForTimeout(700); }
await card('7-back-on-planner');
// 8. a smaller saved version (injected into the stored baseline, said so here): after a reload the card prices
// that saved plan under the same options and shows the change against it
await page.evaluate(fid => {
  const k = `pp:impact-baseline:${fid}`;
  const b = JSON.parse(localStorage.getItem(k) ?? 'null');
  if (!b) return;
  b.name = 'Injected smaller version (test)';
  b.sheet = { ...b.sheet, units: 100, gsf: 180000 };
  localStorage.setItem(k, JSON.stringify(b));
}, FID);
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2500);
if (await page.getByTestId('landing-start').first().isVisible().catch(() => false)) { await page.getByTestId('landing-start').first().click(); await page.waitForTimeout(2000); }
if (await page.getByText('Skip Tour').first().isVisible().catch(() => false)) { await page.getByText('Skip Tour').first().click(); await page.waitForTimeout(600); }
await page.evaluate(parcel => document.dispatchEvent(new CustomEvent('openParcelDrawer', { detail: parcel })), P);
await page.waitForTimeout(1200);
await page.getByText('Site Planner', { exact: true }).first().click({ timeout: 10000 });
await page.waitForSelector('canvas[data-export="site-plan"]', { timeout: 45000, state: 'attached' });
await page.waitForTimeout(10000);
await page.getByTestId('project-tab-planner').click();
await settle();
await card('8-against-smaller-saved');
fs.writeFileSync(`${OUT}/${FID}_edit-economics.json`, JSON.stringify({ log, errors: errs }, null, 2));
console.log('errors', errs.length, errs.slice(0, 3));
await browser.close();
