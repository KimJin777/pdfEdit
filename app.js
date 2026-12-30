'use strict';
// PDF 편집기 — 모든 처리는 이 브라우저 안에서만 한다(네트워크 호출은 도움말의 업데이트 확인·기능 추가 요청을 누를 때만).
const { PDFDocument, rgb, degrees } = PDFLib;
const $ = (id) => document.getElementById(id);
const WEB = location.protocol !== 'file:';                    // 웹 주소로 연 것(휴대폰은 늘 이쪽)
const TOUCH = matchMedia('(pointer: coarse)').matches;        // 손가락으로 쓰는 기기

// 글꼴: Noto Sans KR Regular (SIL OFL). 화면 미리보기와 PDF 저장에 같은 글꼴을 쓴다.
const FONT_BYTES = Uint8Array.from(atob(window.FONT_KR_B64), (c) => c.charCodeAt(0));
const fontFace = new FontFace('NotoKR', FONT_BYTES.buffer.slice(0));
document.fonts.add(fontFace);
fontFace.load().finally(() => busy(false));
const LH = 1.45;            // 줄 간격(글자 크기의 배수)
const BASE = 1.161;         // 줄 맨 위에서 글자 밑선까지(Noto Sans KR: 올림 1.16, 내림 0.288)

const docs = [];   // { name, bytes, pdf(pdf.js), fields:[{name, kind, value, changed}] }
let pages = [];    // { doc, index, rot, sel, items:[] }  — 화면에 보이는 순서
let cur = null;    // 크게 보고 있는 쪽
let tool = null;   // 'text' | 'cover' | 'replace' | 'erase' | 'image'
let pendingImage = null;
let selItem = null;
let view = null;   // { scale, vp(배율 1 viewport), runs }
const undoStack = [];

// pdf.js가 한글 CID 글꼴(CMap)과 Symbol 글꼴을 읽을 때 쓰는 공급자. file://에서는 fetch가 막혀 내장 base64에서 꺼낸다.
const b64bytes = (b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
class CMapFromPage {
  async fetch({ name }) {
    const b = window.PDFJS_CMAPS[name];
    if (!b) throw new Error('CMap 없음: ' + name);
    return { cMapData: b64bytes(b), compressionType: 1 /* BINARY */ };
  }
}
class StdFontFromPage {
  async fetch({ filename }) {
    const b = window.PDFJS_STD_FONTS[filename];
    if (!b) throw new Error('표준 글꼴 없음: ' + filename);
    return b64bytes(b);
  }
}
const openPdfjs = (bytes) => pdfjsLib.getDocument({
  data: bytes.slice(), CMapReaderFactory: CMapFromPage, StandardFontDataFactory: StdFontFromPage, useWorkerFetch: false,
}).promise;
const thumbCache = new Map();

// ---------- 되돌리기 ----------
function snapshot() {
  undoStack.push(pages.map((p) => ({ ...p, items: p.items.map((i) => ({ ...i })) })));
  if (undoStack.length > 30) undoStack.shift();
  $('undo-btn').disabled = false;
}
$('undo-btn').onclick = () => {
  if (!undoStack.length) return;
  const old = cur;
  pages = undoStack.pop();
  cur = (old && pages.find((p) => p.doc === old.doc && p.index === old.index)) || pages[0] || null;
  selItem = null;
  $('undo-btn').disabled = !undoStack.length;
  renderThumbs();
  renderEditor();
};

function busy(on) { $('busy').textContent = '처리 중입니다…'; $('busy').hidden = !on; }
function fail(msg, e) { console.warn(e); alert(msg + (e && e.message ? '\n(' + e.message + ')' : '')); }

// ---------- 파일 열기 ----------
$('pdf-input').onchange = (e) => { addFiles([...e.target.files]); e.target.value = ''; };
window.addEventListener('dragover', (e) => {
  if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); document.body.classList.add('dragover'); }
});
window.addEventListener('dragleave', () => document.body.classList.remove('dragover'));
window.addEventListener('drop', (e) => {
  if (!e.dataTransfer.files.length) return;
  e.preventDefault();
  document.body.classList.remove('dragover');
  addFiles([...e.dataTransfer.files]);
});

async function addFiles(files) {
  busy(true);
  for (const f of files) {
    if (!/\.pdf$/i.test(f.name) && f.type !== 'application/pdf') continue;
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      let lib;
      try { lib = await PDFDocument.load(bytes); } catch (e) {
        if (/encrypted/i.test(e.message)) { alert(`"${f.name}"은(는) 암호가 걸린 PDF라 열 수 없습니다.\n암호를 푼 PDF로 다시 열어 주세요.`); continue; }
        throw e;
      }
      const pdf = await openPdfjs(bytes);
      const xfa = hasXfa(lib);
      const fields = xfa ? [] : readFields(lib);
      if (pages.length) snapshot();
      const d = docs.push({ name: f.name, bytes, pdf, fields, xfa }) - 1;
      for (let i = 0; i < pdf.numPages; i++) pages.push({ doc: d, index: i, rot: 0, sel: false, items: [] });
    } catch (e) { fail(`"${f.name}" 파일을 열지 못했습니다.`, e); }
  }
  busy(false);
  if (!cur && pages.length) cur = pages[0];
  renderThumbs();
  renderForms();
  renderEditor();
}

