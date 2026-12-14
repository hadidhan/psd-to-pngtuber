// "Only this" view toggle in the layer bar: node part-cutter/tests/solo_test.js
const path = require('path'), fs = require('fs'), os = require('os');
const C = require('../../magenta-patch/src/core.js');
const { chromium } = require('playwright');
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('  ok', m); };
const W = 300, H = 200;
function testPSD() { // three squares: Red at left (root), Green and Blue inside the folder "Grp"
  const sq = (x0, c) => { const d = new Uint8ClampedArray(W * H * 4); for (let y = 50; y < 150; y++) for (let x = x0; x < x0 + 80; x++) d.set(c, (y * W + x) * 4); return d; };
  const G = [{ id: 1, name: 'Grp', hidden: false, open: true }];
  const mk = (x0, c) => { const d = new Uint8ClampedArray(W * H * 4); for (let y = 165; y < 195; y++) for (let x = x0; x < x0 + 60; x++) d.set(c, (y * W + x) * 4); return d; };
  const M = [{ id: 2, name: 'MARKS', hidden: false, open: true }];
  const chunks = C.writePSD({ width: W, height: H, layers: [
    { name: 'MarkA', x: 0, y: 0, w: W, h: H, rgba: mk(20, [255, 0, 255, 255]), path: M }, { name: 'MarkB', x: 0, y: 0, w: W, h: H, rgba: mk(220, [255, 255, 0, 255]), path: M },
    { name: 'Green', x: 0, y: 0, w: W, h: H, rgba: sq(110, [0, 200, 0, 255]), path: G }, { name: 'Blue', x: 0, y: 0, w: W, h: H, rgba: sq(210, [0, 0, 220, 255]), path: G },
    { name: 'Red', x: 0, y: 0, w: W, h: H, rgba: sq(10, [220, 0, 0, 255]), path: [] }] });
  const f = path.join(os.tmpdir(), 'pc_solo.psd'); fs.writeFileSync(f, Buffer.concat(chunks.map(c => Buffer.from(c.buffer, c.byteOffset, c.length)))); return f;
}
(async () => {
  const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto('file://' + path.resolve(__dirname, '../index.html'));
  await page.setInputFiles('#file', testPSD());
  await page.waitForFunction(() => window.__PC.D && document.getElementById('busy').style.display === 'none');
  // which squares are drawn on screen: sample the art canvas at each square's centre
  const seen = () => page.evaluate(async () => { await new Promise(r => setTimeout(r, 300)); const P = window.__PC, c = document.getElementById('cvb'), g = c.getContext('2d'), v = P.view, dpr = devicePixelRatio || 1;
    const at = (x, y) => { const d = g.getImageData(Math.round((x * v.s + v.ox) * dpr), Math.round((y * v.s + v.oy) * dpr), 1, 1).data; return [d[0], d[1], d[2]]; };
    const r = at(50, 100), gr = at(150, 100), b = at(250, 100); const ma = at(50, 180), mb = at(250, 180); return { red: r[0] > 180 && r[1] < 80, green: gr[1] > 160 && gr[0] < 80, blue: b[2] > 180 && b[0] < 80, markA: ma[0] > 150 && ma[2] > 100 && ma[1] < 170, markB: mb[0] > 150 && mb[1] > 100 && mb[2] < 100 }; });
  const pick = name => page.evaluate(n => { const P = window.__PC; const find = arr => { for (const x of arr) { if (x.name === n) return x; if (x.kids) { const f = find(x.kids); if (f) return f; } } }; P.act = find(P.D.root); P.list(); P.ui(); }, name);
  let s = await seen(); ok(s.red && s.green && s.blue, 'all layers shown at the start');
  await pick('Green'); await page.click('#lsolo'); s = await seen();
  ok(!s.red && s.green && !s.blue, 'Only this on a layer: just that layer is shown');
  await pick('Grp'); s = await seen(); ok(!s.red && s.green && s.blue, 'Only this on a folder: everything inside the folder, nothing else');
  await pick('Red'); s = await seen(); ok(s.red && !s.green && !s.blue, 'picking another layer follows it');
  const eyes = await page.evaluate(() => window.__PC.layers().map(l => l.hidden).join()); ok(!/true/.test(eyes), 'the eye toggles are not changed');
  await pick('MarkA'); s = await seen(); ok(s.red && s.green && s.blue && s.markA && !s.markB, 'Only this on a mark: the art stays, only the other marks are hidden');
  await page.evaluate(() => { const P = window.__PC, L = P.layers(), a = L.find(l => l.name === 'Red'), b = L.find(l => l.name === 'Blue'); P.setPicked([a, b]); });
  s = await seen(); ok(s.red && !s.green && s.blue && !s.markA && !s.markB, 'several picked layers are all shown');
  await page.click('#lsolo'); s = await seen(); ok(s.red && s.green && s.blue && s.markA && s.markB, 'clicking again shows all layers');
  ok(!errs.length, 'no page errors ' + errs.join(' | '));
  await browser.close(); console.log('solo_test passed');
})().catch(e => { console.error(e.message); process.exit(1); });
