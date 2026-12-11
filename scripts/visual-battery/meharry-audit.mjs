// Runs against a specific deployment or a local build backed by the captured
// December data. Does not save, publish, or alter an archived plan.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

const app=process.env.BATTERY_URL;
if(!app)throw new Error('Set BATTERY_URL to the app under test');
const out=process.env.SHOTS_DIR ?? 'out/meharry-audit';
const mode=process.env.MEHARRY_WEBGL ?? 'disabled';
const x=process.env.MEHARRY_WIDE==='1'?1920:1366;
const y=x===1920?1080:900;
const browser=await chromium.launch({
  executablePath:process.env.CHROMIUM_PATH || undefined, headless:true,
  args:mode==='disabled'?['--disable-webgl']:mode==='software'?['--use-angle=swiftshader','--enable-unsafe-swiftshader']:[],
});
await mkdir(out,{recursive:true});
const result={mode,viewport:[x,y],artifacts:[],errors:[],checks:{}};
const page=await browser.newPage({viewport:{width:x,height:y},acceptDownloads:true});
page.on('pageerror',e=>result.errors.push(e.message));
await page.addInitScript(() => localStorage.setItem('pp.inspector','open'));
const t=id=>page.getByTestId(id);
const wait=60000;
const tab=async name=>{
  const control=t(`project-tab-${name}`);
  if(await control.getAttribute('aria-selected',{timeout:wait})!=='true') await control.click({timeout:wait});
};
const owner=()=>t('project-footer').innerText({timeout:wait});
const revision=async()=>(await owner()).match(/revision \(([a-f0-9]+)\)/)?.[1] ?? null;
const plan=async (kind,n)=>{
  await tab('planner');
  const opt=t(`layout-option-${kind}`);
  if(await opt.getAttribute('aria-checked',{timeout:wait})!=='true')await opt.click({timeout:wait});
  await page.waitForFunction(([u,k])=>new RegExp(`\\b${u} ${k}`,'i').test(document.querySelector('[data-testid="planner-headline"]')?.textContent??''),[n,kind==='neighborhood'?'townhomes':'apartments'],{timeout:wait});
  return revision();
};
const download=async button=>{
  const [d]=await Promise.all([page.waitForEvent('download',{timeout:wait}),button.click({timeout:wait})]);
  const name=d.suggestedFilename();
  await d.saveAs(join(out,name)); result.artifacts.push(name); return name;
};
const docs=async mark=>{
  await tab('documents');
  const xlsx=await download(t('documents-export-workbook'));
  const pptx=await download(t('documents-om-generate'));
  const identity=pptx.match(/rev-[a-f0-9]+-case-[a-f0-9]{8}/)?.[0];
  assert.ok(identity && xlsx.includes(identity),'Workbook and deck use different identities');
  await t('documents-preview-draft').click({timeout:wait});
  await t('documents-om-preview-print').waitFor({timeout:wait});
  const pages=await page.locator('.om-print-page').count();
  const overview=await page.locator('.om-print-page').nth(1).innerText();
  const pdf=pptx.replace(/\.pptx$/,'.pdf');
  await page.pdf({path:join(out,pdf),preferCSSPageSize:true,printBackground:true});
  await t('documents-om-preview-close').click();
  result.artifacts.push(pdf);
  result.checks[mark]={xlsx,pptx,pdf,pages,overview};
};
try{
  await page.goto(new URL('/?projectTab=planner',app).href,{waitUntil:'domcontentloaded',timeout:wait});
  if(await t('landing-start').first().isVisible())await t('landing-start').first().click();
  if(await page.getByText('Skip Tour').first().isVisible())await page.getByText('Skip Tour').first().click();
  const sample=page.getByRole('button',{name:'Open the sample',exact:true});
  if(await sample.isVisible())await sample.click();
  else await page.evaluate(()=>document.dispatchEvent(new CustomEvent('openParcelDrawer',{detail:{ogc_fid:488278,address:'1710 MEHARRY BLVD', zoning:'RM20',openPlanner:true}})));
  result.build=await page.locator('[title="Build (commit · UTC time)"]').textContent({timeout:wait});
  const a=await plan('multifamily',35);
  await tab('compliance');
  result.checks.parking=await page.getByRole('row',{name:/Parking & access/i}).innerText({timeout:wait});
  assert.match(result.checks.parking,/1 modeled fit and access of 49 required/i);
  assert.doesNotMatch(result.checks.parking,/Met \(screened\)/i);
  await tab('planner');
  await t('view-grading').click({timeout:wait});
  result.checks.grading=await t('grading-panel').innerText({timeout:wait});
  assert.doesNotMatch(result.checks.grading,/✓ Pro forma earthwork/i);
  await page.screenshot({path:join(out,'meharry-grading.png')});
  await page.getByRole('button',{name:'3D Massing',exact:true}).click({timeout:wait});
  const start=Date.now();
  if(mode==='disabled'){
    await page.getByText(/3D graphics unavailable/).first().waitFor({timeout:wait});
    await page.getByText('Back to 2D Plan',{exact:true}).first().click();
  }else{
    const viewport=page.locator('[data-testid="massing-3d"][data-ready="true"]');
    await viewport.waitFor({timeout:120000});
    result.checks.firstPaintedViewMs=Date.now()-start;
    await t('render-views').click({timeout:wait});
    await t('camera-frontage').click({timeout:wait});
    await page.waitForFunction(()=>{
      const shot=document.querySelector('[data-testid="massing-3d"]')?.getAttribute('data-shot');
      return shot && JSON.parse(shot).shot==='frontage';
    },{},{timeout:wait});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    await viewport.screenshot({path:join(out,'meharry-frontage-crossing.png'),timeout:wait});
    if(process.env.MEHARRY_LOSE_CONTEXT==='1'){
      assert.ok(await viewport.locator('canvas').evaluate(canvas=>{
        const extension=canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context');
        if(!extension)return false;
        extension.loseContext(); return true;
      }),'The environment cannot inject actual WebGL context loss');
      await page.getByText('Interactive 3D was interrupted',{exact:true}).first().waitFor({timeout:wait});
      await page.getByText('Back to 2D Plan',{exact:true}).first().click();
      result.checks.contextLossRecovered=true;
    }else await page.getByRole('button',{name:'2D Plan',exact:true}).click({timeout:wait});
  }
  assert.equal(await revision(),a,'3D exercise changed the drawing');
  if(process.env.MEHARRY_EXPORTS!=='0')await docs('apartment');
  if(process.env.MEHARRY_APARTMENT_ONLY!=='1'){
    const b=await plan('neighborhood',31);
    assert.notEqual(a,b);
    assert.equal(await t('layout-option-neighborhood').getAttribute('data-homes'),'31');
    await tab('financials');
    assert.equal(await revision(),b,'Financials did not preserve the for-sale drawing');
    if(process.env.MEHARRY_EXPORTS!=='0')await docs('townhome');
    assert.equal(await plan('multifamily',35),a,'The original apartment revision did not restore');
  }
  assert.deepEqual(result.errors,[],'An unhandled error escaped the project shell');
}catch(e){
  result.failed=String(e);
  result.lastPage=(await page.locator('body').innerText({timeout:1300}).catch(()=>'' )).slice(0,1900);
  await page.screenshot({path:join(out,'failed.png'),timeout:4000}).catch(()=>{});
  throw e;
}finally{
  await writeFile(join(out,'meharry-results.json'),JSON.stringify(result,null,2));
  await browser.close();
}
