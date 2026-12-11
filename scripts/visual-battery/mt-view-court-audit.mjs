// Read-only visual comparison of the planner and exact finished pavement.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

const url = process.env.BATTERY_URL;
if (!url) throw Error('Set BATTERY_URL to the candidate app');
const out = process.env.SHOTS_DIR || 'out/mt-view-court';
const baseline = process.env.MT_COURT_BASELINE === '1';
await mkdir(out, { recursive: true });
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const result = { build: null, revision: null, errors: [] };
const page = await b.newPage({ viewport: { width: 1700, height: 1000 } });
const t = s => page.getByTestId(s);
page.on('pageerror', error => result.errors.push(error.message));
await page.addInitScript(() => localStorage.setItem('pp.inspector', 'open'));
try {
  const timeout = 60000;
  await page.goto(new URL('/?projectTab=planner',url).href, { waitUntil:'domcontentloaded', timeout });
  if(await t('landing-start').first().isVisible()) await t('landing-start').first().click();
  if(await page.getByText('Skip Tour').first().isVisible()) await page.getByText('Skip Tour').first().click();
  await page.evaluate(() => document.dispatchEvent(new CustomEvent('openParcelDrawer', {
    detail: { ogc_fid: 660125, address: '5525 MT VIEW RD', zoning:'RM15', openPlanner: true },
  })));
  await page.waitForFunction(() => /32 apartments/.test(document.querySelector('[data-testid="planner-headline"]')?.textContent ?? '')
    && document.querySelector('[data-testid="project-footer"]')?.textContent?.includes('c2129126'), {}, { timeout });
  result.revision = 'c2129126';
  result.build = await page.locator('[title="Build (commit · UTC time)"]').textContent({timeout});
  await t('view-grading').click({timeout});
  result.grading = await t('grading-panel').innerText({timeout});
  if (!baseline) result.gradeSlope = (await t('grading-court-evidence').innerText({timeout})).match(/Parking court: ([\d.]+)%/)?.[1];
  await page.screenshot({ path: join(out,'mt-view-grading.png') });
  await page.getByRole('button', { name:'3D Massing', exact:true }).click({timeout});
  const viewport = page.locator('[data-testid="massing-3d"][data-ready="true"]');
  await viewport.waitFor({timeout:120000});
  await t('render-views').click({timeout});
  await t('camera-iso').click({timeout});
  const canvas = viewport.locator('canvas');
  await canvas.hover({position:{x:535,y:260}});
  await page.mouse.wheel(0,-335);
  await page.evaluate(() => new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await viewport.screenshot({path:join(out,'mt-view-court.png'),timeout});
  const canvasBox = await canvas.boundingBox();
  assert.ok(canvasBox);
  await canvas.hover({position:{x:canvasBox.width*.52,y:canvasBox.height*.53}});
  await page.mouse.wheel(0,-740);
  await page.evaluate(() => new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await viewport.screenshot({path:join(out,'mt-view-court-close.png'),timeout});
  // the orbit steps are at the foot of the Views menu, which stays open for them
  if (!await t('camera-turn-right').isVisible()) await t('render-views').click({timeout});
  await t('camera-turn-right').click({timeout});
  await t('camera-turn-right').click({timeout});
  await page.keyboard.press('Escape');
  await page.evaluate(() => new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await viewport.screenshot({path:join(out,'mt-view-court-side.png'),timeout});
  if (!baseline) {
    await t('camera-grade-evidence').click({timeout});
    result.court = await t('court-grade-evidence').innerText({timeout});
    assert.match(result.court, /Parking court: [\d.]+% modeled drainage slope/);
    assert.equal(result.court.match(/Parking court: ([\d.]+)%/)?.[1], result.gradeSlope);
  }
  assert.deepEqual(result.errors,[]);
} catch (e) {
  result.failed=String(e);
  result.lastPage=(await page.locator('body').innerText({timeout:2000}).catch(()=>'' )).slice(0,1200);
  throw e;
} finally {
  await writeFile(join(out,'results.json'),JSON.stringify(result,null,2));
  await b.close();
}
