// End-to-end check in headless Chromium: node part-cutter/tests/cut_test.js
// Builds a small layered PSD, opens it in part-cutter/index.html, merges, lasso-selects with the mouse,
// cuts, patches, undoes/redoes, resizes the canvas, then saves the PSD and reads it back.
const path = require('path'), fs = require('fs'), os = require('os');
globalThis.DecompressionStream ??= require('stream/web').DecompressionStream;
const C = require('../../magenta-patch/src/core.js');
const { chromium } = require('playwright');
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('  ok', m); };

function testPSD() {
  const W = 400, H = 300, body = new Uint8ClampedArray(W * H * 4), eyes = new Uint8ClampedArray(60 * 20 * 4), shade = new Uint8ClampedArray(60 * 20 * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const k = (y * W + x) * 4, inBody = ((x - 200) / 150) ** 2 + ((y - 150) / 120) ** 2 < 1, inArm = x > 250 && x < 330 && y > 120 && y < 170;
    if (inArm) body.set([120, 160, 220, 255], k); else if (inBody) body.set([240, 200 - y / 6, 170, 255], k);
  }
  for (let k = 0; k < 60 * 20; k++) { eyes.set([40, 40, 60, 255], k * 4); shade.set([255, 255, 255, (k % 60) < 30 ? 255 : 0], k * 4); }
  const chunks = C.writePSD({ width: W, height: H, layers: [
    { name: 'Eyes shade', x: 170, y: 100, w: 60, h: 20, rgba: shade, clip: true, path: [{ id: 1, name: 'Face' }] },
    { name: 'Eyes', x: 170, y: 100, w: 60, h: 20, rgba: eyes, path: [{ id: 1, name: 'Face' }] },
    { name: 'Body', x: 0, y: 0, w: W, h: H, rgba: body, path: [] },
    { name: 'Hidden sketch', x: 0, y: 0, w: 10, h: 10, rgba: new Uint8ClampedArray(400).fill(255), hidden: true, path: [] },
  ] });
  const f = path.join(os.tmpdir(), 'pc_test.psd'); fs.writeFileSync(f, Buffer.concat(chunks.map(c => Buffer.from(c.buffer, c.byteOffset, c.length)))); return f;
}

