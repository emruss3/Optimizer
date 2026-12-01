const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  await p.goto('file://' + process.argv[2] + '/mock.html');
  await p.waitForTimeout(2500);
  const tabs = await p.$$eval('[role="tab"]', els => els.map(e => e.textContent.trim()));
  console.log(tabs);
  for (let i = 0; i < tabs.length; i++) {
    const t = (await p.$$('[role="tab"]'))[i];
    if (!t) continue;
    await t.click(); await p.waitForTimeout(1200);
    await p.screenshot({ path: `${process.argv[2]}/t${i}.png`, fullPage: true });
  }
  await b.close();
})();
