const fs = require('fs');
const path = require('path');
const { chromium } = require('C:/dev/speechMate/node_modules/playwright');

const browserName = process.argv[2] || 'msedge';
const root = __dirname;
const results = path.join(root, 'results');
fs.mkdirSync(results, { recursive: true });
const pdf = name => path.join(root, name);
const report = [];
let browser;

async function fresh() {
  const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 1600, height: 1200 } });
  const dialogs = [];
  page.on('dialog', async d => { dialogs.push(d.message()); await d.accept(); });
  await page.goto('file:///C:/dev/pdfEdit/index.html', { waitUntil: 'commit', timeout: 15000 });
  await page.locator('#pdf-input').waitFor({ state: 'attached' });
  return { page, dialogs };
}

async function open(page, name, expected) {
  await page.locator('#pdf-input').setInputFiles(pdf(name));
  await page.waitForFunction(n => document.querySelectorAll('#thumbs .thumb').length === n, expected, { timeout: 30000 });
  await page.locator('#busy').waitFor({ state: 'hidden', timeout: 30000 });
}

async function save(page, button, name) {
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.locator(button).click()]);
  const target = path.join(results, browserName + '-' + name + '.pdf');
  await download.saveAs(target);
  return target;
}

async function run(id, fn) {
  if (process.env.TEST_ID && !id.split('-').includes(process.env.TEST_ID)) return;
  const start = Date.now();
  try {
    const evidence = await fn();
    report.push({ id, result: 'ran', evidence, ms: Date.now() - start });
  } catch (e) {
    report.push({ id, result: 'error', evidence: String(e).slice(0, 700), ms: Date.now() - start });
  }
  console.log(JSON.stringify(report.at(-1)));
}

