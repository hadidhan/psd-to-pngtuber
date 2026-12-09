// Quick check of the patch pipeline without a browser: node magenta-patch/tests/fill_test.js
// Builds a small layered PSD in memory, marks part of a layer with #FF00FF, patches it, writes and re-reads the PSD.
globalThis.DecompressionStream ??= require('stream/web').DecompressionStream;
const C = require('../src/core.js');
(async () => {
  const W = 120, H = 80, w = 60, h = 60, rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = (y * w + x) * 4, mark = x > 20 && x < 40 && y > 15 && y < 45;
    rgba.set(mark ? [255, 0, 255, 255] : [200 + y / 2, 150, 120, 255], k); // skin gradient with a magenta hole
  }
  const n = w * h, fill = new Uint8Array(n), src = new Uint8Array(n);
  for (let k = 0; k < n; k++) { const j = k * 4; if (rgba[j] === 255 && rgba[j + 1] === 0 && rgba[j + 2] === 255) fill[k] = 1; else src[k] = 1; }
  const r = C.autofill(rgba, src, fill, w, h, { mode: 'blend' });
  let left = 0; for (let k = 0; k < n; k++) if (fill[k] && r.rgba[k * 4 + 1] < 50) left++;
  if (!r.ok || left) throw new Error('patch failed, magenta pixels left: ' + left);
  const chunks = C.writePSD({ width: W, height: H, layers: [{ name: 'PART', x: 10, y: 10, w, h, rgba: r.rgba, path: [{ id: 1, name: 'GROUP', hidden: false }] }] });
  const buf = new Uint8Array(chunks.reduce((a, c) => a + c.length, 0)); let o = 0; for (const c of chunks) { buf.set(c, o); o += c.length; }
  const back = await C.readPSD(buf.buffer);
  if (back.layers.length !== 1 || back.layers[0].name !== 'PART' || back.layers[0].path[0].name !== 'GROUP') throw new Error('PSD round trip failed');
  console.log('ok: patched', r.filled, 'pixels; PSD round trip keeps names and folders');
})().catch(e => { console.error(e); process.exit(1); });