function hasXfa(lib) {
  const af = lib.catalog.lookup(PDFLib.PDFName.of('AcroForm'));
  return !!(af && af.has && af.has(PDFLib.PDFName.of('XFA')));
}

function readFields(lib) {
  try {
    return lib.getForm().getFields().flatMap((f) => {
      if (f instanceof PDFLib.PDFTextField) return [{ name: f.getName(), kind: 'text', value: f.getText() || '', changed: false }];
      if (f instanceof PDFLib.PDFCheckBox) return [{ name: f.getName(), kind: 'check', value: f.isChecked(), changed: false }];
      return [];
    });
  } catch (e) { console.warn(e); return []; }
}

// ---------- 쪽 목록(작은 그림) ----------
function thumbCanvas(p) {
  const key = p.doc + ':' + p.index;
  if (thumbCache.has(key)) return thumbCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  c.dataset.doc = p.doc; c.dataset.index = p.index;
  thumbCache.set(key, c);
  thumbObserver.observe(c);
  return c;
}

// 작은 그림은 화면에 보일 때 처음 한 번만 그린다(쪽이 많아도 빠르게).
const thumbObserver = new IntersectionObserver((entries) => {
  entries.forEach((en) => {
    if (!en.isIntersecting) return;
    const c = en.target;
    thumbObserver.unobserve(c);
    docs[c.dataset.doc].pdf.getPage(+c.dataset.index + 1).then((pg) => {
      const v1 = pg.getViewport({ scale: 1 });
      const vp = pg.getViewport({ scale: 260 / Math.max(v1.width, v1.height) });
      c.width = vp.width; c.height = vp.height;
      return pg.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise.then(() => { c.dataset.drawn = '1'; pg.cleanup(); });
    });
  });
}, { rootMargin: '300px' });

let dragFrom = -1;
function renderThumbs() {
  const box = $('thumbs');
  box.innerHTML = '';
  pages.forEach((p, i) => {
    const t = document.createElement('div');
    t.className = 'thumb' + (p === cur ? ' current' : '');
    t.draggable = true;
    t.title = docs[p.doc].name + ' ' + (p.index + 1) + '쪽';
    const pic = document.createElement('div');
    pic.className = 'pic';
    const c = thumbCanvas(p);
    c.style.transform = `rotate(${p.rot}deg)`;
    pic.appendChild(c);
    t.appendChild(pic);
    const row = document.createElement('div');
    row.className = 'row';
    row.innerHTML = `<label><input type="checkbox" ${p.sel ? 'checked' : ''}> ${i + 1}쪽</label>
      <span><button data-a="rot" title="오른쪽으로 90도 돌리기">돌리기</button>
      <button data-a="del" title="이 쪽을 새 PDF에서 빼기">빼기</button></span>
      <span class="touch-only"><button data-a="prev" ${i ? '' : 'disabled'}>◀ 앞으로</button>
      <button data-a="next" ${i < pages.length - 1 ? '' : 'disabled'}>뒤로 ▶</button></span>`;
    t.appendChild(row);
    const shift = (to) => (e) => { e.stopPropagation(); movePage(i, to); box.children[pages.indexOf(p)].scrollIntoView({ block: 'nearest', inline: 'nearest' }); };
    row.querySelector('[data-a=prev]').onclick = shift(i - 1);
    row.querySelector('[data-a=next]').onclick = shift(i + 2);
    row.querySelector('input').onchange = (e) => { p.sel = e.target.checked; updateSelCount(); };
    row.querySelector('[data-a=rot]').onclick = (e) => {
      e.stopPropagation(); snapshot(); p.rot = (p.rot + 90) % 360; renderThumbs();
    };
    row.querySelector('[data-a=del]').onclick = (e) => {
      e.stopPropagation(); snapshot();
      pages.splice(i, 1);
      if (cur === p) { cur = pages[i] || pages[i - 1] || null; selItem = null; renderEditor(); }
      renderThumbs();
    };
    row.querySelector('label').onclick = (e) => e.stopPropagation();
    t.onclick = () => { cur = p; selItem = null; renderThumbs(); renderEditor(); };
    t.ondragstart = (e) => { dragFrom = i; e.dataTransfer.setData('text/plain', String(i)); };
    t.ondragover = (e) => { if (dragFrom >= 0) { e.preventDefault(); t.classList.add('drop-before'); } };
    t.ondragleave = () => t.classList.remove('drop-before');
    t.ondrop = (e) => {
      e.preventDefault(); e.stopPropagation();
      if (dragFrom < 0 || dragFrom === i) { dragFrom = -1; renderThumbs(); return; }
      movePage(dragFrom, i);
    };
    t.ondragend = () => { dragFrom = -1; };
    box.appendChild(t);
  });
  updateSelCount();
  box.ondragover = (e) => { if (dragFrom >= 0) e.preventDefault(); };
  box.ondrop = (e) => { if (dragFrom >= 0) { e.preventDefault(); movePage(dragFrom, pages.length); } };
}

function updateSelCount() {
  const n = pages.filter((p) => p.sel).length;
  $('save-selected').disabled = !n;
  $('save-selected').textContent = `체크한 쪽만 새 PDF로 저장 (${n}쪽 선택)`;
}

// from 쪽을 to 쪽 앞으로 옮긴다(to === pages.length 이면 맨 뒤로).
function movePage(from, to) {
  snapshot();
  const [m] = pages.splice(from, 1);
  pages.splice(to > from ? to - 1 : to, 0, m);
  dragFrom = -1;
  renderThumbs();
}

