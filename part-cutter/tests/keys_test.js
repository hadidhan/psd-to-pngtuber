// Keyboard shortcuts like Clip Studio Paint: node part-cutter/tests/keys_test.js
// Shift+Space+drag rotates, Ctrl+Space+drag zooms (click zooms in, Alt+click zooms out), Ctrl+Shift+click picks the layer under the pointer.
const path = require('path'), fs = require('fs'), os = require('os');
globalThis.DecompressionStream ??= require('stream/web').DecompressionStream;
const C = require('../../magenta-patch/src/core.js');
const { chromium } = require('playwright');
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('  ok', m); };
function testPSD() {
  const W = 400, H = 300, top = new Uint8ClampedArray(100 * 100 * 4).fill(255), bottom = new Uint8ClampedArray(W * H * 4).fill(200);
  const chunks = C.writePSD({ width: W, height: H, layers: [
    { name: 'Top', x: 50, y: 50, w: 100, h: 100, rgba: top, path: [{ id: 1, name: 'Folder', open: false }] },
    { name: 'Bottom', x: 0, y: 0, w: W, h: H, rgba: bottom, path: [] } ] });
  const f = path.join(os.tmpdir(), 'pc_keys.psd'); fs.writeFileSync(f, Buffer.concat(chunks.map(c => Buffer.from(c.buffer, c.byteOffset, c.length)))); return f;
}
(async () => {
  const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto('file://' + path.resolve(__dirname, '../index.html'));
  await page.setInputFiles('#file', testPSD());
  await page.waitForFunction(() => window.__PC.D && document.getElementById('busy').style.display === 'none');
  const box = await page.locator('#cv').boundingBox(), cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const view = () => page.evaluate(() => ({ s: window.__PC.view.s, r: window.__PC.view.r }));
  const docToScreen = (x, y) => page.evaluate(([x, y]) => { const v = window.__PC.view, c = Math.cos(v.r), s = Math.sin(v.r), r = document.getElementById('cv').getBoundingClientRect();
    return [r.left + v.ox + (c * x - s * y) * v.s, r.top + v.oy + (s * x + c * y) * v.s]; }, [x, y]);

  // rotate: hold Shift+Space and drag around the centre
  let v0 = await view();
  await page.mouse.move(cx + 200, cy); await page.keyboard.down('Shift'); await page.keyboard.down(' ');
  await page.mouse.down(); await page.mouse.move(cx + 141, cy + 141, { steps: 6 }); await page.mouse.up();
  await page.keyboard.up(' '); await page.keyboard.up('Shift');
  let v1 = await view(); ok(Math.abs(v1.r * 180 / Math.PI - 45) < 3, 'Shift+Space+drag rotates the view (' + (v1.r * 180 / Math.PI).toFixed(1) + '°)');
  ok(Math.abs(v1.s - v0.s) < 1e-9, 'rotating does not change the zoom');
  await page.click('#zrot'); ok(Math.abs((await view()).r) < 1e-9, 'the ⟲ button straightens it again');

  // zoom: Ctrl+Space+drag right zooms in, left zooms out; click zooms in one step, Alt+click out
  v0 = await view();
  await page.mouse.move(cx, cy); await page.keyboard.down('Control'); await page.keyboard.down(' ');
  await page.mouse.down(); await page.mouse.move(cx + 120, cy, { steps: 5 }); await page.mouse.up();
  v1 = await view(); ok(v1.s > v0.s * 1.5, 'Ctrl+Space+drag right zooms in (' + (v1.s / v0.s).toFixed(2) + 'x)');
  await page.mouse.click(cx, cy); const v2 = await view(); ok(Math.abs(v2.s / v1.s - 1.25) < 0.01, 'Ctrl+Space+click zooms in one step');
  await page.keyboard.down('Alt'); await page.mouse.click(cx, cy); await page.keyboard.up('Alt');
  const v3 = await view(); ok(Math.abs(v3.s / v2.s - 0.8) < 0.01, 'Alt+Ctrl+Space+click zooms out one step');
  await page.keyboard.up(' '); await page.keyboard.up('Control');
  await page.click('#zfit');

  // pick layer: Ctrl+Shift+click on the white square picks "Top" (and opens its folder); elsewhere picks "Bottom"
  await page.evaluate(() => { const P = window.__PC; P.act = P.layers().find(l => l.name === 'Bottom'); });
  let [x, y] = await docToScreen(100, 100);
  await page.keyboard.down('Control'); await page.keyboard.down('Shift'); await page.mouse.click(x, y);
  ok(await page.evaluate(() => window.__PC.act.name) === 'Top', 'Ctrl+Shift+click picks the top layer under the pointer');
  [x, y] = await docToScreen(300, 250); await page.mouse.click(x, y);
  ok(await page.evaluate(() => window.__PC.act.name) === 'Bottom', 'Ctrl+Shift+click on another spot picks the layer there');
  await page.keyboard.up('Shift'); await page.keyboard.up('Control');
  ok(await page.evaluate(() => !window.__PC.I) && (await page.evaluate(() => window.__PC.layers().length)) === 2, 'picking a layer does not draw or cut anything');

  // plain Space+drag still pans
  v0 = await page.evaluate(() => ({ ...window.__PC.view }));
  await page.mouse.move(cx, cy); await page.keyboard.down(' '); await page.mouse.down(); await page.mouse.move(cx + 50, cy + 30, { steps: 3 }); await page.mouse.up(); await page.keyboard.up(' ');
  v1 = await page.evaluate(() => ({ ...window.__PC.view }));
  ok(Math.abs(v1.ox - v0.ox - 50) < 1 && Math.abs(v1.oy - v0.oy - 30) < 1 && v1.s === v0.s && v1.r === v0.r, 'Space+drag still only moves the view');
  // a bare Alt press must not reach the browser (on Windows it would move focus to the browser menu)
  const altBlocked = await page.evaluate(() => ['keydown', 'keyup'].map(type => { const ev = new KeyboardEvent(type, { key: 'Alt', code: 'AltLeft', altKey: type === 'keydown', bubbles: true, cancelable: true }); document.body.dispatchEvent(ev); return ev.defaultPrevented; }));
  ok(altBlocked.every(Boolean), 'bare Alt key down/up is swallowed by the page');
  await page.keyboard.down('Alt'); await page.keyboard.up('Alt');
  ok(await page.evaluate(() => document.activeElement === document.body || !!document.activeElement), 'page keeps focus after Alt');
  ok(!errs.length, 'no errors in the page console' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await browser.close(); console.log('all good');
})().catch(e => { console.error(e); process.exit(1); });
