// Enter in the name box cuts; "Patch the layer below after each cut" patches right away: node part-cutter/tests/autocut_test.js
const path = require('path'), fs = require('fs'), os = require('os');
globalThis.DecompressionStream ??= require('stream/web').DecompressionStream;
const C = require('../../magenta-patch/src/core.js');
const { chromium } = require('playwright');
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('  ok', m); };
function testPSD() {
  const W = 300, H = 200, body = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) body.set(x > 100 && x < 140 ? [90, 120, 220, 255] : [240, 190 - y / 4, 160, 255], (y * W + x) * 4); // skin with a blue arm stripe
  const chunks = C.writePSD({ width: W, height: H, layers: [{ name: 'Body', x: 0, y: 0, w: W, h: H, rgba: body, path: [] }] });
  const f = path.join(os.tmpdir(), 'pc_auto.psd'); fs.writeFileSync(f, Buffer.concat(chunks.map(c => Buffer.from(c.buffer, c.byteOffset, c.length)))); return f;
}
(async () => {
  const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto('file://' + path.resolve(__dirname, '../index.html'));
  await page.setInputFiles('#file', testPSD());
  await page.waitForFunction(() => window.__PC.D && document.getElementById('busy').style.display === 'none');
  const magenta = () => page.evaluate(() => { const L = window.__PC.layers().find(l => l.name === 'Body'), d = L.c.getContext('2d').getImageData(0, 0, L.c.width, L.c.height).data; let n = 0; for (let k = 0; k < d.length; k += 4) if (d[k] > 240 && d[k + 1] < 20 && d[k + 2] > 240 && d[k + 3]) n++; return n; });
  const names = () => page.evaluate(() => window.__PC.layers().map(l => l.name).join());
  const select = () => page.evaluate(() => { const P = window.__PC; P.act = P.layers().find(l => l.name === 'Body'); P.addSel({ t: 'poly', pts: [[95, 40], [145, 40], [145, 160], [95, 160]] }, 'new'); });

  // option off (default): Enter cuts and only marks the hole
  ok(!(await page.isChecked('#autop')), 'option is off by default');
  await select(); await page.fill('#pname', 'Arm'); await page.press('#pname', 'Enter');
  await page.waitForFunction(() => document.getElementById('busy').style.display === 'none');
  ok((await names()) === 'Arm,Body', 'Enter in the name box cuts to a new layer named "Arm"');
  ok((await magenta()) > 1000, 'with the option off the hole stays marked');
  ok((await page.inputValue('#pname')) === '', 'name box is cleared for the next part');
  await page.evaluate(() => window.__PC.undo());
  ok((await names()) === 'Body' && (await magenta()) === 0, 'undo puts it back');

  // option on: Enter cuts and patches the layer below in one step
  await page.check('#autop');
  await select(); await page.fill('#pname', 'Arm'); await page.press('#pname', 'Enter');
  await page.waitForFunction(() => document.getElementById('busy').style.display === 'none');
  ok((await names()) === 'Arm,Body', 'with the option on it still cuts to "Arm"');
  ok((await magenta()) === 0, 'and the hole in "Body" is patched right away');
  const px = await page.evaluate(() => { const L = window.__PC.layers().find(l => l.name === 'Body'), d = L.c.getContext('2d').getImageData(120, 100, 1, 1).data; return [...d]; });
  ok(px[3] === 255 && px[0] > 150, 'the patch is filled with the surrounding skin colour (' + px.slice(0, 3).join(',') + ')');
  await page.evaluate(() => window.__PC.undo());
  ok((await names()) === 'Body' && (await magenta()) === 0, 'one undo reverts both the cut and the patch');
  const back = await page.evaluate(() => { const L = window.__PC.layers()[0], d = L.c.getContext('2d').getImageData(120, 100, 1, 1).data; return [...d]; });
  ok(back[2] === 220, 'the original arm pixels are back after undo');
  await page.evaluate(() => window.__PC.redo());
  ok((await names()) === 'Arm,Body' && (await magenta()) === 0, 'redo brings back cut + patch');
  ok(await page.evaluate(() => JSON.parse(localStorage.getItem('pc-set')).autoPatch === true), 'the option is remembered');
  // showing/hiding a layer is not an undo step, and undo leaves visibility alone
  const steps = () => page.evaluate(() => window.__PC.H.i);
  const s0 = await steps();
  await page.click('.lr:has-text("Body") [data-eye]');
  ok(await page.evaluate(() => window.__PC.layers().find(l => l.name === 'Body').hidden) && (await steps()) === s0, 'hiding a layer adds no undo step');
  await page.evaluate(() => window.__PC.undo());
  ok((await names()) === 'Body', 'undo undoes the cut (the last real change), not the eye');
  ok(await page.evaluate(() => window.__PC.layers().find(l => l.name === 'Body').hidden), '...and "Body" stays hidden after undo');
  await page.evaluate(() => window.__PC.redo());
  ok((await names()) === 'Arm,Body' && await page.evaluate(() => window.__PC.layers().find(l => l.name === 'Body').hidden), 'redo brings the cut back and keeps "Body" hidden');
  await page.click('.lr:has-text("Body") [data-eye]');
  ok(!(await page.evaluate(() => window.__PC.layers().find(l => l.name === 'Body').hidden)) && (await steps()) === s0, 'showing it again adds no undo step either');
  ok(!errs.length, 'no errors in the page console' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await browser.close(); console.log('all good');
})().catch(e => { console.error(e); process.exit(1); });
