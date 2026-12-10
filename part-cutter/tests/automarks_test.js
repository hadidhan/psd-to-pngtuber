// "From marks" tab: auto cut every part from rough marks in a MARKS folder: node part-cutter/tests/automarks_test.js
const path = require('path'), fs = require('fs'), os = require('os');
globalThis.DecompressionStream ??= require('stream/web').DecompressionStream;
const C = require('../../magenta-patch/src/core.js');
const { chromium } = require('playwright');
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('  ok', m); };
const W = 300, H = 240, CX = 150, CY = 120, RR = 50;
function testPSD() {
  // flat art: a blue body with a dark outline, a skin-coloured head with a dark outline in front of it
  const art = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const d = Math.hypot(x - CX, y - CY), inR = x >= 60 && x < 240 && y >= 40 && y < 200, edgeR = inR && (x < 63 || x >= 237 || y < 43 || y >= 197);
    let c = null;
    if (inR) c = edgeR ? [30, 30, 40, 255] : [70, 100, 210, 255];
    if (d < RR) c = d > RR - 3 ? [40, 25, 25, 255] : [245, 200, 175, 255];
    if (c) art.set(c, (y * W + x) * 4);
  }
  // rough marks: wobbly, a few px too big (about as rough, for this size, as marks on a full model); the body mark covers the whole body (also behind the head)
  const mark = f => { const m = new Uint8ClampedArray(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (f(x, y)) m.set([255, 0, 128, 255], (y * W + x) * 4); return m; };
  const head = mark((x, y) => Math.hypot(x - CX, y - CY) < RR + 2 + 2 * Math.sin(Math.atan2(y - CY, x - CX) * 5));
  const body = mark((x, y) => x >= 57 + 2 * Math.sin(y / 9) && x < 243 && y >= 37 && y < 202 + 2 * Math.sin(x / 7));
  const M = [{ id: 1, name: 'MARKS', hidden: false, open: true }];
  const chunks = C.writePSD({ width: W, height: H, layers: [
    { name: 'Head', x: 0, y: 0, w: W, h: H, rgba: head, path: M }, { name: 'Body', x: 0, y: 0, w: W, h: H, rgba: body, path: M },
    { name: 'Art', x: 0, y: 0, w: W, h: H, rgba: art, path: [] }] });
  const f = path.join(os.tmpdir(), 'pc_marks.psd'); fs.writeFileSync(f, Buffer.concat(chunks.map(c => Buffer.from(c.buffer, c.byteOffset, c.length)))); return f;
}
(async () => {
  const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto('file://' + path.resolve(__dirname, '../index.html'));
  await page.setInputFiles('#file', testPSD());
  await page.waitForFunction(() => window.__PC.D && document.getElementById('busy').style.display === 'none');
  await page.click('#ctabs [data-tab="auto"]');
  ok(await page.isVisible('#automk'), 'the From marks tab shows the Auto cut button');
  await page.click('#automk');
  await page.waitForFunction(() => document.getElementById('busy').style.display === 'none' && /Made/.test(document.getElementById('status').textContent), null, { timeout: 60000 });
  const r = await page.evaluate(({ W, H, CX, CY, RR }) => {
    const P = window.__PC, root = P.D.root, get = n => { const L = root[0].kids.find(l => l.name === n); return { L, d: L.c.getContext('2d').getImageData(0, 0, L.c.width, L.c.height).data }; };
    const a = (o, x, y) => { x -= o.L.x; y -= o.L.y; return x < 0 || y < 0 || x >= o.L.c.width || y >= o.L.c.height ? 0 : o.d[(y * o.L.c.width + x) * 4 + 3]; };
    const px = (o, x, y) => { x -= o.L.x; y -= o.L.y; const k = (y * o.L.c.width + x) * 4; return [o.d[k], o.d[k + 1], o.d[k + 2], o.d[k + 3]]; };
    const head = get('Head'), body = get('Body'); let hIn = 0, hOut = 0, bHole = 0, blue = 0, n = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const d = Math.hypot(x - CX, y - CY);
      if (d < RR - 1 && a(head, x, y) < 128) hIn++; if (d > RR + 1 && a(head, x, y) > 0) hOut++;
      if (d < RR - 4) { n++; const p = px(body, x, y); if (p[3] < 250) bHole++; else if (p[2] > 150 && p[0] < 140) blue++; } }
    return { names: root.map(x => x.name).join(), kids: root[0].kids.map(l => l.name).join(), hidden: root[1].hidden, hIn, hOut, bHole, blue, n, outline: px(body, 150, 198) };
  }, { W, H, CX, CY, RR });
  ok(r.names === 'Parts,Before auto cut' && r.hidden, 'result in "Parts", originals in a hidden "Before auto cut" folder');
  ok(r.kids === 'Head,Body', 'one layer per mark, named after it, front first');
  ok(r.hIn < 30 && r.hOut < 30, `head cut snaps to the real edge, not the rough mark (missing ${r.hIn}, extra ${r.hOut})`);
  ok(r.bHole === 0, 'the body behind the head has no hole');
  ok(r.blue > r.n * 0.9, `the hidden body is patched blue (${r.blue}/${r.n})`);
  ok(r.outline[0] < 80 && r.outline[3] > 200, 'the body outline is kept');
  await page.evaluate(() => window.__PC.undo());
  ok((await page.evaluate(() => window.__PC.D.root.map(x => x.name).join())) === 'MARKS,Art', 'one undo brings back the original layers');
  // marking in the page: + Part, then the lasso paints the mark instead of selecting
  await page.evaluate(() => { const P = window.__PC; P.undo(); }); // back to before the auto cut: MARKS + Art
  await page.evaluate(() => { const P = window.__PC; const A = P.layers().find(l => l.name === 'Art'); const w = P.where(A); P.D.root.splice(0, P.D.root.length, A); P.act = A; });
  await page.fill('#mkname', 'Face'); await page.press('#mkname', 'Enter');
  const m1 = await page.evaluate(() => { const P = window.__PC; return { root: P.D.root.map(n => n.name).join(), act: P.act.name, op: P.D.root[0].opacity }; });
  ok(m1.root === 'MARKS,Art' && m1.act === 'Face' && m1.op === 128, 'Enter in the name box adds a mark layer "Face" in a new half-transparent MARKS folder on top');
  await page.evaluate(({ CX, CY, RR }) => { const P = window.__PC, pts = []; for (let a = 0; a < 6.28; a += 0.1) pts.push([CX + (RR + 3) * Math.cos(a), CY + (RR + 3) * Math.sin(a)]); P.addSel({ t: 'poly', pts }, 'new'); }, { CX, CY, RR });
  const m2 = await page.evaluate(() => { const P = window.__PC, L = P.act, d = L.c.getContext('2d').getImageData(0, 0, L.c.width, L.c.height).data; let n = 0; for (let k = 3; k < d.length; k += 4) if (d[k]) n++; return { n, sel: P.D.sel.length }; });
  ok(m2.n > 7000 && m2.sel === 0, `on a mark layer the lasso paints the mark (${m2.n} px) and makes no selection`);
  await page.click('#mkadd');
  await page.evaluate(() => { const P = window.__PC; P.addSel({ t: 'poly', pts: [[57, 37], [243, 37], [243, 203], [57, 203]] }, 'new'); });
  await page.evaluate(() => { const P = window.__PC; P.addSel({ t: 'poly', pts: [[0, 0], [20, 0], [20, 20]] }, 'sub'); });
  const m3 = await page.evaluate(() => window.__PC.D.root[0].kids.map(l => l.name).join());
  ok(m3 === 'Face,Part 2', 'a new mark goes under the active one (behind it); default names count up');
  await page.click('#automk');
  await page.waitForFunction(() => document.getElementById('busy').style.display === 'none' && /Made/.test(document.getElementById('status').textContent), null, { timeout: 60000 });
  const m4 = await page.evaluate(() => window.__PC.D.root[0].kids.map(l => l.name).join());
  ok(m4 === 'Face,Part 2', 'auto cut uses the marks made in the page: ' + m4);
  // option: cut exactly as marked (no snapping): the Face part then follows the mark, 3 px past the drawn head
  await page.evaluate(() => window.__PC.undo());
  await page.selectOption('#amedge', 'exact'); ok(await page.isHidden('#amlinepx') && await page.isVisible('#amshrink'), 'Exactly my marks hides "Past line" but keeps Shrink');
  await page.fill('#amshrink', '0'); await page.dispatchEvent('#amshrink', 'change');
  await page.click('#automk');
  await page.waitForFunction(() => document.getElementById('busy').style.display === 'none' && /exactly as marked/.test(document.getElementById('status').textContent), null, { timeout: 60000 });
  const ex = await page.evaluate(({ CX, CY, RR }) => { const L = window.__PC.D.root[0].kids.find(l => l.name === 'Face'), d = L.c.getContext('2d').getImageData(0, 0, L.c.width, L.c.height).data; let out = 0;
    for (let y = 0; y < L.c.height; y++) for (let x = 0; x < L.c.width; x++) if (d[(y * L.c.width + x) * 4 + 3] > 127 && Math.hypot(L.x + x - CX, L.y + y - CY) > RR + 1) out++; return out; }, { CX, CY, RR });
  ok(ex > 300, 'Exactly my marks, Shrink 0: the part keeps the whole mark, even past the drawn edge (' + ex + ' px)');
  // Shrink 3 with exact marks: the same mark, 3 px smaller all round
  await page.evaluate(() => window.__PC.undo()); await page.fill('#amshrink', '3'); await page.dispatchEvent('#amshrink', 'change');
  await page.click('#automk');
  await page.waitForFunction(() => document.getElementById('busy').style.display === 'none' && /3 px smaller/.test(document.getElementById('status').textContent), null, { timeout: 60000 });
  const ex3 = await page.evaluate(({ CX, CY, RR }) => { const L = window.__PC.D.root[0].kids.find(l => l.name === 'Face'), d = L.c.getContext('2d').getImageData(0, 0, L.c.width, L.c.height).data; let out = 0;
    for (let y = 0; y < L.c.height; y++) for (let x = 0; x < L.c.width; x++) if (d[(y * L.c.width + x) * 4 + 3] > 127 && Math.hypot(L.x + x - CX, L.y + y - CY) > RR + 1) out++; return out; }, { CX, CY, RR });
  ok(ex3 < ex * 0.5, 'Exactly my marks, Shrink 3: the mark is made smaller all round (' + ex + ' -> ' + ex3 + ' px past the drawn edge)');
  await page.selectOption('#amedge', 'snap');
  const psd = await page.evaluate(() => { const c = window.__PC.buildPSD(); return Array.isArray(c) ? c.length : !!c; });
  ok(psd, 'the result can be saved as PSD');
  // marks for one layer only: a folder in MARKS named like an art layer cuts just that layer (here "Mask", a separate
  // layer over the character); the character's own marks are cut from the character without the mask merged in
  { const Wd = 200, Hd = 160, ch = new Uint8ClampedArray(Wd * Hd * 4), mk = new Uint8ClampedArray(Wd * Hd * 4), mm = new Uint8ClampedArray(Wd * Hd * 4), bm = new Uint8ClampedArray(Wd * Hd * 4);
    for (let y = 0; y < Hd; y++) for (let x = 0; x < Wd; x++) { const k = (y * Wd + x) * 4;
      if (x >= 40 && x < 160 && y >= 20 && y < 150) ch.set(x === 40 || x === 159 || y === 20 || y === 149 ? [20, 20, 30, 255] : (x - 40) % 20 < 3 ? [200, 30, 30, 255] : [90, 160, 90, 255], k); // body with red stripes
      if (x >= 70 && x < 130 && y >= 40 && y < 90) mk.set([240, 240, 250, 255], k); // white mask over it
      if (x >= 66 && x < 134 && y >= 36 && y < 94) mm.set([255, 0, 128, 255], k);
      if (x >= 36 && x < 164 && y >= 16 && y < 154) bm.set([0, 128, 255, 255], k); }
    const MK = { id: 11, name: 'MARKS', hidden: false, open: true }, SUB = { id: 12, name: 'mask', hidden: false, open: true };
    const ch2 = C.writePSD({ width: Wd, height: Hd, layers: [
      { name: 'Mask part', x: 0, y: 0, w: Wd, h: Hd, rgba: mm, path: [MK, SUB] }, { name: 'Body', x: 0, y: 0, w: Wd, h: Hd, rgba: bm, path: [MK] },
      { name: 'Mask', x: 0, y: 0, w: Wd, h: Hd, rgba: mk, path: [] }, { name: 'Character', x: 0, y: 0, w: Wd, h: Hd, rgba: ch, path: [] }] });
    const f2 = path.join(os.tmpdir(), 'pc_marks2.psd'); fs.writeFileSync(f2, Buffer.concat(ch2.map(c => Buffer.from(c.buffer, c.byteOffset, c.length))));
    page.on('dialog', d => d.accept()); await page.setInputFiles('#file', f2);
    await page.waitForFunction(() => window.__PC.D && window.__PC.D.root.length === 3 && document.getElementById('busy').style.display === 'none');
    await page.click('#automk');
    await page.waitForFunction(() => document.getElementById('busy').style.display === 'none' && /Made/.test(document.getElementById('status').textContent), null, { timeout: 60000 });
    const g = await page.evaluate(() => { const P = window.__PC, R = P.D.root; const px = (L, x, y) => { x -= L.x; y -= L.y; if (x < 0 || y < 0 || x >= L.c.width || y >= L.c.height) return [0, 0, 0, 0]; return Array.from(L.c.getContext('2d').getImageData(x, y, 1, 1).data); };
      const body = R.find(n => n.name === 'Parts').kids.find(l => l.name === 'Body'), mask = R.find(n => n.name === 'Mask').kids.find(l => l.name === 'Mask part');
      return { names: R.map(n => n.name).join(), bodyUnder: px(body, 85, 60), bodyStripe: px(body, 100, 60), maskPx: px(mask, 100, 60), maskOut: px(mask, 50, 120)[3] }; });
    ok(g.names === 'Mask,Parts,Before auto cut', 'a MARKS folder named like a layer makes its own folder, in the layers\' order: ' + g.names);
    ok(g.bodyUnder[3] === 255 && g.bodyUnder[1] > 120 && g.bodyStripe[0] > 150, 'the character keeps its own pixels under the separate mask layer (not cut, not patched)');
    ok(g.maskPx[0] > 230 && g.maskOut === 0, 'the mask marks cut only the mask layer'); }
  ok(!errs.length, 'no page errors ' + errs.join(' | '));
  await browser.close(); console.log('automarks_test passed');
})().catch(e => { console.error(e.message); process.exit(1); });
