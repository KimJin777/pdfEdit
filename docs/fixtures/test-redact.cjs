const fs = require('fs');
const path = require('path');
const { chromium } = require('C:/dev/speechMate/node_modules/playwright');

const channel = process.argv[2] || 'msedge';
const fixture = name => path.join(__dirname, name);
const output = path.join(__dirname, 'results');
fs.mkdirSync(output, { recursive: true });
const report = [];
let browser;

async function fresh(name, count) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 1600, height: 1200 } });
    try {
      await page.goto('file:///C:/dev/pdfEdit/index.html', { waitUntil: 'commit', timeout: 15000 });
      await page.locator('#pdf-input').setInputFiles(fixture(name));
      await page.waitForFunction(n => document.querySelectorAll('#thumbs .thumb').length === n, count, { timeout: 30000 });
      return page;
    } catch (e) {
      await page.close().catch(() => {});
      if (attempt) throw e;
    }
  }
}

async function save(page, name) {
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.locator('#save-all').click()]);
  const target = path.join(output, `${channel}-${name}.pdf`);
  await download.saveAs(target);
  return target;
}

async function draw(page, box) {
  await page.mouse.move(box.x, box.y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width, box.y + box.height, { steps: 8 });
  await page.mouse.up();
}

async function run(id, fn) {
  if (process.env.TEST_ID && process.env.TEST_ID !== id) return;
  const start = Date.now();
  try { report.push({ id, status: 'ran', evidence: await fn(), ms: Date.now() - start }); }
  catch (e) { report.push({ id, status: 'error', evidence: String(e).slice(0, 600), ms: Date.now() - start }); }
  console.log(JSON.stringify(report.at(-1)));
}

(async () => {
  browser = await chromium.launch({ channel, headless: true, args: ['--codex-pdfedit-test=' + process.pid] });

  await run('E01', async () => {
    const page = await fresh('G-erase-test.pdf', 2);
    await page.locator('button[data-tool="replace"]').click();
    const target = page.locator('#overlay .run[title*="ERASE_CORE_7Q9"]');
    const b = await target.boundingBox();
    await page.locator('button[data-tool="erase"]').click();
    await draw(page, { x:b.x-5, y:b.y-5, width:b.width+10, height:b.height+10 });
    const shapes = await page.locator('#overlay .item.erase').count();
    const hint = await page.locator('#tool-hint').innerText();
    const saved = await save(page, 'E01');
    await page.close(); return { shapes, hint, saved };
  });

  await run('E02', async () => {
    const page = await fresh('G-erase-test.pdf', 2);
    await page.locator('button[data-tool="replace"]').click();
    const b = await page.locator('#overlay .run[title*="COVER_ONLY_8W3"]').boundingBox();
    await page.locator('button[data-tool="cover"]').click();
    await draw(page, { x:b.x-5, y:b.y-5, width:b.width+10, height:b.height+10 });
    const saved = await save(page, 'E02');
    await page.close(); return { saved };
  });

  await run('E03', async () => {
    const page = await fresh('G-erase-test.pdf', 2);
    await page.locator('button[data-tool="replace"]').click();
    await page.locator('#overlay .run[title*="ERASE_CORE_7Q9"]').click();
    await page.locator('#item-text').fill('REPLACED_SAFE_3K8');
    await page.locator('#item-erase').check();
    const checked = await page.locator('#item-erase').isChecked();
    const saved = await save(page, 'E03');
    await page.close(); return { checked, saved };
  });

  await run('E04', async () => {
    const page = await fresh('G-erase-test.pdf', 2);
    await page.locator('#thumbs .thumb').nth(1).click();
    await page.locator('button[data-tool="replace"]').click();
    const b = await page.locator('#overlay .run[title*="ERASE_BOUNDARY_5R6"]').boundingBox();
    await page.locator('button[data-tool="erase"]').click();
    await draw(page, { x:b.x+5, y:b.y+5, width:b.width/3, height:b.height-10 });
    const saved = await save(page, 'E04');
    await page.close(); return { overlapFraction: 1/3, saved };
  });

  await run('E05', async () => {
    const page = await fresh('G-erase-test.pdf', 2);
    await page.locator('button[data-tool="erase"]').click();
    const b = await page.locator('#overlay').boundingBox();
    const s = b.width / 595;
    await draw(page, { x:b.x+170*s, y:b.y+325*s, width:100*s, height:110*s });
    const saved = await save(page, 'E05');
    await page.close(); return { regionPdfPoints:[170,325,270,435], saved };
  });

  await run('E06', async () => {
    const page = await fresh('G-erase-test.pdf', 2);
    await page.locator('button[data-tool="replace"]').click();
    const b = await page.locator('#overlay .run[title*="ERASE_CORE_7Q9"]').boundingBox();
    await page.locator('button[data-tool="erase"]').click();
    await draw(page, { x:b.x-5, y:b.y-5, width:b.width+10, height:b.height+10 });
    const before = await page.locator('#overlay .item.erase').count();
    await page.locator('#undo-btn').click();
    const after = await page.locator('#overlay .item.erase').count();
    const saved = await save(page, 'E06');
    await page.close(); return { before, after, saved };
  });

  await run('E07', async () => {
    const page = await fresh('G-erase-test.pdf', 2);
    await page.locator('#thumbs .thumb').nth(1).click();
    await page.locator('button[data-tool="erase"]').click();
    const b = await page.locator('#overlay').boundingBox();
    const s = b.width / 595;
    await draw(page, { x:b.x+80*s, y:b.y+240*s, width:130*s, height:60*s });
    const saved = await save(page, 'E07');
    await page.close(); return { regionPdfPoints:[80,240,210,300], saved };
  });

  await run('E08', async () => {
    const page = await fresh(`results/${channel}-E01.pdf`, 2);
    await page.locator('button[data-tool="replace"]').click();
    const runs = await page.locator('#overlay .run').evaluateAll(els => els.map(e => e.title));
    const saved = await save(page, 'E08-resaved');
    await page.close(); return { runs, saved };
  });

  await run('E09', async () => {
    const page = await fresh('H-rotated-test.pdf', 4);
    const pages = [];
    await page.locator('button[data-tool="replace"]').click();
    for (let i = 0; i < 4; i++) {
      await page.locator('#thumbs .thumb').nth(i).click();
      await page.waitForTimeout(200);
      const runs = await page.locator('#overlay .run').evaluateAll(els => els.map(e => e.title));
      const marker = i < 3 ? `ROT_PAGE_${[90,180,270][i]}_KEEP` : 'ROT_TEXT_90_ERASE';
      const target = page.locator('#overlay .run[title*="' + marker + '"]');
      const found = await target.count();
      if (found) {
        await target.first().click();
        await page.locator('#item-text').fill(`NEW_ROT_${i}`);
        await page.locator('#item-erase').check();
      }
      pages.push({ page:i+1, runs, found, hint:await page.locator('#tool-hint').innerText() });
    }
    const saved = await save(page, 'E09');
    await page.close(); return { pages, saved };
  });

  await run('E10', async () => {
    const page = await fresh('I-skew-30.pdf', 1);
    await page.locator('button[data-tool="replace"]').click();
    const runs = await page.locator('#overlay .run').count();
    const hint = await page.locator('#tool-hint').innerText();
    await page.close(); return { runs, hint };
  });

  fs.writeFileSync(path.join(output, `${channel}-redact-report.json`), JSON.stringify(report, null, 2));
  await Promise.race([browser.close(), new Promise(resolve => setTimeout(resolve, 3000))]);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