(async () => {
  const psd = testPSD(), browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto('file://' + path.resolve(__dirname, '../index.html'));
  await page.setInputFiles('#file', psd);
  await page.waitForFunction(() => window.__PC.D && document.getElementById('busy').style.display === 'none');
  const names = () => page.evaluate(() => window.__PC.layers().map(l => l.name));
  ok((await names()).join() === 'Eyes shade,Eyes,Body,Hidden sketch', 'PSD opens with layers and folder');

  // merge the eyes and their clipped shade
  await page.click('.lr:has-text("Eyes shade")'); await page.click('.lr:has-text("Eyes") >> nth=1', { modifiers: ['Control'] });
  await page.click('#lmerge');
  ok((await names()).join() === 'Eyes shade,Body,Hidden sketch', 'Merge makes one layer');
  const eyePx = await page.evaluate(() => { const L = window.__PC.layers()[0]; const d = L.c.getContext('2d').getImageData(0, 0, L.c.width, L.c.height).data; return [d[0], d[1], d[2], d[(40) * 4], d[40 * 4 + 1]]; });
  ok(eyePx[0] === 255 && eyePx[3] === 40, 'clipping is applied when merging (white shade on left half only)');

  // pick Body, lasso around the arm with the mouse (stabilizer on)
  await page.click('.lr:has-text("Body")');
  const box = await page.locator('#cv').boundingBox();
  const toScr = await page.evaluate(() => { const v = window.__PC.view; return { s: v.s, ox: v.ox, oy: v.oy }; });
  const P = (x, y) => [box.x + toScr.ox + x * toScr.s, box.y + toScr.oy + y * toScr.s];
  const ring = [[244, 114], [336, 114], [336, 176], [244, 176], [244, 114]];
  await page.mouse.move(...P(...ring[0])); await page.mouse.down();
  for (let i = 1; i < ring.length; i++) { const [ax, ay] = ring[i - 1], [bx, by] = ring[i]; for (let t = 1; t <= 20; t++) await page.mouse.move(...P(ax + (bx - ax) * t / 20, ay + (by - ay) * t / 20)); }
  for (let t = 0; t < 12; t++) await page.mouse.move(...P(244, 114)); // let the stabilizer catch up
  await page.mouse.up();
  ok(await page.evaluate(() => window.__PC.D.sel.length === 1), 'lasso makes a selection');
  await page.fill('#pname', 'Arm');
  await page.click('#cut');
  ok((await names()).join() === 'Eyes shade,Arm,Body,Hidden sketch', 'Cut puts the part on a new layer just above');
  const cutInfo = await page.evaluate(() => {
    const [, arm, body] = window.__PC.layers(); const bd = body.c.getContext('2d').getImageData(290, 145, 1, 1).data, out = body.c.getContext('2d').getImageData(200, 150, 1, 1).data;
    const ad = arm.c.getContext('2d').getImageData(290 - arm.x, 145 - arm.y, 1, 1).data;
    return { body: [...bd], out: [...out], arm: [...ad], armRect: [arm.x, arm.y, arm.c.width, arm.c.height] };
  });
  ok(cutInfo.body.join() === '255,0,255,255', 'the hole in Body is painted with the marker');
  ok(cutInfo.arm.join() === '120,160,220,255', 'the part keeps its colours');
  ok(cutInfo.out[0] === 240, 'Body outside the selection is unchanged');

  // patch
  await page.click('#patch');
  await page.waitForFunction(() => document.getElementById('busy').style.display === 'none' && window.__PC.H.list.at(-1).kind === 'patch');
  const patched = await page.evaluate(() => { const b = window.__PC.layers()[2], d = b.c.getContext('2d').getImageData(0, 0, b.c.width, b.c.height).data; let mk = 0; for (let k = 0; k < d.length; k += 4) if (d[k] > 200 && d[k + 1] < 60 && d[k + 2] > 200 && d[k + 3]) mk++; const p = b.c.getContext('2d').getImageData(290, 145, 1, 1).data; return { mk, p: [...p], state: b.state }; });
  ok(patched.state === 'ok' && patched.mk === 0, 'Patch removes every marker pixel');
  ok(patched.p[0] > 220 && patched.p[2] > 150 && patched.p[2] < 190, 'patched colour continues the skin (' + patched.p.slice(0, 3) + ')');
  ok(await page.isVisible('#ba'), 'Before / After toggle shows');
  await page.click('#ba [data-v=before]');
  ok(await page.evaluate(() => window.__PC.layers()[2].c.getContext('2d').getImageData(290, 145, 1, 1).data[1] === 0), 'Before shows the marker again');
  await page.click('#ba [data-v=after]');
  ok(await page.evaluate(() => window.__PC.layers()[2].c.getContext('2d').getImageData(290, 145, 1, 1).data[1] > 100), 'After shows the patch');

  // undo all the way, redo all the way
  const n = await page.evaluate(() => window.__PC.H.i);
  for (let i = 0; i < n; i++) await page.keyboard.press('Control+z');
  ok((await names()).join() === 'Eyes shade,Eyes,Body,Hidden sketch', 'undo restores the original layers');
  ok(await page.evaluate(() => window.__PC.layers()[2].c.getContext('2d').getImageData(290, 145, 1, 1).data.join() === '120,160,220,255'), 'undo restores the original pixels');
  for (let i = 0; i < n; i++) await page.keyboard.press('Control+Shift+z');
  ok((await names()).join() === 'Eyes shade,Arm,Body,Hidden sketch', 'redo brings everything back');

  // marker brush + eraser on Body
  await page.keyboard.press('b');
  await page.mouse.move(...P(60, 150)); await page.mouse.down(); for (let t = 0; t <= 20; t++) await page.mouse.move(...P(60 + t * 3, 150)); await page.mouse.up();
  ok(await page.evaluate(() => window.__PC.layers()[2].c.getContext('2d').getImageData(80, 150, 1, 1).data.join() === '255,0,255,255'), 'marker brush paints the marker colour');
  await page.keyboard.press('e');
  await page.mouse.move(...P(60, 150)); await page.mouse.down(); for (let t = 0; t <= 20; t++) await page.mouse.move(...P(60 + t * 3, 150)); await page.mouse.up();
  ok(await page.evaluate(() => window.__PC.layers()[2].c.getContext('2d').getImageData(80, 150, 1, 1).data[3] === 0), 'eraser erases');

  // parts already cut elsewhere: mark the layer below from the part's pixels
  const bodyAt = () => page.evaluate(() => [...window.__PC.layers()[2].c.getContext('2d').getImageData(290, 145, 1, 1).data].join());
  const bodyBefore = await bodyAt();
  await page.click('[data-tab=mark]'); await page.click('.lr:has-text("Arm")'); await page.click('#markb');
  ok(await bodyAt() === '255,0,255,255', 'Mark the layer below paints the marker under the part');
  ok(await page.evaluate(() => [...window.__PC.layers()[2].c.getContext('2d').getImageData(200, 150, 1, 1).data][1] !== 0), '…and nowhere else');
  await page.keyboard.press('Control+z');
  ok(await bodyAt() === bodyBefore, 'undo removes that marker');
  await page.click('.lr:has-text("Arm") canvas.th', { modifiers: ['Control'] });
  ok(await page.evaluate(() => window.__PC.D.sel.length === 1 && window.__PC.D.sel[0].t === 'img'), 'Ctrl+click on a thumbnail selects that layer');
  await page.click('.lr:has-text("Body")'); await page.click('#mark');
  ok(await bodyAt() === '255,0,255,255', 'Fill selection with marker marks the active layer');
  await page.keyboard.press('Control+z'); await page.keyboard.press('Control+d');
  await page.click('[data-tab=cut]');

  // two-finger zoom (touch screens)
  const s0 = await page.evaluate(() => window.__PC.view.s);
  await page.evaluate(() => { const cv = document.getElementById('cv'), r = cv.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const ev = (type, id, x) => cv.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: cy, bubbles: true, isPrimary: id === 11 }));
    ev('pointerdown', 11, cx - 50); ev('pointerdown', 12, cx + 50); ev('pointermove', 11, cx - 100); ev('pointermove', 12, cx + 100); ev('pointerup', 11, cx - 100); ev('pointerup', 12, cx + 100); });
  ok(Math.abs(await page.evaluate(() => window.__PC.view.s) / s0 - 2) < 0.01, 'two fingers zoom the view');
  ok(await page.evaluate(() => window.__PC.D.sel.length === 0 && window.__PC.H.list.at(-1).label === 'Deselect'), 'a pinch does not draw or select anything');

  // two-finger rotation keeps the point under the fingers, and drawing still lands where the pointer is
  const rot = await page.evaluate(() => { const cv = document.getElementById('cv'), r = cv.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const ev = (type, id, x, y) => cv.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, bubbles: true }));
    ev('pointerdown', 21, cx - 80, cy); ev('pointerdown', 22, cx + 80, cy); ev('pointermove', 21, cx, cy - 80); ev('pointermove', 22, cx, cy + 80); ev('pointerup', 21, cx, cy - 80); ev('pointerup', 22, cx, cy + 80);
    return { deg: Math.round(window.__PC.view.r * 180 / Math.PI), btn: !document.getElementById('zrot').hidden }; });
  ok(rot.deg === 90 && rot.btn, 'two fingers rotate the view (90°) and a straighten button appears');
  await page.click('.lr:has-text("Body")'); await page.keyboard.press('b');
  const at = await page.evaluate(() => { const v = window.__PC.view, r = document.getElementById('cv').getBoundingClientRect(), sx = r.width / 2, sy = r.height / 2, c = Math.cos(v.r), s = Math.sin(v.r), px = sx - v.ox, py = sy - v.oy;
    return { x: r.left + sx, y: r.top + sy, dx: Math.round((c * px + s * py) / v.s), dy: Math.round((-s * px + c * py) / v.s) }; });
  await page.mouse.move(at.x, at.y); await page.mouse.down(); await page.mouse.move(at.x + 1, at.y + 1); await page.mouse.up();
  ok(await page.evaluate(([x, y]) => window.__PC.layers()[2].c.getContext('2d').getImageData(x, y, 1, 1).data.join() === '255,0,255,255', [at.dx, at.dy]), 'in a rotated view the brush paints under the pointer (doc ' + at.dx + ',' + at.dy + ')');
  await page.keyboard.press('Control+z'); await page.click('#zrot');
  ok(await page.evaluate(() => window.__PC.view.r === 0), 'the straighten button resets the rotation');
  await page.keyboard.press('l');

  // swipe a layer to the right to multi-select (tablets), and the Select several button
  await page.click('.lr:has-text("Body")');
  await page.evaluate(() => { const row = [...document.querySelectorAll('.lr')].find(r => r.textContent.includes('Arm')), b = row.getBoundingClientRect(), y = b.top + b.height / 2;
    const ev = (type, x) => row.querySelector('.n').dispatchEvent(new PointerEvent(type, { pointerId: 31, pointerType: 'touch', clientX: x, clientY: y, bubbles: true }));
    ev('pointerdown', b.left + 60); ev('pointermove', b.left + 90); ev('pointermove', b.left + 130); ev('pointerup', b.left + 130); });
  ok(await page.evaluate(() => [...window.__PC.picked()].map(n => n.name).sort().join() === 'Arm,Body'), 'swiping a layer right adds it to the selection');
  await page.click('#lmulti'); await page.click('.lr:has-text("Arm") .n'); await page.click('#lmulti');
  ok(await page.evaluate(() => [...window.__PC.picked()].map(n => n.name).join() === 'Body'), 'Select several: a tap takes a layer out again');

  // stabilizer: rubber band and jitter filter (real timing, synthetic pen events)
  await page.evaluate(() => { window.__PC.T.stab = 10; window.__PC.T.stabMode = 'band'; window.__PC.setTool('lasso'); });
  const band = await page.evaluate(async () => {
    const cv = document.getElementById('cv'), r = cv.getBoundingClientRect(), x0 = r.left + 200, y0 = r.top + 300, wait = ms => new Promise(f => setTimeout(f, ms));
    const ev = (type, x, y) => cv.dispatchEvent(new PointerEvent(type, { pointerId: 41, pointerType: 'pen', clientX: x, clientY: y, bubbles: true, button: 0, buttons: 1 }));
    const scr = d => { const v = window.__PC.view, c = Math.cos(v.r), s = Math.sin(v.r); return [v.ox + c * d.x * v.s - s * d.y * v.s, v.oy + s * d.x * v.s + c * d.y * v.s]; };
    ev('pointerdown', x0, y0); await wait(30); ev('pointermove', x0 + 300, y0); // a fast jump
    const I = window.__PC.I, [bx] = scr(I.lazy), stretch = (x0 + 300 - r.left) - bx;
    await wait(900); const [cx] = scr(window.__PC.I.lazy), still = (x0 + 300 - r.left) - cx; // held still
    ev('pointerup', x0 + 300, y0); return { stretch, still };
  });
  ok(band.stretch > 20 && band.stretch <= 72, 'a fast pull stretches the band, but not past its length (' + band.stretch.toFixed(1) + ' px of max 70)');
  ok(band.still < 2, 'held still, the line creeps in to the pen (' + band.still.toFixed(2) + ' px left)');
  // heavy range: at 30 the band is 310 px long and slow, the line still ends where the pen lifts
  await page.evaluate(() => { window.__PC.T.stab = 30; });
  const heavy = await page.evaluate(async () => {
    const cv = document.getElementById('cv'), r = cv.getBoundingClientRect(), x0 = r.left + 100, y0 = r.top + 200, wait = ms => new Promise(f => setTimeout(f, ms));
    const ev = (type, x, y) => cv.dispatchEvent(new PointerEvent(type, { pointerId: 43, pointerType: 'pen', clientX: x, clientY: y, bubbles: true, button: 0, buttons: 1 }));
    const scr = d => { const v = window.__PC.view, c = Math.cos(v.r), s = Math.sin(v.r); return [v.ox + c * d.x * v.s - s * d.y * v.s, v.oy + s * d.x * v.s + c * d.y * v.s]; };
    ev('pointerdown', x0, y0); await wait(30); ev('pointermove', x0 + 500, y0);
    const [b1] = scr(window.__PC.I.lazy), stretch = (x0 + 500 - r.left) - b1;
    await wait(300); const [b2] = scr(window.__PC.I.lazy), after300 = (x0 + 500 - r.left) - b2;
    const pts = window.__PC.I.pts; ev('pointerup', x0 + 500, y0);
    const v = window.__PC.view, end = pts[pts.length - 1], endX = end[0] * v.s + v.ox;
    return { stretch, after300, endGap: Math.abs(endX - (x0 + 500 - r.left)) };
  });
  ok(heavy.stretch > 250 && heavy.stretch <= 312, 'heavy stabilizer: a fast pull trails far behind, up to the band length (' + heavy.stretch.toFixed(0) + ' px of max 310)');
  ok(heavy.after300 > 50, 'heavy stabilizer: it is pulled in slowly (' + heavy.after300.toFixed(0) + ' px still to go after 0.3 s)');
  ok(heavy.endGap < 2, 'heavy stabilizer: the line still ends where the pen was lifted');
  await page.keyboard.press('Control+d'); await page.evaluate(() => { window.__PC.T.stab = 10; window.__PC.T.stabMode = 'trail'; });
  // weighted rubber band (default): held back first, chases smoothly, comes in to the pen, filters shaking
  await page.evaluate(() => { window.__PC.T.stab = 10; window.__PC.T.stabMode = 'spring'; });
  const spr = await page.evaluate(async () => {
    const cv = document.getElementById('cv'), r = cv.getBoundingClientRect(), x0 = r.left + 120, y0 = r.top + 200, wait = ms => new Promise(f => setTimeout(f, ms));
    const ev = (type, x, y) => cv.dispatchEvent(new PointerEvent(type, { pointerId: 45, pointerType: 'pen', clientX: x, clientY: y, bubbles: true, button: 0, buttons: 1 }));
    const scr = d => { const v = window.__PC.view, c = Math.cos(v.r), s = Math.sin(v.r); return [v.ox + c * d.x * v.s - s * d.y * v.s, v.oy + s * d.x * v.s + c * d.y * v.s]; };
    ev('pointerdown', x0, y0); await wait(20); ev('pointermove', x0 + 300, y0); await wait(35);
    const [b1] = scr(window.__PC.I.lazy), held = (b1 - (x0 - r.left)) / 300; // share of the pull done after 35 ms
    await wait(900); const [b2] = scr(window.__PC.I.lazy), still = Math.abs((x0 + 300 - r.left) - b2);
    // overshoot check: the tip never passes the pen
    const pts = window.__PC.I.pts.map(p => p[0] * window.__PC.view.s + window.__PC.view.ox); const over = Math.max(...pts) - (x0 + 300 - r.left);
    ev('pointerup', x0 + 300, y0); return { held, still, over };
  });
  ok(spr.held < 0.35, 'weighted band: a sudden pull is held back first (' + (spr.held * 100).toFixed(0) + '% done after 35 ms)');
  ok(spr.still < 0.6, 'weighted band: held still, the line comes in until it touches the pen (' + spr.still.toFixed(2) + ' px left)');
  ok(spr.over < 1, 'weighted band: no overshoot past the pen (' + spr.over.toFixed(2) + ' px)');
  const sjit = await page.evaluate(async () => {
    const cv = document.getElementById('cv'), r = cv.getBoundingClientRect(), x0 = r.left + 150, y0 = r.top + 250, wait = ms => new Promise(f => setTimeout(f, ms));
    const ev = (type, x, y) => cv.dispatchEvent(new PointerEvent(type, { pointerId: 46, pointerType: 'pen', clientX: x, clientY: y, bubbles: true, button: 0, buttons: 1 }));
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
    ev('pointerdown', x0, y0); let raw = 0; for (let i = 1; i <= 60; i++) { const n = rnd() * 8; raw += n * n; ev('pointermove', x0 + i * 4, y0 + n); await wait(16); }
    const v = window.__PC.view, pts = window.__PC.I.pts.map(p => p[1] * v.s + v.oy - (y0 - r.top)).slice(10); ev('pointerup', x0 + 240, y0);
    return { raw: Math.sqrt(raw / 60), out: Math.sqrt(pts.reduce((a, b) => a + b * b, 0) / pts.length) };
  });
  ok(sjit.out < sjit.raw * 0.25, 'weighted band: shaking is filtered (' + sjit.raw.toFixed(2) + ' px -> ' + sjit.out.toFixed(2) + ' px)');
  await page.keyboard.press('Control+d'); await page.evaluate(() => { window.__PC.T.stabMode = 'trail'; });
  // iPad: no page text selection / long-press menu outside text boxes
  const nosel = await page.evaluate(() => { const st = getComputedStyle(document.body); const e = new Event('selectstart', { bubbles: true, cancelable: true }); document.getElementById('cv').dispatchEvent(e);
    const e2 = new Event('selectstart', { bubbles: true, cancelable: true }); document.getElementById('mkname').dispatchEvent(e2); return { us: st.userSelect || st.webkitUserSelect, blocked: e.defaultPrevented, inputOk: !e2.defaultPrevented }; });
  ok(nosel.us === 'none' && nosel.blocked && nosel.inputOk, 'no text selection on the page or canvas (iPad long press), still allowed in text boxes');
  // trail style (default, like CSP): the line runs behind the pen along the drawn path, so corners are kept
  await page.evaluate(() => { window.__PC.T.stab = 20; });
  const trail = await page.evaluate(async () => {
    const cv = document.getElementById('cv'), r = cv.getBoundingClientRect(), x0 = r.left + 120, y0 = r.top + 150, wait = ms => new Promise(f => setTimeout(f, ms));
    const ev = (type, x, y) => cv.dispatchEvent(new PointerEvent(type, { pointerId: 44, pointerType: 'pen', clientX: x, clientY: y, bubbles: true, button: 0, buttons: 1 }));
    const scr = d => { const v = window.__PC.view, c = Math.cos(v.r), s = Math.sin(v.r); return [v.ox + c * d[0] * v.s - s * d[1] * v.s, v.oy + s * d[0] * v.s + c * d[1] * v.s]; };
    ev('pointerdown', x0, y0);
    for (let i = 1; i <= 20; i++) { ev('pointermove', x0 + i * 15, y0); await wait(8); } // fast right
    for (let i = 1; i <= 20; i++) { ev('pointermove', x0 + 300, y0 + i * 15); await wait(8); } // fast down
    const I = window.__PC.I, tip = scr([I.lazy.x, I.lazy.y]), lag = Math.hypot(tip[0] - (x0 + 300 - r.left), tip[1] - (y0 + 300 - r.top));
    await wait(1500); const tip2 = scr([window.__PC.I.lazy.x, window.__PC.I.lazy.y]), still = Math.hypot(tip2[0] - (x0 + 300 - r.left), tip2[1] - (y0 + 300 - r.top));
    const pts = window.__PC.I.pts.map(scr); ev('pointerup', x0 + 300, y0 + 300);
    let corner = Infinity; for (const p of pts) corner = Math.min(corner, Math.hypot(p[0] - (x0 + 300 - r.left), p[1] - (y0 - r.top)));
    return { lag, still, corner };
  });
  ok(trail.lag > 60, 'trail: drawn fast, the line runs well behind the pen (' + trail.lag.toFixed(0) + ' px)');
  ok(trail.corner < 20, 'trail: it follows the path round the corner (only slightly rounded) instead of cutting it (' + trail.corner.toFixed(1) + ' px from the corner)');
  ok(trail.still < 2, 'trail: held still, it catches up with the pen (' + trail.still.toFixed(2) + ' px left)');
  await page.keyboard.press('Control+d'); await page.evaluate(() => { window.__PC.T.stab = 10; });
  const jit = await page.evaluate(async () => {
    const cv = document.getElementById('cv'), r = cv.getBoundingClientRect(), x0 = r.left + 150, y0 = r.top + 250, wait = ms => new Promise(f => setTimeout(f, ms));
    const ev = (type, x, y) => cv.dispatchEvent(new PointerEvent(type, { pointerId: 42, pointerType: 'pen', clientX: x, clientY: y, bubbles: true, button: 0, buttons: 1 }));
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
    ev('pointerdown', x0, y0); let rawDev = 0;
    for (let i = 1; i <= 50; i++) { const n = rnd() * 8; rawDev += n * n; ev('pointermove', x0 + i * 4, y0 + n); await wait(16); }
    const v = window.__PC.view, ys = window.__PC.I.pts.slice(5).map(p => p[1] * v.s + v.oy - (y0 - r.top)); ev('pointerup', x0 + 200, y0);
    return { raw: Math.sqrt(rawDev / 50), out: Math.sqrt(ys.reduce((a, y) => a + y * y, 0) / ys.length) };
  });
  ok(jit.out < jit.raw / 3, 'shaky input comes out steady (wobble ' + jit.raw.toFixed(2) + ' px in, ' + jit.out.toFixed(2) + ' px out)');
  await page.keyboard.press('Control+d');

  // pencil only: one finger moves the view, the pencil draws, a resting palm is ignored
  await page.click('#more'); await page.check('#penonly'); await page.click('#optt');
  ok(await page.isHidden('#morepop'), 'the ⋯ menu closes when tapping elsewhere');
  const po = await page.evaluate(async () => {
    const cv = document.getElementById('cv'), r = cv.getBoundingClientRect(), x0 = r.left + 300, y0 = r.top + 300, wait = ms => new Promise(f => setTimeout(f, ms)), P = window.__PC;
    const ev = (type, id, kind, x, y) => cv.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: kind, clientX: x, clientY: y, bubbles: true, button: 0, buttons: 1 }));
    const ox = P.view.ox, sel0 = P.D.sel.length;
    ev('pointerdown', 51, 'touch', x0, y0); ev('pointermove', 51, 'touch', x0 + 40, y0 + 10); ev('pointerup', 51, 'touch', x0 + 40, y0 + 10);
    const moved = P.view.ox - ox, selAfterFinger = P.D.sel.length;
    P.T.stab = 0; ev('pointerdown', 52, 'pen', x0, y0);
    ev('pointerdown', 53, 'touch', x0 + 200, y0 + 200); ev('pointermove', 53, 'touch', x0 + 260, y0 + 260); // palm lands and slides
    for (let i = 1; i <= 30; i++) { const a = i / 30 * Math.PI * 2; ev('pointermove', 52, 'pen', x0 + 60 * Math.sin(a), y0 - 60 + 60 * Math.cos(a)); await wait(5); }
    ev('pointerup', 53, 'touch', x0 + 260, y0 + 260); ev('pointerup', 52, 'pen', x0, y0);
    return { moved, selAfterFinger: selAfterFinger - sel0, sel: P.D.sel.length, ox: P.view.ox - ox };
  });
  ok(po.moved === 40 && po.selAfterFinger === 0, 'with Pencil only, one finger moves the view and selects nothing');
  ok(po.sel === 1 && po.ox === 40, 'the pencil still draws a selection while a palm rests on the screen');
  await page.click('#more'); await page.uncheck('#penonly'); await page.click('#optt'); await page.evaluate(() => { window.__PC.T.stab = 4; }); await page.keyboard.press('Control+d');

  // theme and cut tabs
  await page.click('#theme'); ok(await page.evaluate(() => document.documentElement.dataset.theme === 'light'), 'theme button switches to light');
  await page.click('#theme'); ok(await page.evaluate(() => document.documentElement.dataset.theme === 'dark'), '…and back to dark');
  ok(await page.isVisible('#cut') && await page.isHidden('#markb'), 'the Cut panel shows only the name and Cut button by default');

  // folders, drag order and canvas size
  await page.evaluate(() => { const P = window.__PC, arm = P.layers()[1]; P.setPicked([arm]); P.newFolder(); });
  ok(await page.evaluate(() => window.__PC.D.root[1].kids && window.__PC.D.root[1].kids[0].name === 'Arm'), 'New folder wraps the selected layer');
  await page.click('#csize'); await page.fill('#cw', '800');
  ok(await page.inputValue('#ch') === '600', 'Keep ratio updates the height (400x300 -> 800x600)');
  await page.uncheck('#cratio'); await page.fill('#cw', '500'); await page.fill('#ch', '300'); await page.click('#anc button >> nth=3'); await page.click('#csok');
  await page.waitForFunction(() => window.__PC.D.w !== 400, null, { timeout: 3000 }).catch(() => {});
  ok(await page.evaluate(() => window.__PC.D.w === 500 && window.__PC.layers()[2].x === 0), 'canvas size grows to the right with a left anchor');

  // save and read back
  const back = await page.evaluate(async () => { const ch = window.__PC.buildPSD(); const b = await new Blob(ch).arrayBuffer(); const r = await Core.readPSD(b); return { w: r.width, names: r.layers.map(l => l.name + '|' + l.path.map(g => g.name).join('/') + '|' + l.hidden + '|' + l.clip) }; });
  ok(back.w === 500, 'saved PSD has the new canvas size');
  ok(back.names.join() === 'Eyes shade|Face|false|false,Arm|Folder|false|false,Body||false|false,Hidden sketch||true|false', 'saved PSD keeps names, folders and hidden state: ' + back.names.join(' ; '));

  // PNG open
  await page.evaluate(() => { window.confirm = () => true; });
  const png = path.join(os.tmpdir(), 'pc_test.png'); const shot = await page.screenshot({ path: path.join(os.tmpdir(), 'pc_shot.png') });
  fs.writeFileSync(png, shot);
  await page.setInputFiles('#file', png);
  await page.waitForFunction(() => window.__PC.D.root.length === 1);
  ok((await names()).length === 1, 'a PNG opens as a one-layer document');
  ok(!errs.length, 'no errors in the page console' + (errs.length ? ': ' + errs.join(' | ') : ''));
  // iPad gestures: a quick two-finger tap undoes, a three-finger tap redoes, and the view does not move
  { await page.evaluate(() => { const P = window.__PC; P.addSel({ t: 'poly', pts: [[10, 10], [60, 10], [60, 60]] }, 'new'); });
    const st0 = await page.evaluate(() => ({ u: document.getElementById('undo').disabled, r: document.getElementById('redo').disabled, v: JSON.stringify(window.__PC.view) }));
    const tapN = n => page.evaluate(async n => { const cv = document.getElementById('cv'), r = cv.getBoundingClientRect(), wait = ms => new Promise(f => setTimeout(f, ms));
      const ev = (type, id, x, y) => cv.dispatchEvent(new PointerEvent(type, { pointerId: 100 + id, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, button: 0, buttons: type === 'pointerup' ? 0 : 1 }));
      for (let i = 0; i < n; i++) ev('pointerdown', i, r.left + 200 + i * 60, r.top + 200 + i * 15);
      await wait(60); for (let i = 0; i < n; i++) ev('pointermove', i, r.left + 202 + i * 60, r.top + 201 + i * 15); await wait(40);
      for (let i = 0; i < n; i++) ev('pointerup', i, r.left + 202 + i * 60, r.top + 201 + i * 15); await wait(50); }, n);
    await tapN(2); const st1 = await page.evaluate(() => ({ r: document.getElementById('redo').disabled, v: JSON.stringify(window.__PC.view), s: document.getElementById('status').textContent }));
    ok(!st0.u && !st1.r && /Undo/.test(st1.s), 'two-finger tap undoes');
    ok(st1.v === st0.v, 'the tap does not move or zoom the view');
    await tapN(3); const st2 = await page.evaluate(() => ({ r: document.getElementById('redo').disabled, s: document.getElementById('status').textContent }));
    ok(st2.r && /Redo/.test(st2.s), 'three-finger tap redoes'); }
  // pen pressure: points carry the smoothed pressure; a 0 reading mid-stroke keeps the last value (no full-size dab);
  // the brush paints round dabs sized by pressure; held still, the line comes in until it touches the pen
  { await page.evaluate(() => { const P = window.__PC; P.setTool('brush'); P.T.stab = 6; P.T.stabMode = 'spring'; P.T.pressure = true; });
    const pr = await page.evaluate(async () => { const cv = document.getElementById('cv'), r = cv.getBoundingClientRect(), wait = ms => new Promise(f => setTimeout(f, ms));
      const ev = (type, x, y, p) => cv.dispatchEvent(new PointerEvent(type, { pointerId: 61, pointerType: 'pen', clientX: r.left + x, clientY: r.top + y, pressure: p, bubbles: true, button: 0, buttons: type === 'pointerup' ? 0 : 1 }));
      ev('pointerdown', 100, 300, 0.2); for (let i = 1; i <= 20; i++) { ev('pointermove', 100 + i * 6, 300, 0.2 + i * 0.03); await wait(12); }
      ev('pointermove', 226, 300, 0); await wait(12); ev('pointermove', 232, 300, 0); await wait(40); // pressure readings of 0 while the pen is down
      const I = window.__PC.I, mid = I.pts.map(p => p[2]); await wait(700);
      const v = window.__PC.view, tip = I.lazy, dx = Math.abs((tip.x * v.s + v.ox) - 232) + Math.abs((tip.y * v.s + v.oy) - 300);
      ev('pointerup', 232, 300, 0); return { mid, dx }; });
    const last = pr.mid[pr.mid.length - 1], mx = Math.max(...pr.mid), mn = Math.min(...pr.mid);
    ok(pr.mid.every(p => p != null) && mn >= 0.15 && mx <= 0.85, 'pen pressure is kept per point (' + mn.toFixed(2) + ' .. ' + mx.toFixed(2) + ')');
    ok(last > 0.6, 'a 0 reading while drawing keeps the last pressure, no sudden full-size or zero-size dab (' + last.toFixed(2) + ')');
    ok(pr.dx < 0.5, 'held still, the line comes in until it touches the pen (' + pr.dx.toFixed(2) + ' px left)'); }
  await browser.close(); console.log('all good');
})().catch(e => { console.error(e); process.exit(1); });
