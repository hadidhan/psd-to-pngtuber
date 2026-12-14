// "Remove leftovers" tool (background-eraser style): node part-cutter/tests/leftover_test.js
const path = require('path'), fs = require('fs'), os = require('os');
globalThis.DecompressionStream ??= require('stream/web').DecompressionStream;
const C = require('../../magenta-patch/src/core.js');
const { chromium } = require('playwright');
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('  ok', m); };
(async () => {
  // a white leftover area with a red part in it, a black line splitting it into left and right
  const W = 200, H = 120, px = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const k = (y * W + x) * 4;
    px.set(x >= 98 && x <= 101 ? [20, 20, 30, 255] : Math.hypot(x - 60, y - 60) < 15 ? [220, 40, 40, 255] : [250, 250, 248, 255], k); }
  const chunks = C.writePSD({ width: W, height: H, layers: [{ name: 'Art', x: 0, y: 0, w: W, h: H, rgba: px, path: [] }] });
  const f = path.join(os.tmpdir(), 'pc_lefto.psd'); fs.writeFileSync(f, Buffer.concat(chunks.map(c => Buffer.from(c.buffer, c.byteOffset, c.length))));
  const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto('file://' + path.resolve(__dirname, '../index.html'));
  await page.setInputFiles('#file', f);
  await page.waitForFunction(() => window.__PC.D && document.getElementById('busy').style.display === 'none');
  await page.keyboard.press('r');
  ok(await page.isVisible('#o-lo'), 'R picks the tool and shows its options (tolerance, hardness, contiguous, sample, protect)');
  const alpha = () => page.evaluate(() => { const L = window.__PC.act, d = L.c.getContext('2d').getImageData(0, 0, L.c.width, L.c.height).data, a = (x, y) => d[(y * L.c.width + x) * 4 + 3];
    return { whiteL: a(30, 30), whiteR: a(130, 30), red: a(60, 60), line: a(99, 60), near: a(40, 60) }; });
  const stroke = pts => page.evaluate(pts => { const P = window.__PC; P.leftoverErase(pts, 120); }, pts);
  await page.evaluate(() => { const P = window.__PC; P.T.lo.hard = 100; P.T.lo.tol = 20; P.T.lo.cont = true; P.T.lo.samp = 'once'; P.T.lo.prot = false; });
  await stroke([[40, 40], [70, 50], [90, 60]]); // starts on white, left of the line, brush reaches across the line
  let a = await alpha();
  ok(a.whiteL === 0 && a.red === 255, 'white leftovers under the brush are erased, the red part (another colour) stays');
  ok(a.whiteR === 255, 'contiguous: the white on the other side of the line is not touched');
  ok(a.line === 255, 'the black line stays');
  await page.evaluate(() => window.__PC.undo()); a = await alpha(); ok(a.whiteL === 255, 'one stroke is one undo step');
  await page.evaluate(() => { const P = window.__PC; P.T.lo.cont = false; });
  await stroke([[40, 40], [90, 60]]); a = await alpha();
  ok(a.whiteR === 0 && a.whiteL === 0, 'not contiguous: matching white is erased on both sides of the line within the brush');
  await page.evaluate(() => window.__PC.undo());
  await page.evaluate(() => { const P = window.__PC; P.T.lo.tol = 100; P.T.lo.prot = true; P.T.lo.pcol = [20, 20, 30]; });
  await stroke([[90, 60], [110, 60]]); a = await alpha();
  ok(a.line === 255 && a.near === 0, 'protect colour: with tolerance 100 everything is erased except the protected line colour');
  await page.evaluate(() => window.__PC.undo());
  await page.evaluate(() => { const P = window.__PC; P.T.lo.tol = 20; P.T.lo.prot = false; P.T.lo.hard = 0; });
  await stroke([[40, 60]]); const soft = await page.evaluate(() => { const L = window.__PC.act, d = L.c.getContext('2d').getImageData(0, 0, L.c.width, L.c.height).data; return [d[(60 * L.c.width + 40) * 4 + 3], d[(60 * L.c.width + 85) * 4 + 3]]; });
  ok(soft[0] < 60 && soft[1] > soft[0], 'hardness 0: the erase fades towards the brush edge (' + soft.join(' -> ') + ')');
  ok(!errs.length, 'no page errors ' + errs.join(' | '));
  await browser.close(); console.log('leftover_test passed');
})().catch(e => { console.error(e.message); process.exit(1); });