// ---------- 서식 칸 ----------
function renderForms() {
  const box = $('form-fields');
  box.innerHTML = '';
  let any = false;
  docs.forEach((d) => {
    if (!d.fields.length && !d.xfa) return;
    any = true;
    const h = document.createElement('div');
    h.innerHTML = `<strong></strong>`;
    h.firstChild.textContent = d.name;
    box.appendChild(h);
    if (d.xfa) {
      const w = document.createElement('p');
      w.className = 'warn';
      w.textContent = '이 파일은 XFA 서식이라 여기서 칸을 채울 수 없습니다. 쪽 정리와 글자·그림 넣기는 됩니다.';
      box.appendChild(w);
      return;
    }
    d.fields.forEach((f) => {
      const row = document.createElement('div');
      row.className = 'field-row';
      const lab = document.createElement('label');
      const inp = document.createElement('input');
      if (f.kind === 'text') {
        lab.textContent = f.name;
        inp.type = 'text'; inp.value = f.value;
        inp.oninput = () => { f.value = inp.value; f.changed = true; };
        row.append(lab, inp);
      } else {
        inp.type = 'checkbox'; inp.checked = f.value;
        inp.onchange = () => { f.value = inp.checked; f.changed = true; };
        lab.append(inp, ' ' + f.name);
        row.append(lab);
      }
      inp.dataset.field = f.name;
      box.appendChild(row);
    });
  });
  $('form-panel').hidden = !any;
}

// ---------- 크게 보기 ----------
let renderToken = 0, stageWidth = 0;
async function renderEditor() {
  const token = ++renderToken;
  view = null;
  $('stage').hidden = !cur;
  $('stage-empty').hidden = !!cur;
  showItemPanel();
  if (!cur) { $('editor-title').textContent = ''; return; }
  const p = cur;
  $('editor-title').textContent = `— ${pages.indexOf(p) + 1}쪽 (${docs[p.doc].name})` +
    (p.rot ? ` · 돌리기 ${p.rot}°는 저장할 때 적용됩니다` : '');
  const pg = await docs[p.doc].pdf.getPage(p.index + 1);
  const vp1 = pg.getViewport({ scale: 1 });
  stageWidth = $('stage-wrap').clientWidth;
  const avail = Math.max(300, stageWidth - 40);
  const scale = Math.min(2, avail / vp1.width);
  const vp = pg.getViewport({ scale });
  const dpr = window.devicePixelRatio || 1;
  const off = document.createElement('canvas');
  off.width = Math.floor(vp.width * dpr); off.height = Math.floor(vp.height * dpr);
  await pg.render({ canvasContext: off.getContext('2d'), viewport: vp, transform: [dpr, 0, 0, dpr, 0, 0] }).promise;
  if (token !== renderToken) return;
  const c = $('page-canvas');
  c.width = off.width; c.height = off.height;
  c.style.width = vp.width + 'px'; c.style.height = vp.height + 'px';
  c.getContext('2d').drawImage(off, 0, 0);
  const tc = await pg.getTextContent();
  if (token !== renderToken) return;
  const runs = textRuns(tc, vp1);
  view = { scale, vp: vp1, runs, tilted: tc.items.filter((it) => it.str && it.str.trim()).length - runs.length };
  $('overlay').style.width = vp.width + 'px';
  $('overlay').style.height = vp.height + 'px';
  drawOverlay();
}

// pdf.js 글자 조각 → 화면(배율 1) 좌표 상자. 화면에서 0·90·180·270°로 놓인 글자만 다룬다(그 밖의 기울기는 안내만).
function textRuns(tc, vp1) {
  const runs = [];
  tc.items.forEach((it, k) => {
    if (!it.str || !it.str.trim()) return;
    const t = pdfjsLib.Util.transform(vp1.transform, it.transform);
    const size = Math.hypot(t[2], t[3]);
    const deg = Math.atan2(t[1], t[0]) * 180 / Math.PI;   // 화면에서 시계 방향 각도
    const q = Math.round(deg / 90) * 90;
    if (!size || Math.abs(deg - q) > 1) return;
    const angle = (q + 360) % 360, a = angle * Math.PI / 180;
    const dir = [Math.cos(a), Math.sin(a)], up = [dir[1], -dir[0]];
    const w = it.width * vp1.scale;
    const xs = [], ys = [];
    for (const u of [-1, w + 1]) for (const v of [-0.25 * size, 0.95 * size]) {
      xs.push(t[4] + dir[0] * u + up[0] * v); ys.push(t[5] + dir[1] * u + up[1] * v);
    }
    const x = Math.min(...xs), y = Math.min(...ys);
    runs.push({ key: k, str: it.str, x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y, ox: t[4], base: t[5], size, angle });
  });
  return runs;
}

function px(v) { return v * view.scale + 'px'; }

