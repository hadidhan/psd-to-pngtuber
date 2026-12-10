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
  ok(!errs.length, 'no page errors ' + errs.join(' | '));
  await browser.close(); console.log('automarks_test passed');
})().catch(e => { console.error(e.message); process.exit(1); });
