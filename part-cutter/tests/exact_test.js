// "Exactly my marks": a part must not grow past its mark into unmarked art (he draws marks tight on the line).
// node part-cutter/tests/exact_test.js
const path = require('path'), fs = require('fs'), os = require('os');
const C = require('../../magenta-patch/src/core.js');
const { chromium } = require('playwright');
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('  ok', m); };
const W = 2500, H = 500, A0 = 1000, A1 = 1200; // a cream body over the whole width, an arm in front of it with a 4 px outline
function testPSD() {
  const art = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let c = [250, 240, 220, 255];
    if (x >= A0 && x < A1) c = x < A0 + 4 || x >= A1 - 4 ? [30, 20, 20, 255] : [240, 170, 160, 255]; if (x >= 1600 && x < 1606) c = [25, 20, 40, 255]; art.set(c, (y * W + x) * 4); }
  const mark = new Uint8ClampedArray(W * H * 4); for (let y = 0; y < H; y++) for (let x = A0; x < A1; x++) mark.set([255, 0, 128, 255], (y * W + x) * 4);
  const band = (a, b, c) => { const d = new Uint8ClampedArray(W * H * 4); for (let y = 0; y < H; y++) for (let x = a; x < b; x++) d.set(c, (y * W + x) * 4); return d; };
  const M = [{ id: 1, name: 'MARKS', hidden: false, open: true }];
  const chunks = C.writePSD({ width: W, height: H, layers: [{ name: 'Left', x: 0, y: 0, w: W, h: H, rgba: band(1400, 1600, [0, 200, 255, 255]), path: M }, { name: 'Right', x: 0, y: 0, w: W, h: H, rgba: band(1606, 1800, [255, 200, 0, 255]), path: M },{ name: 'Arm', x: 0, y: 0, w: W, h: H, rgba: mark, path: M }, { name: 'Art', x: 0, y: 0, w: W, h: H, rgba: art, path: [] }] });
  const f = path.join(os.tmpdir(), 'pc_exact.psd'); fs.writeFileSync(f, Buffer.concat(chunks.map(c => Buffer.from(c.buffer, c.byteOffset, c.length)))); return f;
}
(async () => {
  const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto('file://' + path.resolve(__dirname, '../index.html'));
  await page.setInputFiles('#file', testPSD());
  await page.waitForFunction(() => window.__PC.D && document.getElementById('busy').style.display === 'none');
  await page.click('#ctabs [data-tab="auto"]'); await page.selectOption('#amedge', 'exact');
  await page.evaluate(() => { const s = document.getElementById('amshrink'); s.value = 0; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.click('#automk');
  await page.waitForFunction(() => document.getElementById('busy').style.display === 'none' && /Made/.test(document.getElementById('status').textContent), null, { timeout: 120000 });
  const r = await page.evaluate(({ A0, A1 }) => { const L = window.__PC.D.root[0].kids.find(l => l.name === 'Arm'), d = L.c.getContext('2d').getImageData(0, 0, L.c.width, L.c.height).data; let out = 0, far = 0;
    for (let y = 0; y < L.c.height; y++) for (let x = 0; x < L.c.width; x++) if (d[(y * L.c.width + x) * 4 + 3]) { const X = L.x + x; if (X < A0 || X >= A1) out++; if (X < A0 - 2 || X >= A1 + 2) far++; }
    const alphaAt = (n, X, Y) => { const P = window.__PC.D.root[0].kids.find(l => l.name === n); if (!P) return 0; const x = X - P.x, y = Y - P.y; if (x < 0 || y < 0 || x >= P.c.width || y >= P.c.height) return 0; return P.c.getContext('2d').getImageData(x, y, 1, 1).data[3]; };
    let line = 0; for (let X = 1600; X < 1606; X++) if (alphaAt('Left', X, 250) || alphaAt('Right', X, 250)) line++;
    return { out, far, line, x: L.x, w: L.c.width, status: document.getElementById('status').textContent }; }, { A0, A1 });
  ok(/exactly as marked/.test(r.status), 'Exactly my marks, no shrink');
  ok(r.far === 0, `the part does not grow into the unmarked body past its mark (${r.out} px outside the mark, ${r.far} more than 2 px out; layer x ${r.x}..${r.x + r.w})`);
  ok(r.line === 6, 'the lineart between two tight marks still goes to a part (' + r.line + ' of 6 px)');
  ok(!errs.length, 'no page errors ' + errs.join(' | '));
  await browser.close(); console.log('exact_test passed');
})().catch(e => { console.error(e.message); process.exit(1); });