function drawOverlay() {
  const ov = $('overlay');
  ov.innerHTML = '';
  ov.classList.toggle('tool-on', !!tool && tool !== 'replace');
  ov.classList.toggle('draw', tool === 'cover' || tool === 'erase');
  if (!cur || !view) return;
  showToolHint();
  if (tool === 'replace') {
    const done = new Set(cur.items.filter((i) => i.type === 'replace').map((i) => i.runKey));
    view.runs.filter((r) => !done.has(r.key)).forEach((r) => {
      const d = document.createElement('div');
      d.className = 'run';
      d.title = '눌러서 고치기: ' + r.str;
      Object.assign(d.style, { left: px(r.x), top: px(r.y), width: px(r.w), height: px(r.h) });
      d.onpointerdown = (e) => e.stopPropagation();
      d.onclick = (e) => {
        e.stopPropagation();
        snapshot();
        const it = { type: 'replace', runKey: r.key, x: r.x, y: r.y, w: r.w, h: r.h, ox: r.ox, base: r.base, angle: r.angle,
          size: Math.round(r.size * 10) / 10, text: r.str, color: '#000000', erase: false };
        cur.items.push(it);
        select(it, true);
      };
      ov.appendChild(d);
    });
  }
  cur.items.forEach((it) => ov.appendChild(itemEl(it)));
}

function itemEl(it) {
  const d = document.createElement('div');
  d.className = 'item ' + it.type + (it === selItem ? ' sel' : '');
  const s = view.scale;
  if (it.type === 'text' || it.type === 'replace') {
    const t = document.createElement('div');
    t.className = 't';
    t.textContent = it.text || ' ';
    t.style.fontSize = it.size * s + 'px';
    t.style.color = it.color;
    if (it.type === 'text') {
      Object.assign(d.style, { left: px(it.x), top: px(it.y) });
    } else {
      // 흰 칸은 원래 글자 상자, 새 글자는 원래 밑선에 맞춘다.
      Object.assign(d.style, { left: px(it.x), top: px(it.y), width: px(it.w), height: px(it.h) });
      t.style.position = 'absolute';
      t.style.left = (it.ox - it.x) * s + 'px';
      t.style.top = (it.base - BASE * it.size - it.y) * s + 'px';
      if (it.angle) {
        t.style.transformOrigin = `0 ${BASE * it.size * s}px`;
        t.style.transform = `rotate(${it.angle}deg)`;
      }
    }
    d.appendChild(t);
  } else {
    Object.assign(d.style, { left: px(it.x), top: px(it.y), width: px(it.w), height: px(it.h) });
    if (it.type === 'cover') d.style.background = it.color;
    if (it.type === 'image') { const img = document.createElement('img'); img.src = it.src; d.appendChild(img); }
    const g = document.createElement('div');
    g.className = 'grip';
    g.onpointerdown = (e) => startDrag(e, it, 'resize');
    d.appendChild(g);
  }
  d.onpointerdown = (e) => startDrag(e, it, 'move');
  return d;
}

// 손가락·마우스가 떨어질 때까지 따라간다. 끄는 동안 항목을 다시 그리므로 늘 있는 overlay가 포인터를 잡는다.
function follow(e, mv, up) {
  const ov = $('overlay');
  ov.setPointerCapture(e.pointerId);
  const move = (ev) => { if (ev.pointerId === e.pointerId) mv(ev); };
  const end = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    ov.removeEventListener('pointermove', move); ov.removeEventListener('pointerup', end); ov.removeEventListener('pointercancel', end);
    if (up) up(ev);
  };
  ov.addEventListener('pointermove', move);
  ov.addEventListener('pointerup', end);
  ov.addEventListener('pointercancel', end);
}

function startDrag(e, it, mode) {
  e.stopPropagation();
  select(it, false);
  const sx = e.clientX, sy = e.clientY;
  const o = { x: it.x, y: it.y, w: it.w, h: it.h, ox: it.ox, base: it.base };
  let moved = false;
  const mv = (ev) => {
    const dx = (ev.clientX - sx) / view.scale, dy = (ev.clientY - sy) / view.scale;
    if (!moved) { if (Math.abs(dx) + Math.abs(dy) < 0.5) return; snapshot(); moved = true; }
    if (mode === 'move') {
      it.x = o.x + dx; it.y = o.y + dy;
      if (it.type === 'replace') { it.ox = o.ox + dx; it.base = o.base + dy; }
    } else {
      it.w = Math.max(8, o.w + dx);
      it.h = it.type === 'image' ? it.w * (o.h / o.w) : Math.max(8, o.h + dy);
    }
    drawOverlay();
  };
  follow(e, mv);
}

// 항목을 누른 것과 빈 곳을 누른 것을 가린다. 항목을 누를 때는 글자 칸의 입력 자리를 잃지 않게 한다.
let downOn = $('overlay');
$('overlay').addEventListener('pointerdown', (e) => { downOn = e.target; }, true);
$('overlay').addEventListener('mousedown', (e) => { if (downOn !== $('overlay')) e.preventDefault(); });

// 쪽 위를 눌렀을 때: 고른 도구로 새 항목을 만든다. 화면을 미는 손가락에 놓이지 않게 click에서 한다.
$('overlay').addEventListener('click', (e) => {
  const on = downOn;
  downOn = $('overlay');
  if (!cur || !view || on !== downOn) return;
  const r = $('overlay').getBoundingClientRect();
  const x = (e.clientX - r.left) / view.scale, y = (e.clientY - r.top) / view.scale;
  if (tool === 'text') {
    snapshot();
    const it = { type: 'text', x, y, text: '여기에 글자를 쓰세요', size: 14, color: '#000000' };
    cur.items.push(it);
    setTool(null);
    select(it, true);
  } else if (tool === 'image' && pendingImage) {
    snapshot();
    const w = Math.min(160, pendingImage.w);
    const it = { type: 'image', x, y, w, h: w * pendingImage.h / pendingImage.w, src: pendingImage.src, png: pendingImage.png };
    cur.items.push(it);
    pendingImage = null;
    setTool(null);
    select(it, false);
  } else if (tool !== 'cover' && tool !== 'erase') {
    select(null);
  }
});

