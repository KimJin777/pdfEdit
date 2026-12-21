const { chromium } = require('C:/dev/speechMate/node_modules/playwright');

(async () => {
  const browser = await chromium.launch({ channel: process.argv[2] || 'msedge', headless: true, args: ['--codex-pdfedit-test=' + process.pid] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 1200 } });
  await page.goto('file:///C:/dev/pdfEdit/index.html', { waitUntil: 'commit', timeout: 15000 });
  await page.locator('#pdf-input').setInputFiles('C:/dev/pdfEdit/docs/fixtures/G-erase-test.pdf');
  await page.waitForFunction(() => document.querySelectorAll('#thumbs .thumb').length === 2, null, { timeout: 30000 });
  console.log('buttons', JSON.stringify(await page.locator('button').evaluateAll(els => els.map(e => ({ text: e.innerText, html: e.outerHTML.slice(0, 200) })))));
  await page.locator('button[data-tool="replace"]').click();
  console.log('runs', JSON.stringify(await page.locator('#overlay .run').evaluateAll(els => els.map(e => ({ title: e.title, style: e.getAttribute('style') })))));
  await page.locator('#overlay .run').first().click();
  console.log('item-panel', await page.locator('#item-panel').innerHTML());
  console.log('hint', await page.locator('#tool-hint').innerText());
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
