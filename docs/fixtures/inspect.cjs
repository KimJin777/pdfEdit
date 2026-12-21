const { chromium } = require('C:/dev/speechMate/node_modules/playwright');

(async () => {
  const browser = await chromium.launch({ channel: process.argv[2] || 'chrome', headless: true });
  const page = await browser.newPage({ acceptDownloads: true });
  await page.goto('file:///C:/dev/pdfEdit/index.html', { waitUntil: 'commit', timeout: 15000 });
  await page.locator('#pdf-input').setInputFiles('C:/dev/pdfEdit/docs/fixtures/A-한글-3쪽.pdf');
  await page.waitForTimeout(1500);
  console.log('ids:', JSON.stringify(await page.locator('[id]').evaluateAll(els => els.map(e => ({id:e.id,tag:e.tagName,html:e.outerHTML.slice(0,450)})))));
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