// 덮기·지우기는 누른 채 끌어서 칸을 그린다.
$('overlay').addEventListener('pointerdown', (e) => {
  if (!cur || !view) return;
  const r = $('overlay').getBoundingClientRect();
  const x = (e.clientX - r.left) / view.scale, y = (e.clientY - r.top) / view.scale;
  if (tool === 'cover' || tool === 'erase') {
    snapshot();
    const it = tool === 'cover' ? { type: 'cover', x, y, w: 8, h: 8, color: '#ffffff' } : { type: 'erase', x, y, w: 8, h: 8 };
    cur.items.push(it);
    const mv = (ev) => {
      it.w = Math.max(8, (ev.clientX - r.left) / view.scale - x);
      it.h = Math.max(8, (ev.clientY - r.top) / view.scale - y);
      drawOverlay();
    };
    follow(e, mv, (ev) => {
      if (ev.type === 'pointercancel') { $('undo-btn').onclick(); return; }   // 두 손가락 확대로 바뀐 것
      if (it.w < 10 && it.h < 10) { it.w = 120; it.h = 24; }
      select(it, false);
    });
  }
});

// ---------- 도구 ----------
const HINTS = {
  text: '글자를 넣을 곳을 누르세요. 넣은 뒤 나오는 칸에서 글자·크기·색을 바꿉니다.',
  cover: '누른 채 끌어서 칸을 그리세요. 덮인 글자는 PDF 안에 남아 복사·검색됩니다 — 개인정보 가림 용도로 쓰지 마십시오.',
  replace: '점선 상자(원래 글자)를 누르세요. 원래 글자를 흰 칸으로 덮고 새 글자를 얹습니다 (원래 글자는 PDF 안에 남아 있을 수 있음).',
  erase: '지울 곳을 누른 채 끌어서 고르세요. 저장할 때 그 안의 글자·그림을 PDF에서 실제로 없앱니다(저장본에서는 되살릴 수 없음).',
  image: '그림을 놓을 곳을 누르세요. 놓은 뒤 끌어서 옮기고, 오른쪽 아래 파란 점으로 크기를 바꿉니다.',
};
// 안내는 한 줄로만 보인다. 덮어 쓰기를 못 하는 쪽이면 그 까닭을 알린다.
function showToolHint() {
  let msg = HINTS[tool] || '위에서 할 일을 고른 뒤 쪽 위를 누르세요. 넣은 항목은 끌어서 옮깁니다.';
  if (tool === 'replace' && view && !view.runs.length) {
    msg = view.tilted
      ? "이 쪽의 글자는 화면에서 비스듬히 기울어져 있어(90°·180°·270°가 아닌 각도) 덮어 쓰기를 할 수 없습니다. '흰 칸 덮기' 뒤 '글자 넣기'를 쓰세요."
      : "이 쪽에는 글자 정보가 없습니다(스캔한 그림 등). 덮어 쓰기를 쓸 수 없습니다. '흰 칸 덮기' 뒤 '글자 넣기'를 쓰세요.";
  }
  $('tool-hint').textContent = msg;
  $('tool-hint').className = tool === 'cover' || tool === 'replace' || tool === 'erase' ? 'warn' : 'hint';
}
function setTool(t) {
  tool = t;
  document.querySelectorAll('.tool').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
  showToolHint();
  drawOverlay();
}
document.querySelectorAll('.tool').forEach((b) => {
  b.onclick = () => setTool(tool === b.dataset.tool ? null : b.dataset.tool);
});

function useImage(src, png) {
  const img = new Image();
  img.onload = () => { pendingImage = { src, png, w: img.naturalWidth, h: img.naturalHeight }; setTool('image'); };
  img.src = src;
}
$('image-input').onchange = (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  const rd = new FileReader();
  rd.onload = () => useImage(rd.result, f.type === 'image/png');
  rd.readAsDataURL(f);
};

// 서명 그리기
const sc = $('sign-canvas'), sctx = sc.getContext('2d');
const signAt = (e) => [e.offsetX * sc.width / sc.clientWidth, e.offsetY * sc.height / sc.clientHeight];   // 좁은 화면에서는 칸이 줄어 보인다
let drawing = false, inked = false;
$('sign-btn').onclick = () => { sctx.clearRect(0, 0, sc.width, sc.height); inked = false; $('sign-modal').hidden = false; };
sc.onpointerdown = (e) => { drawing = true; sctx.beginPath(); sctx.moveTo(...signAt(e)); sc.setPointerCapture(e.pointerId); };
sc.onpointermove = (e) => {
  if (!drawing) return;
  sctx.lineWidth = 3; sctx.lineCap = 'round'; sctx.lineJoin = 'round'; sctx.strokeStyle = '#111';
  sctx.lineTo(...signAt(e)); sctx.stroke(); inked = true;
};
sc.onpointerup = () => { drawing = false; };
$('sign-clear').onclick = () => { sctx.clearRect(0, 0, sc.width, sc.height); inked = false; };
$('sign-cancel').onclick = () => { $('sign-modal').hidden = true; };
$('sign-ok').onclick = () => {
  if (!inked) { alert('먼저 서명을 그려 주세요.'); return; }
  $('sign-modal').hidden = true;
  useImage(sc.toDataURL('image/png'), true);
};