(async () => {
  browser = await chromium.launch({ channel: browserName, headless: true, args: ['--codex-pdfedit-test=' + process.pid] });

  await run('B04', async () => {
    const { page, dialogs } = await fresh();
    await page.locator('#pdf-input').setInputFiles(pdf('F-암호.pdf'));
    await page.waitForTimeout(700);
    const evidence = { dialogs, thumbs: await page.locator('#thumbs .thumb').count(), body: (await page.locator('body').innerText()).slice(-350) };
    await page.close(); return evidence;
  });

  await run('P01', async () => {
    const { page } = await fresh();
    await open(page, 'A-한글-3쪽.pdf', 3);
    await open(page, 'B-가로-2쪽.pdf', 5);
    const titles = await page.locator('#thumbs .thumb').evaluateAll(els => els.map(e => e.title));
    const target = await save(page, '#save-all', 'P01');
    await page.close(); return { titles, target };
  });

  await run('P03', async () => {
    const { page } = await fresh();
    await open(page, 'A-한글-3쪽.pdf', 3);
    const styles = [];
    for (let i = 0; i < 4; i++) {
      await page.locator('#thumbs .thumb').first().locator('button[data-a="rot"]').click();
      styles.push(await page.locator('#thumbs .thumb').first().locator('canvas').getAttribute('style'));
    }
    const target = await save(page, '#save-all', 'P03');
    await page.close(); return { styles, target };
  });

  await run('P04', async () => {
    const { page, dialogs } = await fresh();
    await open(page, 'A-한글-3쪽.pdf', 3);
    await page.locator('#thumbs .thumb').nth(1).locator('button[data-a="del"]').click();
    const count = await page.locator('#thumbs .thumb').count();
    const target = await save(page, '#save-all', 'P04');
    await page.locator('#thumbs .thumb').first().locator('button[data-a="del"]').click();
    await page.locator('#thumbs .thumb').first().locator('button[data-a="del"]').click();
    const lastCount = await page.locator('#thumbs .thumb').count();
    let emptyDownloads = 0;
    page.on('download', () => emptyDownloads++);
    await page.locator('#save-all').click();
    await page.waitForTimeout(250);
    await page.close(); return { count, lastCount, emptyDownloads, dialogs, target };
  });

  await run('P05', async () => {
    const { page } = await fresh();
    await open(page, 'A-한글-3쪽.pdf', 3);
    await page.locator('#thumbs .thumb').nth(0).locator('input[type="checkbox"]').check();
    await page.locator('#thumbs .thumb').nth(2).locator('input[type="checkbox"]').check();
    const target = await save(page, '#save-selected', 'P05');
    await page.close(); return { target };
  });

  await run('P06', async () => {
    const { page } = await fresh();
    await open(page, 'A-한글-3쪽.pdf', 3);
    await open(page, 'B-가로-2쪽.pdf', 5);
    await page.locator('#range-input').fill('1-3, 5');
    const target = await save(page, '#save-range', 'P06');
    await page.close(); return { target };
  });

  await run('P07', async () => {
    const { page, dialogs } = await fresh();
    await open(page, 'A-한글-3쪽.pdf', 3);
    const invalid = [];
    for (const value of ['0', '3-1', '9', '1, 1']) {
      let downloads = 0;
      const onDownload = () => downloads++;
      page.on('download', onDownload);
      await page.locator('#range-input').fill(value);
      await page.locator('#save-range').click();
      await page.waitForTimeout(250);
      page.off('download', onDownload);
      invalid.push({ value, downloads, messages: dialogs.splice(0) });
    }
    await page.close(); return invalid;
  });

  await run('P08', async () => {
    const { page } = await fresh();
    await open(page, 'A-한글-3쪽.pdf', 3);
    await page.locator('#thumbs .thumb').first().locator('button[data-a="rot"]').click();
    const afterRot = await page.locator('#thumbs .thumb').first().locator('canvas').getAttribute('style');
    await page.locator('#thumbs .thumb').nth(1).locator('button[data-a="del"]').click();
    await page.locator('#undo-btn').click();
    const afterUndoDel = await page.locator('#thumbs .thumb').count();
    await page.locator('#undo-btn').click();
    const afterUndoRot = await page.locator('#thumbs .thumb').first().locator('canvas').getAttribute('style');
    const target = await save(page, '#save-all', 'P08');
    await page.close(); return { afterRot, afterUndoDel, afterUndoRot, target };
  });

  await run('O01', async () => {
    const { page } = await fresh();
    await open(page, 'A-한글-3쪽.pdf', 3);
    await page.locator('button[data-tool="text"]').click();
    await page.locator('#overlay').click({ position: { x: 130, y: 180 } });
    await page.locator('#item-text').fill('가상 덧글\nKorean 123');
    await page.locator('#item-size').fill('24');
    await page.locator('#item-color').fill('#1234ab');
    const overlay = await page.locator('#overlay').innerHTML();
    await page.locator('#stage').screenshot({ path: path.join(results, browserName + '-O01-preview.png') });
    const target = await save(page, '#save-all', 'O01');
    await page.close(); return { overlay: overlay.slice(0, 500), target };
  });

  await run('O05', async () => {
    const { page } = await fresh();
    await open(page, 'E-서식칸.pdf', 1);
    const fields = await page.locator('#form-fields').innerHTML();
    const visible = await page.locator('#form-panel').isVisible();
    const inputs = await page.locator('#form-fields input').count();
    if (inputs) {
      for (const input of await page.locator('#form-fields input').all()) {
        if ((await input.getAttribute('type')) === 'checkbox') await input.check();
        else await input.fill('가상 홍길동');
      }
    }
    const target = await save(page, '#save-all', 'O05');
    await page.close(); return { visible, fields: fields.slice(0, 700), inputs, target };
  });

  await run('W03-W04', async () => {
    const { page } = await fresh();
    await open(page, 'D-스캔형.pdf', 1);
    await page.locator('button[data-tool="replace"]').click();
    await page.waitForTimeout(350);
    const scan = await page.locator('#scan-note').count() ? await page.locator('#scan-note').isVisible() : false;
    const replace = await page.locator('#replace-note').count() ? await page.locator('#replace-note').isVisible() : false;
    const boxes = await page.locator('#overlay > *').count();
    const noteHtml = await page.locator('#scan-note').count() ? await page.locator('#scan-note').evaluate(e => e.outerHTML) : '';
    const hint = await page.locator('#tool-hint').innerText();
    await page.locator('button[data-tool="cover"]').click();
    const cover = await page.locator('#cover-note').count() ? await page.locator('#cover-note').isVisible() : false;
    const coverHint = await page.locator('#tool-hint').innerText();
    const box = await page.locator('#overlay').boundingBox();
    await page.mouse.move(box.x + 80, box.y + 90);
    await page.mouse.down();
    await page.mouse.move(box.x + 240, box.y + 150, { steps: 6 });
    await page.mouse.up();
    await page.locator('button[data-tool="text"]').click();
    await page.locator('#overlay').click({ position: { x: 300, y: 180 } });
    await page.locator('#item-text').fill('가상 스캔 대체');
    const textBox = await page.locator('#overlay .item.text').boundingBox();
    await page.mouse.move(textBox.x + 10, textBox.y + 10);
    await page.mouse.down();
    await page.mouse.move(textBox.x - 190, textBox.y - 65, { steps: 8 });
    await page.mouse.up();
    const items = await page.locator('#overlay .item').count();
    const target = await save(page, '#save-all', 'W03');
    await page.close(); return { scan, replace, boxes, cover, noteHtml, hint, coverHint, items, target };
  });

  await run('R02', async () => {
    const { page } = await fresh();
    await open(page, 'F-60쪽.pdf', 60);
    const count = await page.locator('#thumbs .thumb').count();
    await page.locator('#thumbs .thumb').last().click();
    const title = await page.locator('#editor-title').innerText();
    const target = await save(page, '#save-all', 'R02');
    await page.close(); return { count, title, target };
  });

  await run('B01', async () => {
    const context = await browser.newContext({ offline: true, acceptDownloads: true });
    const page = await context.newPage();
    const external = [];
    page.on('request', r => { if (!r.url().startsWith('file:')) external.push(r.url()); });
    await page.goto('file:///C:/dev/pdfEdit/index.html', { waitUntil: 'commit', timeout: 15000 });
    await open(page, 'A-한글-3쪽.pdf', 3);
    const target = await save(page, '#save-all', 'B01');
    await context.close(); return { external, target };
  });

  await run('B02', async () => {
    const page = await browser.newPage({ acceptDownloads: true });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('dialog', async d => { errors.push(d.message()); await d.accept(); });
    await page.goto('file:///C:/dev/pdfEdit/.worktrees/codex-copy/index.html', { waitUntil: 'commit', timeout: 15000 });
    await page.locator('#pdf-input').setInputFiles(pdf('A-한글-3쪽.pdf'));
    await page.waitForTimeout(1700);
    const count = await page.locator('#thumbs .thumb').count();
    if (count !== 3) { const body = (await page.locator('body').innerText()).slice(-500); await page.close(); return { count, body, errors }; }
    const target = await save(page, '#save-all', 'B02');
    await page.close(); return { count, target, errors };
  });

  await run('B03', async () => {
    const { page } = await fresh();
    await open(page, 'A-한글-3쪽.pdf', 3);
    const b64 = fs.readFileSync(pdf('A-한글-3쪽.pdf')).toString('base64');
    await page.evaluate(({ b64 }) => {
      const raw = atob(b64);
      const bytes = Uint8Array.from(raw, c => c.charCodeAt(0));
      const dt = new DataTransfer();
      dt.items.add(new File([bytes], 'A-한글-3쪽.pdf', { type: 'application/pdf' }));
      document.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    }, { b64 });
    await page.waitForFunction(() => document.querySelectorAll('#thumbs .thumb').length === 6, null, { timeout: 30000 });
    const count = await page.locator('#thumbs .thumb').count();
    await page.close(); return { count };
  });

  await run('P02', async () => {
    const { page } = await fresh();
    await open(page, 'A-한글-3쪽.pdf', 3);
    await open(page, 'B-가로-2쪽.pdf', 5);
    await page.locator('#thumbs .thumb').nth(4).dragTo(page.locator('#thumbs .thumb').first());
    const titles = await page.locator('#thumbs .thumb').evaluateAll(els => els.map(e => e.title));
    const target = await save(page, '#save-all', 'P02');
    await page.close(); return { titles, target };
  });

  await run('O02', async () => {
    const { page } = await fresh();
    await open(page, 'A-한글-3쪽.pdf', 3);
    const placements = [];
    for (const name of ['stamp.png', 'stamp.jpg']) {
      await page.locator('#image-input').setInputFiles(pdf(name));
      await page.locator('#overlay').click({ position: placements.length ? { x: 470, y: 500 } : { x: 120, y: 250 } });
      placements.push(await page.locator('#overlay .item').evaluateAll(els => els.map(e => ({ className:e.className, style:e.getAttribute('style') }))));
    }
    const second = page.locator('#overlay .item').nth(1);
    const before = await second.getAttribute('style');
    const box = await second.boundingBox();
    await page.mouse.move(box.x + 40, box.y + 40);
    await page.mouse.down();
    await page.mouse.move(box.x + 70, box.y + 60, { steps: 8 });
    await page.mouse.up();
    const moved = await second.getAttribute('style');
    const grip = second.locator('.grip');
    const g = await grip.boundingBox();
    await page.mouse.move(g.x + 3, g.y + 3);
    await page.mouse.down();
    await page.mouse.move(g.x + 33, g.y + 23, { steps: 8 });
    await page.mouse.up();
    const resized = await second.getAttribute('style');
    const target = await save(page, '#save-all', 'O02');
    await page.close(); return { placements, before, moved, resized, target };
  });

  await run('O03', async () => {
    const { page } = await fresh();
    await open(page, 'A-한글-3쪽.pdf', 3);
    await page.locator('#sign-btn').click();
    const canvas = page.locator('#sign-canvas');
    const box = await canvas.boundingBox();
    await page.mouse.move(box.x + 50, box.y + 80);
    await page.mouse.down();
    await page.mouse.move(box.x + 140, box.y + 120, { steps: 8 });
    await page.mouse.move(box.x + 220, box.y + 60, { steps: 8 });
    await page.mouse.up();
    await page.locator('#sign-ok').click();
    await page.locator('#overlay').click({ position: { x: 170, y: 340 } });
    const overlay = await page.locator('#overlay .item').evaluateAll(els => els.map(e => ({ className:e.className, style:e.getAttribute('style') })));
    const target = await save(page, '#save-all', 'O03');
    await page.close(); return { overlay, target };
  });

  await run('O04', async () => {
    const { page } = await fresh();
    await open(page, 'A-한글-3쪽.pdf', 3);
    await page.locator('button[data-tool="text"]').click();
    await page.locator('#overlay').click({ position: { x: 100, y: 150 } });
    const before = await page.locator('#overlay .item').count();
    await page.locator('#item-delete').click();
    const afterButton = await page.locator('#overlay .item').count();
    await page.locator('button[data-tool="text"]').click();
    await page.locator('#overlay').click({ position: { x: 100, y: 150 } });
    const beforeKey = await page.locator('#overlay .item').count();
    await page.keyboard.press('Delete');
    const afterKey = await page.locator('#overlay .item').count();
    await page.close(); return { before, afterButton, beforeKey, afterKey };
  });

  await run('O06', async () => {
    const { page } = await fresh();
    await open(page, 'C-회전-CropBox.pdf', 2);
    const dims = [];
    for (let i = 0; i < 2; i++) {
      await page.locator('#thumbs .thumb').nth(i).click();
      await page.locator('button[data-tool="text"]').click();
      await page.locator('#overlay').click({ position: { x: 30, y: 30 } });
      await page.locator('#item-text').fill('EDGE-' + i);
      dims.push(await page.locator('#page-canvas').evaluate(e => ({ w:e.width,h:e.height })));
    }
    await page.locator('#image-input').setInputFiles(pdf('stamp.png'));
    await page.locator('#overlay').click({ position: { x: 260, y: 160 } });
    await page.locator('button[data-tool="cover"]').click();
    const box = await page.locator('#overlay').boundingBox();
    await page.mouse.move(box.x + 600, box.y + 380);
    await page.mouse.down();
    await page.mouse.move(box.x + 700, box.y + 430, { steps: 6 });
    await page.mouse.up();
    const items = await page.locator('#overlay .item').count();
    const target = await save(page, '#save-all', 'O06');
    await page.close(); return { dims, items, target };
  });

  await run('W01', async () => {
    const { page } = await fresh();
    await open(page, 'A-한글-3쪽.pdf', 3);
    await page.locator('button[data-tool="replace"]').click();
    const boxes = await page.locator('#overlay > *').count();
    const sample = await page.locator('#overlay').innerHTML();
    if (boxes) {
      await page.locator('#overlay > *').first().click();
      await page.locator('#item-text').fill('가상 대체');
    }
    const target = await save(page, '#save-all', 'W01');
    await page.close(); return { boxes, sample: sample.slice(0, 700), target };
  });

  await run('W02', async () => {
    const { page } = await fresh();
    await open(page, 'A-한글-3쪽.pdf', 3);
    await page.locator('button[data-tool="cover"]').click();
    const box = await page.locator('#overlay').boundingBox();
    await page.mouse.move(box.x + 100, box.y + 200);
    await page.mouse.down();
    await page.mouse.move(box.x + 260, box.y + 270, { steps: 8 });
    await page.mouse.up();
    const overlay = await page.locator('#overlay').innerHTML();
    if (await page.locator('#item-color').isVisible()) await page.locator('#item-color').fill('#cccccc');
    const target = await save(page, '#save-all', 'W02');
    await page.close(); return { overlay: overlay.slice(0, 500), target };
  });

  await run('R01', async () => {
    const { page } = await fresh();
    await open(page, 'A-한글-3쪽.pdf', 3);
    await open(page, 'B-가로-2쪽.pdf', 5);
    await page.locator('#thumbs .thumb').first().locator('button[data-a="rot"]').click();
    await page.locator('button[data-tool="text"]').click();
    await page.locator('#overlay').click({ position: { x: 200, y: 250 } });
    await page.locator('#item-text').fill('가상 종합 시험');
    await page.locator('button[data-tool="replace"]').click();
    const boxes = await page.locator('#overlay .run').count();
    if (boxes) {
      await page.locator('#overlay .run').first().click();
      await page.locator('#item-text').fill('가상 교체');
    }
    await page.locator('button[data-tool="cover"]').click();
    const stage = await page.locator('#overlay').boundingBox();
    await page.mouse.move(stage.x + 450, stage.y + 450);
    await page.mouse.down();
    await page.mouse.move(stage.x + 550, stage.y + 500, { steps: 6 });
    await page.mouse.up();
    const firstSave = await save(page, '#save-all', 'R01-first');
    await page.close();
    const again = await fresh();
    await open(again.page, 'results/' + browserName + '-R01-first.pdf', 5);
    const title = await again.page.locator('#editor-title').innerText();
    const target = await save(again.page, '#save-all', 'R01');
    await again.page.close(); return { boxes, title, firstSave, target };
  });

  await run('R04', async () => {
    const crypto = require('crypto');
    const digest = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
    const original = digest(pdf('A-한글-3쪽.pdf'));
    const { page } = await fresh();
    await open(page, 'A-한글-3쪽.pdf', 3);
    await page.close();
    return { original, after: digest(pdf('A-한글-3쪽.pdf')) };
  });

  fs.writeFileSync(path.join(results, browserName + '-report.json'), JSON.stringify(report, null, 2));
  await Promise.race([browser.close(), new Promise(resolve => setTimeout(resolve, 3000))]);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
