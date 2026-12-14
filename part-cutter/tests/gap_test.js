// Close gap and expand/shrink for "From marks" (AutoMarks.job 'snap'), plain Node, no browser.
// A square outline with a 10 px break in its right side; the mark covers the square loosely.
global.Core = require('../../magenta-patch/src/core.js'); const A = require('../src/automarks.js');
let fails = 0; const ok = (c, m) => { console.log((c ? '  ok ' : 'FAILED: ') + m); if (!c) fails++; };
const W = 200, H = 200, rgba = new Uint8ClampedArray(W * H * 4).fill(255);
const px = (x, y, v) => { const k = (y * W + x) * 4; rgba[k] = rgba[k + 1] = rgba[k + 2] = v; };
for (let i = 50; i <= 150; i++) for (let t = 0; t < 3; t++) { px(i, 50 + t, 20); px(i, 148 + t, 20); px(50 + t, i, 20); if (i < 95 || i > 105) px(148 + t, i, 20); }
const mark = new Uint8Array(W * H); for (let y = 40; y < 162; y++) for (let x = 40; x < 159; x++) mark[y * W + x] = 255; // loose: reaches past the right side
const run = (gap, offset) => A.job('snap', { art: rgba.slice(), w: W, h: H, m: mark.slice(), exact: false, shade: null, o: { reach: 8, shrink: 3, edge: 1, lineW: 3, gap, offset } }).res;
const S = r => { const s = r.S || r; return s; };
const cnt = (s, x0, x1, y0, y1) => { let n = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) n += s[y * W + x] ? 1 : 0; return n; };
const s0 = S(run(0, 0)), s12 = S(run(12, 0));
const out0 = cnt(s0, 154, 159, 52, 148), out12 = cnt(s12, 154, 159, 52, 148);
ok(cnt(s12, 60, 140, 60, 140) === 80 * 80, 'gap 12: the inside of the square is the part');
ok(out0 > 0 && out12 === 0, 'gap 12: the cut stops at the broken line instead of leaking past it (' + out0 + ' -> ' + out12 + ' px past the line)');
const all = s => cnt(s, 0, W, 0, H), sp = S(run(12, 4)), sm = S(run(12, -4));
ok(all(sp) > all(s12) && all(sm) < all(s12), 'expand +4 grows the part, -4 shrinks it (' + all(sm) + ' < ' + all(s12) + ' < ' + all(sp) + ')');
console.log(fails ? fails + ' failed' : 'gap_test passed'); process.exit(fails ? 1 : 0);