// ---------- 고른 항목 ----------
function select(it, focusText) {
  selItem = it;
  showItemPanel();
  drawOverlay();
  // PC에서는 놓자마자 Delete 키로 뺄 수 있게 글자 칸으로 옮기지 않는다.
  if (focusText && it && TOUCH) { $('item-text').focus(); $('item-text').select(); showAbovePanel(); }
}
// 휴대폰에서는 고른 항목 칸이 화면 아래에 붙는다. 고치는 항목이 그 뒤에 가리면 화면을 밀어 보이게 한다.
function showAbovePanel() {
  const el = $('overlay').querySelector('.item.sel'), panel = $('item-panel');
  if (!el || getComputedStyle(panel).position !== 'fixed') return;
  const d = el.getBoundingClientRect().bottom + 12 - panel.getBoundingClientRect().top;
  if (d > 0) window.scrollBy(0, d);
}
let editSnap = false;
function showItemPanel() {
  const it = selItem && cur && cur.items.includes(selItem) ? selItem : null;
  $('item-panel').hidden = !it;
  if (!it) return;
  const hasText = it.type === 'text' || it.type === 'replace';
  $('item-text-wrap').hidden = !hasText;
  $('item-color-wrap').hidden = it.type === 'image' || it.type === 'erase';
  $('item-erase-wrap').hidden = it.type !== 'replace';
  if (hasText) { $('item-text').value = it.text; $('item-size').value = it.size; }
  if (it.color) $('item-color').value = it.color;
  if (it.type === 'replace') $('item-erase').checked = it.erase;
  editSnap = false;
}
function editItem(fn) {
  if (!selItem) return;
  if (!editSnap) { snapshot(); editSnap = true; }
  fn(selItem);
  drawOverlay();
}
$('item-text').oninput = (e) => editItem((it) => { it.text = e.target.value; });
$('item-size').oninput = (e) => { const v = parseFloat(e.target.value); if (v > 0) editItem((it) => { it.size = v; }); };
$('item-color').oninput = (e) => editItem((it) => { it.color = e.target.value; });
$('item-erase').onchange = (e) => editItem((it) => { it.erase = e.target.checked; });
$('item-delete').onclick = deleteSelected;
$('item-close').onclick = () => select(null);
function deleteSelected() {
  if (!selItem || !cur) return;
  snapshot();
  cur.items = cur.items.filter((i) => i !== selItem);
  selItem = null;
  showItemPanel();
  drawOverlay();
}
window.addEventListener('keydown', (e) => {
  if (e.key === 'Delete' && selItem && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) deleteSelected();
});

// ---------- 저장 ----------
function hexColor(h) {
  const n = parseInt(h.slice(1), 16);
  return rgb((n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255);
}
function dataUrlBytes(u) { return Uint8Array.from(atob(u.split(',')[1]), (c) => c.charCodeAt(0)); }

// 진짜 지우기: MuPDF(AGPL)로 고른 영역의 글자·그림을 PDF에서 없앤다. 쓸 때 처음 한 번만 읽어 들인다.
let mupdfLib = null;
async function getMupdf() {
  if (mupdfLib) return mupdfLib;
  for (const src of ['vendor/mupdf/mupdf-wasm-data.js', 'vendor/mupdf/mupdf.js']) {
    await new Promise((ok, no) => {
      const s = document.createElement('script');
      s.src = src; s.onload = ok; s.onerror = () => no(new Error(src + ' 파일을 읽지 못했습니다'));
      document.head.appendChild(s);
    });
  }
  const gz = new Blob([b64bytes(window.MUPDF_WASM_GZ_B64)]).stream().pipeThrough(new DecompressionStream('gzip'));
  mupdfLib = await window.loadMupdf(await new Response(gz).arrayBuffer());
  return mupdfLib;
}

// rects: Map(쪽 번호 → [{x,y,w,h}] 화면(배율 1) 좌표 = MuPDF 쪽 좌표)
async function redact(bytes, rects) {
  const mupdf = await getMupdf();
  const doc = mupdf.Document.openDocument(bytes, 'application/pdf');
  for (const [index, list] of rects) {
    const page = doc.loadPage(index);
    list.forEach((r) => page.createAnnotation('Redact').setRect([r.x, r.y, r.x + r.w, r.y + r.h]));
    // 검은 상자 없음 · 그림은 상자 안 화소만 · 선은 상자에 다 덮인 것만 · 글자는 지움
    page.applyRedactions(false, mupdf.PDFPage.REDACT_IMAGE_PIXELS, mupdf.PDFPage.REDACT_LINE_ART_REMOVE_IF_COVERED, mupdf.PDFPage.REDACT_TEXT_REMOVE);
  }
  return doc.saveToBuffer('').asUint8Array().slice();
}

async function loadSource(d, list) {
  const doc = docs[d];
  const rects = new Map();
  list.filter((p) => p.doc === d).forEach((p) => {
    const r = p.items.filter((i) => i.type === 'erase' || (i.type === 'replace' && i.erase));
    if (r.length) rects.set(p.index, (rects.get(p.index) || []).concat(r));
  });
  const src = await PDFDocument.load(rects.size ? await redact(doc.bytes, rects) : doc.bytes);
  if (doc.fields.some((f) => f.changed)) {
    src.registerFontkit(fontkit);
    const f = await src.embedFont(FONT_BYTES, { subset: true });
    const form = src.getForm();
    doc.fields.forEach((fd) => {
      if (fd.kind === 'text') form.getTextField(fd.name).setText(fd.value);
      else if (fd.value) form.getCheckBox(fd.name).check();
      else form.getCheckBox(fd.name).uncheck();
    });
    form.updateFieldAppearances(f);
    form.flatten();
    // pdf-lib flatten 뒤에 쪽의 Annots가 지워진 입력 칸을 아직 가리켜 다른 PDF 프로그램이 오류를 내므로 끊긴 참조를 뺀다.
    src.getPages().forEach((pg) => {
      const a = pg.node.Annots();
      if (!a) return;
      for (let i = a.size() - 1; i >= 0; i--) {
        const r = a.get(i);
        if (r instanceof PDFLib.PDFRef && !src.context.lookup(r)) a.remove(i);
      }
    });
  }
  return src;
}

// 화면(배율 1) 좌표의 항목을 PDF 쪽에 그린다. vp.convertToPdfPoint가 쪽의 원래 회전·여백을 계산한다.
async function drawItems(page, p, font) {
  if (!p.items.length) return;
  const vp = (await docs[p.doc].pdf.getPage(p.index + 1)).getViewport({ scale: 1 });
  const rot = degrees(vp.rotation);
  const pt = (x, y) => vp.convertToPdfPoint(x, y);
  const box = (it, opts) => { const [x, y] = pt(it.x, it.y + it.h); return { x, y, width: it.w, height: it.h, rotate: rot, ...opts }; };
  // angle: 화면에서 시계 방향으로 누운 각도(덮어 쓰기 글자가 원래 글자 방향을 따른다).
  const text = (str, x, base, size, color, angle = 0) => {
    const a = angle * Math.PI / 180, down = [-Math.sin(a), Math.cos(a)];
    str.split('\n').forEach((line, i) => {
      if (!line) return;
      const [px, py] = pt(x + down[0] * i * LH * size, base + down[1] * i * LH * size);
      page.drawText(line, { x: px, y: py, size, font, color: hexColor(color), rotate: degrees(vp.rotation - angle) });
    });
  };
  for (const it of p.items) {
    if (it.type === 'cover') page.drawRectangle(box(it, { color: hexColor(it.color) }));
    else if (it.type === 'replace') {
      page.drawRectangle(box(it, { color: rgb(1, 1, 1) }));
      text(it.text, it.ox, it.base, it.size, it.color, it.angle);
    } else if (it.type === 'text') text(it.text, it.x, it.y + BASE * it.size, it.size, it.color);
    else if (it.type === 'image') {
      const b = dataUrlBytes(it.src);
      const img = it.png ? await page.doc.embedPng(b) : await page.doc.embedJpg(b);
      const o = box(it);
      page.drawImage(img, o);
    }
  }
}

async function savePages(list, suffix) {
  if (!list.length) { alert('저장할 쪽이 없습니다.'); return; }
  busy(true);
  try {
    const out = await PDFDocument.create();
    out.registerFontkit(fontkit);
    const font = await out.embedFont(FONT_BYTES, { subset: true });
    const srcs = new Map();
    for (const p of list) {
      if (!srcs.has(p.doc)) srcs.set(p.doc, await loadSource(p.doc, list));
      const [page] = await out.copyPages(srcs.get(p.doc), [p.index]);
      out.addPage(page);
      const intrinsic = page.getRotation().angle;
      await drawItems(page, p, font);
      page.setRotation(degrees((intrinsic + p.rot) % 360));
    }
    const bytes = await out.save();
    const name = docs[list[0].doc].name.replace(/\.pdf$/i, '') + suffix + '.pdf';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    offerShare(new File([bytes], name, { type: 'application/pdf' }));
  } catch (e) { fail('저장하지 못했습니다.', e); }
  busy(false);
}

// 휴대폰처럼 파일을 다른 앱으로 보낼 수 있는 기기에서만 공유 단추를 보인다.
function offerShare(file) {
  if (!TOUCH || !navigator.canShare || !navigator.canShare({ files: [file] })) return;
  $('share-btn').hidden = false;
  $('share-btn').onclick = () => navigator.share({ files: [file] }).catch((e) => { if (e.name !== 'AbortError') fail('공유하지 못했습니다.', e); });
}

// "1-3, 5" → 쪽 목록(지금 보이는 순서 기준)
function parseRange(s) {
  const out = [];
  for (const part of s.split(',')) {
    const t = part.trim();
    if (!t) continue;
    const m = t.match(/^(\d+)\s*(?:-\s*(\d+))?$/);
    if (!m) return null;
    const a = +m[1], b = m[2] ? +m[2] : a;
    if (a < 1 || b > pages.length || a > b) return null;
    for (let i = a; i <= b; i++) out.push(pages[i - 1]);
  }
  return out;
}

$('save-all').onclick = () => savePages(pages, '_편집');
$('save-selected').onclick = () => {
  savePages(pages.filter((p) => p.sel), '_선택');
};
$('save-range').onclick = () => {
  const list = parseRange($('range-input').value);
  if (!list || !list.length) { alert(`쪽 범위를 다시 적어 주세요. 예: 1-3, 5 (지금 전체 ${pages.length}쪽)`); return; }
  savePages(list, '_범위');
};

// ---------- 도움말 ----------
const CHANGELOG = window.PDFEDIT_CHANGELOG;
const VERSION = CHANGELOG[0].version;
const REPO = 'https://github.com/KimJin777/pdfEdit';
const UPDATE_URL = 'https://raw.githubusercontent.com/KimJin777/pdfEdit/main/changelog.js';
const SETUP_URL = REPO + '/releases/latest/download/pdfEdit-setup.exe';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const logHtml = (log) => log.map((v) => `<h4>${esc(v.version)} (${esc(v.date)})</h4><ul>${v.items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`).join('');
// "1.10.0"이 "1.9.0"보다 새 버전(숫자로 비교)
function isNewer(a, b) {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}
function showHelp(title, html) {
  $('help-menu').hidden = true;
  $('help-title').textContent = title;
  $('help-body').innerHTML = html;
  $('help-modal').hidden = false;
}
async function checkUpdate() {
  if (WEB) {
    showHelp('업데이트 확인', `<p>웹 주소로 연 PDF 편집기는 인터넷에 연결된 채로 열 때마다 스스로 새 버전이 됩니다. 따로 받을 것은 없습니다. (지금 ${esc(VERSION)})</p>`);
    return;
  }
  showHelp('업데이트 확인', '<p>확인하는 중입니다…</p>');
  let log;
  try {
    const r = await fetch(UPDATE_URL + '?nocache=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const s = await r.text();
    log = JSON.parse(s.slice(s.indexOf('=') + 1).trim().replace(/;$/, ''));
  } catch (e) {
    console.warn(e);
    showHelp('업데이트 확인', '<p>인터넷에 연결되지 않아 확인하지 못했습니다.</p>');
    return;
  }
  const latest = log[0].version;
  if (!isNewer(latest, VERSION)) { showHelp('업데이트 확인', `<p>최신 버전입니다 (${esc(VERSION)}).</p>`); return; }
  showHelp('업데이트 확인', `<p>새 버전 <strong>${esc(latest)}</strong>이 있습니다. (지금 ${esc(VERSION)})</p>`
    + logHtml(log.filter((v) => isNewer(v.version, VERSION)))
    + '<p><button id="help-get" class="btn primary">지금 받기</button></p>'
    + '<p class="hint">내려받은 pdfEdit-setup.exe를 실행해 설치하면 옛 버전이 새 버전으로 바뀝니다.</p>');
  $('help-get').onclick = () => window.open(SETUP_URL);
}
const helpActions = {
  changelog: () => showHelp('새 기능·변경 이력', logHtml(CHANGELOG)),
  update: checkUpdate,
  request: () => {
    window.open(REPO + '/issues/new');
    showHelp('기능 추가 요청', '<p>새 창의 GitHub 화면에서 바라는 기능을 적어 주세요.</p><p class="hint">글을 쓰려면 GitHub에 로그인해야 합니다(계정이 없으면 무료로 만들 수 있습니다).</p>');
  },
  about: () => showHelp('PDF 편집기 정보', `<p><strong>PDF 편집기 ${esc(VERSION)}</strong><br>인터넷 없이 내 기기에서 쓰는 PDF 편집기</p>`
    + `<p>라이선스: GNU AGPL 3.0 이상<br>소스: <a href="${REPO}" target="_blank">${REPO}</a></p>`
    + '<p>들어 있는 것:</p><ul><li>pdf.js — Apache-2.0</li><li>pdf-lib — MIT</li><li>fontkit — MIT</li>'
    + '<li>Noto Sans KR 글꼴 — SIL Open Font License 1.1</li><li>MuPDF — GNU AGPL 3.0 이상</li></ul>'),
};
$('help-btn').onclick = (e) => { e.stopPropagation(); $('help-menu').hidden = !$('help-menu').hidden; };
$('help-menu').onclick = (e) => { const a = e.target.dataset.help; if (a) helpActions[a](); };
$('help-close').onclick = () => { $('help-modal').hidden = true; };
document.addEventListener('click', () => { $('help-menu').hidden = true; });
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { $('help-menu').hidden = true; $('help-modal').hidden = true; }
});

// ---------- 휴대폰 ----------
// 웹 주소로 열었을 때만: 홈 화면에 추가, 인터넷 없이 다시 열기(sw.js)
if (WEB) {
  document.head.insertAdjacentHTML('beforeend', '<link rel="manifest" href="manifest.webmanifest"><link rel="icon" href="icons/192.png"><link rel="apple-touch-icon" href="icons/180.png">');
  if (navigator.serviceWorker) navigator.serviceWorker.register('sw.js').catch((e) => console.warn(e));
}
// 휴대폰을 눕히거나 세우면 쪽을 새 너비에 맞춘다.
if (TOUCH) window.addEventListener('resize', () => {
  if (cur && $('stage-wrap').clientWidth !== stageWidth) renderEditor();
  else if (document.activeElement === $('item-text')) showAbovePanel();   // 자판이 올라왔을 때
});

setTool(null);
