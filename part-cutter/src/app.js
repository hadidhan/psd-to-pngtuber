{
// ===== Part Cutter: open, merge, select (with stabilizer), cut to new layers with a marker, patch, save =====
const $ = id => document.getElementById(id), C = Core;
const mkc = (w, h, cpu) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); if (cpu) c.getContext('2d', { willReadFrequently: true }); return c; };
const cpu = (w, h) => mkc(w, h, true); // layer pixels live in CPU canvases (fast reads, no GPU memory limits)
const g2 = c => c.getContext('2d');
const tick = () => new Promise(r => setTimeout(r, 16));
const status = t => $('status').textContent = t;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hex = c => '#' + c.map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase();
const parseHex = v => { const m = /^#?([0-9a-f]{6})$/i.exec(String(v).trim()); return m ? [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)) : null; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const inter = (a, b) => { if (!a || !b) return null; const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y), x1 = Math.min(a.x + a.w, b.x + b.w), y1 = Math.min(a.y + a.h, b.y + b.h); return x1 > x && y1 > y ? { x, y, w: x1 - x, h: y1 - y } : null; };
const union = (a, b) => { if (!a) return b; if (!b) return a; const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y); return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }; };
const roundR = r => { const x = Math.floor(r.x), y = Math.floor(r.y); return { x, y, w: Math.ceil(r.x + r.w) - x, h: Math.ceil(r.y + r.h) - y }; };
const rectOf = L => L.c ? { x: L.x, y: L.y, w: L.c.width, h: L.c.height } : null;
let dlNs = null;
(async () => { if (window.claude && claude.use) { try { dlNs = await claude.use('downloads'); } catch (e) { dlNs = null; } } })();

// ---------- settings (remembered) ----------
const T = { tool: 'lasso', mode: 'new', stab: 8, stabMode: 'spring', amEdge: 'snap', amShrink: 3, amEdgePx: 1, amGap: 0, amOffset: 0, pressure: true, markEdge: true, penOnly: false, size: { selpen: 40, brush: 24, eraser: 40, lefto: 60 }, lo: { tol: 25, hard: 70, cont: true, samp: 'once', prot: false, pcol: [30, 30, 40] }, color: [255, 0, 255], tol: 40, fill: 'stretch', dots: false, autoPatch: false };
try { const s = JSON.parse(localStorage.getItem('pc-set') || 'null'); if (s) { if (s.stab >= 0) T.stab = s.stab; if (s.size) Object.assign(T.size, s.size); if (s.fill) T.fill = s.fill === 'blend' && !s.fillV ? 'stretch' : s.fill; T.penOnly = !!s.penOnly; T.autoPatch = !!s.autoPatch; if (s.stabMode && s.stabV === 2) T.stabMode = s.stabMode; if (s.amEdge) T.amEdge = s.amEdge; if (s.lo) Object.assign(T.lo, s.lo); if (s.amShrink >= 0) T.amShrink = s.amShrink; if (s.amEdgePx >= 0) T.amEdgePx = s.amEdgePx; if (s.amGap >= 0) T.amGap = s.amGap; if (typeof s.pressure === 'boolean') T.pressure = s.pressure; if (typeof s.markEdge === 'boolean') T.markEdge = s.markEdge; if (typeof s.amOffset === 'number') T.amOffset = s.amOffset; /* stabV 2: the weighted band became the default */ } } catch (e) {}
try { const s = JSON.parse(localStorage.getItem('mp-colour') || 'null'); if (s && s.c && s.c.length === 3) { T.color = s.c; T.tol = s.t || 40; } } catch (e) {}
const saveSet = () => { try { localStorage.setItem('pc-set', JSON.stringify({ pressure: T.pressure, markEdge: T.markEdge, lo: T.lo, amEdge: T.amEdge, amShrink: T.amShrink, amEdgePx: T.amEdgePx, amGap: T.amGap, amOffset: T.amOffset, stab: T.stab, size: T.size, fill: T.fill, fillV: 2, penOnly: T.penOnly, autoPatch: T.autoPatch, stabMode: T.stabMode, stabV: 2 })); localStorage.setItem('mp-colour', JSON.stringify({ c: T.color, t: T.tol })); } catch (e) {} };

// ---------- document: a tree of layers and folders, top -> bottom ----------
let D = null, act = null, picked = new Set(), nid = 0;
const newLayer = (name, c, x, y, o = {}) => Object.assign({ id: ++nid, name, c, x, y, hidden: false, opacity: 255, blend: 'norm', clip: false, state: null }, o);
const newGroup = (name, kids = [], o = {}) => Object.assign({ id: ++nid, name, kids, hidden: false, opacity: 255, blend: 'pass', open: true }, o);
function walk(fn, arr = D.root, depth = 0, parent = null) { for (let i = 0; i < arr.length; i++) { const n = arr[i]; if (fn(n, arr, i, depth, parent) === false) return false; if (n.kids && walk(fn, n.kids, depth + 1, n) === false) return false; } }
function where(n) { let r = null; walk((m, arr, i, d, p) => { if (m === n) { r = { arr, i, parent: p }; return false; } }); return r; }
const layers = () => { const o = []; if (D) walk(n => { if (!n.kids) o.push(n); }); return o; };
const byId = id => { let r = null; walk(n => { if (n.id === id) { r = n; return false; } }); return r; };
const isDesc = (n, anc) => { if (!anc.kids) return false; let f = false; walk(m => { if (m === n) { f = true; return false; } }, anc.kids); return f; };
function pickedTop() { const o = []; const rec = (arr, anc) => { for (const n of arr) { const p = picked.has(n); if (p && !anc) o.push(n); if (n.kids) rec(n.kids, anc || p); } }; rec(D.root, false); return o; }
function visibleRows() { const o = []; const rec = arr => { for (const n of arr) { o.push(n); if (n.kids && n.open) rec(n.kids); } }; rec(D.root); return o; }
const touchC = c => { c._v = (c._v || 0) + 1; };

// ---------- history: every change is undoable (structure snapshots + pixel regions) ----------
// 'hidden' is left out on purpose: showing/hiding a layer is not an undo step, and undo/redo never changes what is shown (he asked for this)
const PROPS = ['name', 'opacity', 'blend', 'clip', 'x', 'y', 'c', 'state'];
function snap() { const f = arr => arr.map(n => { const p = {}; for (const k of PROPS) if (k in n) p[k] = n[k]; return { n, p, k: n.kids ? f(n.kids) : null }; }); return { w: D.w, h: D.h, sel: D.sel, root: f(D.root) }; }
function restore(s) { const f = arr => arr.map(e => { Object.assign(e.n, e.p); if (e.k) e.n.kids = f(e.k); return e.n; }); D.w = s.w; D.h = s.h; D.sel = s.sel; D.root = f(s.root); }
const H = { list: [], i: 0 };
const begin = () => ({ before: snap(), pix: [] });
function commit(tx, label, kind) {
  const e = { label, kind, before: tx.before, after: snap(), pix: tx.pix, bytes: tx.pix.reduce((a, p) => a + p.before.data.length, 0) };
  H.list.length = H.i; H.list.push(e);
  let tot = H.list.reduce((a, x) => a + x.bytes, 0);
  while (H.list.length > 1 && (H.list.length > 60 || tot > 900e6)) tot -= H.list.shift().bytes;
  H.i = H.list.length; kind === 'sel' ? selChanged() : changed();
}
function edit(label, fn, kind) { const tx = begin(); if (fn(tx.pix) === false) { restore(tx.before); return false; } commit(tx, label, kind); return true; }
function grab(pix, L, r) { // remember a region of a layer before painting on it
  const x = Math.max(0, r.x - L.x), y = Math.max(0, r.y - L.y), x1 = Math.min(L.c.width, r.x + r.w - L.x), y1 = Math.min(L.c.height, r.y + r.h - L.y);
  if (x1 > x && y1 > y) pix.push({ c: L.c, x, y, before: g2(L.c).getImageData(x, y, x1 - x, y1 - y) });
}
function undo() {
  if (!D || !H.i) return; cancelTool(); const e = H.list[--H.i];
  for (const a of e.pix.slice().reverse()) { const g = g2(a.c); a.after = g.getImageData(a.x, a.y, a.before.width, a.before.height); g.putImageData(a.before, a.x, a.y); touchC(a.c); }
  restore(e.before); fixAct(); e.kind === 'sel' ? selChanged() : changed(); status('Undo: ' + e.label);
}
function redo() {
  if (!D || H.i >= H.list.length) return; cancelTool(); const e = H.list[H.i++];
  restore(e.after); for (const a of e.pix) { g2(a.c).putImageData(a.after, a.x, a.y); touchC(a.c); }
  fixAct(); e.kind === 'sel' ? selChanged() : changed(); status('Redo: ' + e.label);
}
function fixAct() {
  const all = []; walk(n => { all.push(n); });
  picked = new Set([...picked].filter(n => all.includes(n)));
  if (!act || !all.includes(act)) act = layers()[0] || all[0] || null;
  if (act && !picked.size) picked.add(act);
}
function changed() { D.ver++; compDirty = true; list(); ui(); requestDraw(); keepLater(); }
function selChanged() { ui(); requestDraw('sel'); requestDraw('tool'); }

// ---------- rendering ----------
const BL = { 'mul ': 'multiply', 'scrn': 'screen', 'over': 'overlay', 'dark': 'darken', 'lite': 'lighten', 'lddg': 'lighter', 'sLit': 'soft-light', 'hLit': 'hard-light', 'diff': 'difference', 'smud': 'exclusion', 'div ': 'color-dodge', 'idiv': 'color-burn', 'hue ': 'hue', 'sat ': 'saturation', 'colr': 'color', 'lum ': 'luminosity' };
let TS = 1; // thumbnail scale: the whole-canvas preview is built from small copies of every layer
const tsOf = () => Math.min(1, 2800 / Math.max(D.w, D.h));
function thumbOf(c) {
  if (c._t && c._tv === c._v && c._ts === TS) return c._t;
  const w = Math.max(1, Math.round(c.width * TS)), h = Math.max(1, Math.round(c.height * TS));
  const t = c._t && c._t.width === w && c._t.height === h ? c._t : cpu(w, h), g = g2(t);
  g.clearRect(0, 0, w, h); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, w, h);
  c._t = t; c._tv = c._v; c._ts = TS; return t;
}
const pools = { true: [], false: [] };
function tmp(d, w, h, isCpu) { const p = pools[isCpu]; let c = p[d]; if (!c || c.width !== w || c.height !== h) c = p[d] = mkc(w, h, isCpu); else g2(c).clearRect(0, 0, w, h); return c; }
// R = { s: scale, ox, oy: target origin (target px = doc px * s - o), mode: 'thumb' | 'full', vis }
function drawImg(g, L, R) {
  const c = L.c; if (!c) return;
  if (R.mode === 'thumb') { g.drawImage(thumbOf(c), L.x * R.s - R.ox, L.y * R.s - R.oy, c.width * R.s, c.height * R.s); return; }
  const s = R.s, W = g.canvas.width, Hh = g.canvas.height;
  const x0 = Math.max(0, Math.floor(R.ox / s - L.x)), y0 = Math.max(0, Math.floor(R.oy / s - L.y));
  const x1 = Math.min(c.width, Math.ceil((R.ox + W) / s - L.x)), y1 = Math.min(c.height, Math.ceil((R.oy + Hh) / s - L.y));
  if (x1 <= x0 || y1 <= y0) return;
  g.drawImage(c, x0, y0, x1 - x0, y1 - y0, (L.x + x0) * s - R.ox, (L.y + y0) * s - R.oy, (x1 - x0) * s, (y1 - y0) * s);
}
function put(g, src, op, blend, x = 0, y = 0) { g.globalAlpha = op / 255; g.globalCompositeOperation = BL[blend] || 'source-over'; g.drawImage(src, x, y); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; }
function drawNode(g, n, R, d) {
  if (!n.kids) { g.globalAlpha = n.opacity / 255; g.globalCompositeOperation = BL[n.blend] || 'source-over'; drawImg(g, n, R); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; return; }
  if (n.blend === 'pass' && n.opacity === 255) return renderNodes(g, n.kids, R, d);
  const t = tmp(d, g.canvas.width, g.canvas.height, R.mode === 'full'), tg = g2(t); tg.imageSmoothingEnabled = g.imageSmoothingEnabled;
  renderNodes(tg, n.kids, R, d + 1); put(g, t, n.opacity, n.blend === 'pass' ? 'norm' : n.blend);
}
function renderNodes(g, nodes, R, d = 0) {
  for (let i = nodes.length - 1; i >= 0;) { // bottom -> top
    const base = nodes[i]; let j = i - 1; const clips = [];
    if (!base.kids) while (j >= 0 && nodes[j].clip && !nodes[j].kids) { clips.push(nodes[j]); j--; }
    i = j;
    if (!R.vis(base)) continue;
    const vc = clips.filter(R.vis);
    if (!vc.length) { drawNode(g, base, R, d); continue; }
    if (!base.c) continue;
    const W = g.canvas.width, Hh = g.canvas.height;
    const x0 = Math.max(0, Math.floor(base.x * R.s - R.ox)), y0 = Math.max(0, Math.floor(base.y * R.s - R.oy));
    const x1 = Math.min(W, Math.ceil((base.x + base.c.width) * R.s - R.ox)), y1 = Math.min(Hh, Math.ceil((base.y + base.c.height) * R.s - R.oy));
    if (x1 <= x0 || y1 <= y0) continue;
    const t = tmp(d, x1 - x0, y1 - y0, R.mode === 'full'), tg = g2(t), R2 = { ...R, ox: R.ox + x0, oy: R.oy + y0 };
    tg.imageSmoothingEnabled = g.imageSmoothingEnabled;
    drawImg(tg, base, R2);
    for (const c of vc) { tg.globalAlpha = c.opacity / 255; tg.globalCompositeOperation = BL[c.blend] || 'source-over'; drawImg(tg, c, R2); }
    tg.globalAlpha = 1; tg.globalCompositeOperation = 'destination-in'; drawImg(tg, base, R2); tg.globalCompositeOperation = 'source-over';
    put(g, t, base.opacity, base.blend, x0, y0);
  }
}
const visN = n => !n.hidden;
// "Only this" (display only, the eye toggles are not changed): show just the active layer, or everything inside the
// active folder; the folders around it stay open so it is drawn where it is. A clipped layer keeps its base, since
// it is only drawn inside it. Used for the picture on screen only, never for cutting, merging or saving.
let viewOnly = false, soloSig = '', soloShow = null, soloIn = null, soloArea = null;
// Several layers picked (Select several): all of them are shown. When every shown layer is a mark, only the other
// marks are hidden: the art stays, so he can mark one part at a time and bring all marks back with one click.
function soloSets() {
  const tg = viewOnly && act ? (picked.has(act) && picked.size > 1 ? [...picked] : [act]) : [];
  const sig = tg.length ? tg.map(n => n.id ?? n.name).join('.') + ':' + D.ver + ':' + layers().indexOf(act) : '';
  if (sig === soloSig) return false; soloSig = sig; soloShow = soloIn = soloArea = null; if (!sig) return true;
  soloShow = new Set(tg); soloIn = new Set();
  for (const t of tg) { for (let p = folderOf(t); p; p = folderOf(p)) soloShow.add(p);
    if (t.clip && !t.kids) { const b = baseOf(t); if (b) soloShow.add(b); }
    const rec = n => { if (n.kids) for (const k of n.kids) { soloIn.add(k); rec(k); } }; rec(t); }
  if (tg.every(t => markLayer(t) || (t.kids && (insideF(t, isMarks) || insideF(t, isShadow))))) { // marks only: hide just the other marks
    soloArea = new Set(); const rec = n => { for (const k of n.kids) { soloArea.add(k); if (k.kids) rec(k); } };
    walk(n => { if (n.kids && (isMarks(n) || isShadow(n))) rec(n); }); }
  return true;
}
const viewVis = n => !soloShow ? !n.hidden : soloShow.has(n) ? true : soloIn.has(n) ? !n.hidden : soloArea ? (soloArea.has(n) ? false : !n.hidden) : false;
function setViewOnly(on) { viewOnly = on; $('lsolo').classList.toggle('on', on); $('lsolo').setAttribute('aria-pressed', on); soloSets(); compDirty = true; requestDraw();
  status(on ? (soloArea ? 'Showing the art with only ' + (soloShow.size && picked.size > 1 && picked.has(act) ? 'the picked marks' : 'the mark "' + act.name + '"') + '; the other marks are hidden from view' : 'Showing only ' + (picked.size > 1 && picked.has(act) ? 'the picked layers' : '"' + (act ? act.name : '') + '"' + (act && act.kids ? ' and what is inside it' : ''))) + '. Pick another layer and the view follows; click the button again to show everything.' : 'Showing all layers again.'); }

// ---------- view: three stacked canvases (art, selection, tool line) so a stroke only redraws the light top one ----------
const cvb = $('cvb'), cvs = $('cvs'), cv = $('cv'), bctx = g2(cvb), sctx = g2(cvs), ctx = g2(cv);
let toolBox = null, view = { s: 1, ox: 0, oy: 0, r: 0 }, DPR = 1, raf = 0, dirty = { b: 1, s: 1, t: 1 }, compT = null, compDirty = true, det = null, detKey = '', detTimer = 0, detBox = null;
const requestDraw = (what = 'all') => { if (what === 'all') dirty.b = dirty.s = dirty.t = 1; else dirty[what[0]] = 1; if (!raf) raf = requestAnimationFrame(draw); };
const checker = (() => { const c = mkc(16, 16), g = g2(c); g.fillStyle = '#ffffff'; g.fillRect(0, 0, 16, 16); g.fillStyle = '#f1ebf6'; g.fillRect(0, 0, 8, 8); g.fillRect(8, 8, 8, 8); return bctx.createPattern(c, 'repeat'); })();
// screen (device px) = rotate(view.r) * (coords * k) + offset
const mat = k => { const c = Math.cos(view.r), si = Math.sin(view.r); return [c * k, si * k, -si * k, c * k, view.ox * DPR, view.oy * DPR]; };
function toDoc(sx, sy) { const c = Math.cos(view.r), si = Math.sin(view.r), px = sx - view.ox, py = sy - view.oy; return { x: (c * px + si * py) / view.s, y: (-si * px + c * py) / view.s }; } // CSS px in the stage -> doc px
function setO(d, sx, sy) { const c = Math.cos(view.r), si = Math.sin(view.r), x = d.x * view.s, y = d.y * view.s; view.ox = sx - (c * x - si * y); view.oy = sy - (si * x + c * y); } // put doc point d under stage point (sx, sy)
function rebuildComp() {
  TS = tsOf(); const w = Math.ceil(D.w * TS), h = Math.ceil(D.h * TS);
  if (!compT || compT.width !== w || compT.height !== h) compT = mkc(w, h);
  const g = g2(compT); g.clearRect(0, 0, w, h); renderNodes(g, D.root, { s: TS, ox: 0, oy: 0, mode: 'thumb', vis: viewVis }); compDirty = false;
}
function draw() {
  raf = 0; const r = $('stage').getBoundingClientRect(), dpr = devicePixelRatio || 1, W = Math.round(r.width * dpr), Hh = Math.round(r.height * dpr);
  for (const c of [cvb, cvs, cv]) if (c.width !== W || c.height !== Hh) { c.width = W; c.height = Hh; dirty.b = dirty.s = dirty.t = 1; toolBox = null; }
  DPR = dpr; const d = dirty; dirty = { b: 0, s: 0, t: 0 };
  if (!D) { for (const g of [bctx, sctx, ctx]) { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, Hh); } return; }
  if (d.b && !D?.sel?.length) d.s = 1; // the active mark's outline follows painting and layer changes
  if (d.b) drawBase(W, Hh); if (d.s) drawSel(W, Hh); if (d.t) { ctx.setTransform(1, 0, 0, 1, 0, 0); if (toolBox) ctx.clearRect(toolBox.x, toolBox.y, toolBox.w, toolBox.h); toolBox = null; drawTool(view.s * DPR, DPR); }
}
function drawBase(W, Hh) {
  const g = bctx, s = view.s * DPR; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, Hh);
  if (soloSets()) { compDirty = true; detKey = ''; }
  if (compDirty) rebuildComp();
  g.save(); g.setTransform(...mat(s)); g.beginPath(); g.rect(0, 0, D.w, D.h); g.setTransform(1, 0, 0, 1, 0, 0); g.clip();
  g.fillStyle = checker; g.fillRect(0, 0, W, Hh);
  const key = [view.s, view.ox, view.oy, view.r, W, Hh, D.ver, soloSig].join(), needDet = s > TS * 1.3;
  if (needDet && det && detKey === key) { g.setTransform(...mat(1)); g.drawImage(det, detBox.x * s, detBox.y * s); }
  else { const k = s / TS; g.imageSmoothingEnabled = k < 3 || view.r !== 0; g.setTransform(...mat(k)); g.drawImage(compT, 0, 0); if (needDet) schedDet(key, W, Hh, s); }
  g.restore();
  g.setTransform(...mat(s)); g.strokeStyle = 'rgba(143,117,209,.45)'; g.lineWidth = 1 / s; g.strokeRect(0, 0, D.w, D.h); g.setTransform(1, 0, 0, 1, 0, 0);
}
function schedDet(key, W, Hh, s) { // sharp render of the visible area from the full-size layers, after the view settles
  clearTimeout(detTimer);
  detTimer = setTimeout(() => {
    if (!D) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [cx, cy] of [[0, 0], [W, 0], [0, Hh], [W, Hh]]) { const p = toDoc(cx / DPR, cy / DPR); x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
    const b = inter(roundR({ x: x0 - 1, y: y0 - 1, w: x1 - x0 + 2, h: y1 - y0 + 2 }), { x: 0, y: 0, w: D.w, h: D.h }); if (!b) return;
    const w = Math.ceil(b.w * s), h = Math.ceil(b.h * s); if (w > 8192 || h > 8192) return;
    if (!det || det.width !== w || det.height !== h) det = cpu(w, h);
    const g = g2(det); g.clearRect(0, 0, w, h); g.imageSmoothingEnabled = s < 2.5;
    renderNodes(g, D.root, { s, ox: b.x * s, oy: b.y * s, mode: 'full', vis: viewVis }); detBox = b; detKey = key; requestDraw('base');
  }, 140);
}
function fit() { if (!D) return; const r = $('stage').getBoundingClientRect(); const s = Math.min(r.width / D.w, r.height / D.h) * 0.92; view = { s, ox: (r.width - D.w * s) / 2, oy: (r.height - D.h * s) / 2, r: 0 }; zl(); requestDraw(); }
function zoomAt(ns, cx, cy) { const d = toDoc(cx, cy); view.s = clamp(ns, 0.01, 32); setO(d, cx, cy); zl(); requestDraw(); }
function resetRot() { const [cx, cy] = centre(), d = toDoc(cx, cy); view.r = 0; setO(d, cx, cy); zl(); requestDraw(); }
const zl = () => { $('zv').textContent = Math.round(view.s * 100) + '%'; const deg = Math.round(view.r * 180 / Math.PI); $('zrot').hidden = !deg; $('zrot').textContent = '⟲ ' + deg + '°'; };
const centre = () => { const r = $('stage').getBoundingClientRect(); return [r.width / 2, r.height / 2]; };
new ResizeObserver(() => requestDraw()).observe($('stage'));

// ---------- selection: a list of shapes (add / subtract / invert), drawn as vectors ----------
function pathOf(op) {
  if (op._p) return op._p; const p = new Path2D(), q = op.pts;
  p.moveTo(q[0][0], q[0][1]); for (let i = 1; i < q.length; i++) p.lineTo(q[i][0], q[i][1]);
  if (op.t === 'poly') p.closePath(); else if (q.length === 1) p.lineTo(q[0][0] + 0.01, q[0][1]);
  op._p = p; return p;
}
function paintSel(g, ops = D.sel) {
  g.fillStyle = g.strokeStyle = '#000'; g.lineCap = g.lineJoin = 'round';
  for (const op of ops) {
    if (op.t === 'inv') { g.globalCompositeOperation = 'xor'; g.fillRect(0, 0, D.w, D.h); continue; }
    g.globalCompositeOperation = op.m === 'sub' ? 'destination-out' : 'source-over';
    if (op.t === 'img') g.drawImage(op.c, op.x, op.y); // selection from a layer's pixels (its alpha)
    else if (op.t === 'poly') g.fill(pathOf(op), 'nonzero'); else { g.lineWidth = op.r * 2; g.stroke(pathOf(op)); }
  }
  g.globalCompositeOperation = 'source-over';
}
function opBox(op) {
  if (op.t === 'inv') return { x: 0, y: 0, w: D.w, h: D.h };
  if (op.t === 'img') return { x: op.x, y: op.y, w: op.c.width, h: op.c.height };
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const [x, y] of op.pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const r = (op.r || 0) + 2; return { x: x0 - r, y: y0 - r, w: x1 - x0 + 2 * r, h: y1 - y0 + 2 * r };
}
function selBox(ops = D.sel) { let b = null; for (const op of ops) if (op.m !== 'sub') b = union(b, opBox(op)); return b && roundR(b); }
function selMask(r, ops = D.sel) { const m = cpu(r.w, r.h), g = g2(m); g.translate(-r.x, -r.y); paintSel(g, ops); return m; }
function layerOp(L) { const c = cpu(L.c.width, L.c.height); g2(c).drawImage(L.c, 0, 0); return { t: 'img', c, x: L.x, y: L.y }; } // a copy, so later edits to the layer do not move the selection
function selectLayer(L, mode = 'new') {
  if (!L || L.kids) return status('Choose a single layer to select its pixels.');
  if (!L.c) return status('"' + L.name + '" is empty.');
  addSel(layerOp(L), mode); status('Selected the pixels of "' + L.name + '".');
}
function addSel(op, mode) {
  if (op.t !== 'img' && markLayer(act)) return paintMark(op, mode === 'sub');
  if (mode === 'sub' && !D.sel.length) return;
  edit(mode === 'sub' ? 'Subtract from selection' : mode === 'add' ? 'Add to selection' : 'Select', () => {
    D.sel = mode === 'new' ? [{ ...op, m: 'add' }] : [...D.sel, { ...op, m: mode }];
  }, 'sel');
}
const selectAll = () => D && edit('Select all', () => { D.sel = [{ t: 'poly', m: 'add', pts: [[0, 0], [D.w, 0], [D.w, D.h], [0, D.h]] }]; }, 'sel');
const deselect = () => D && D.sel.length && edit('Deselect', () => { D.sel = []; }, 'sel');
const invertSel = () => D && edit('Invert selection', () => { D.sel = [...D.sel, { t: 'inv' }]; }, 'sel');
let selC = null, insC = null, edgC = null, selCache = null, selTimer = 0;
const fitC = (c, W, Hh) => c && c.width === W && c.height === Hh ? c : mkc(W, Hh);
function drawSel(W, Hh) { // tint + outline; built only when the selection changes, moved as a picture while the view moves
  const g = sctx; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, Hh);
  // With no selection, the active mark's whole outline is shown, also where other marks above it hide it
  // (the MARKS folder is shown at 50% as one picture, so a mark under another one cannot be seen otherwise)
  const mk = !D.sel.length && T.markEdge && markLayer(act) && act.c ? act : null;
  if (!D.sel.length && !mk) { selCache = null; return; }
  const key = mk ? mk.c._v + ':' + mk.x + ':' + mk.y + ':' + mk.c.width + ':' + mk.c.height : D.sel, ops = mk ? [{ t: 'img', m: 'add', c: mk.c, x: mk.x, y: mk.y }] : D.sel;
  const s = view.s * DPR, M = new DOMMatrix(mat(s));
  if (selCache && selCache.sel === key && selCache.mk === mk && selCache.W === W && selCache.Hh === Hh) {
    const m = selCache.m; if (m.a === M.a && m.b === M.b && m.c === M.c && m.d === M.d && m.e === M.e && m.f === M.f) { g.drawImage(selCache.c, 0, 0); return; }
    g.setTransform(M.multiply(m.inverse())); g.drawImage(selCache.c, 0, 0); g.setTransform(1, 0, 0, 1, 0, 0);
    clearTimeout(selTimer); selTimer = setTimeout(() => { selCache = null; requestDraw('sel'); }, 160); return;
  }
  selC = fitC(selC, W, Hh); insC = fitC(insC, W, Hh); edgC = fitC(edgC, W, Hh);
  const a = g2(selC), b = g2(insC), e = g2(edgC);
  a.setTransform(1, 0, 0, 1, 0, 0); a.clearRect(0, 0, W, Hh); a.setTransform(M); paintSel(a, ops); a.setTransform(1, 0, 0, 1, 0, 0); a.globalCompositeOperation = 'source-over';
  b.globalCompositeOperation = 'source-over'; b.clearRect(0, 0, W, Hh); b.drawImage(selC, 0, 0);
  b.globalCompositeOperation = 'destination-in'; for (const [dx, dy] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) b.drawImage(selC, dx, dy);
  e.globalCompositeOperation = 'source-over'; e.clearRect(0, 0, W, Hh); e.drawImage(selC, 0, 0); e.globalCompositeOperation = 'destination-out'; e.drawImage(insC, 0, 0);
  e.globalCompositeOperation = 'source-in'; e.fillStyle = '#6a4fb0'; e.fillRect(0, 0, W, Hh);
  b.globalCompositeOperation = 'source-over'; b.clearRect(0, 0, W, Hh); b.drawImage(selC, 0, 0); b.globalCompositeOperation = 'source-in'; b.fillStyle = '#7cb6e6'; b.fillRect(0, 0, W, Hh);
  const out = selCache && selCache.c.width === W && selCache.c.height === Hh ? selCache.c : mkc(W, Hh), o = g2(out);
  o.clearRect(0, 0, W, Hh);
  if (mk) { e.globalCompositeOperation = 'source-in'; e.fillStyle = '#ffffff'; e.fillRect(0, 0, W, Hh); o.shadowColor = '#140f22'; o.shadowBlur = 2 * DPR; o.drawImage(edgC, 0, 0); o.drawImage(edgC, 0, 0); o.shadowBlur = 0; o.shadowColor = 'transparent'; }
  else { o.globalAlpha = 0.28; o.drawImage(insC, 0, 0); o.globalAlpha = 1; o.drawImage(edgC, 0, 0); }
  selCache = { c: out, sel: key, mk, m: M, W, Hh }; g.drawImage(out, 0, 0);
}

// ---------- tools ----------
const TOOLS = {
  hand: ['Hand', 'Drag to move the view. Scroll to zoom. With any tool: Space+drag moves, Shift+Space+drag rotates, Ctrl+Space+drag zooms (click zooms in, add Alt to zoom out), Ctrl+Shift+click picks the layer under the pointer. On a tablet: two fingers move and zoom.'],
  lasso: ['Lasso', 'Drag around a part. Shift adds, Alt subtracts. Turn up Stabilizer for smoother lines.'],
  poly: ['Polygon', 'Click points along the edge. Click the first point, double-click or press Enter to close. Backspace removes the last point, Esc cancels.'],
  rect: ['Rectangle', 'Drag a box. Shift adds, Alt subtracts. A single click deselects.'],
  selpen: ['Selection pen', 'Paint a selection with a round brush. Alt (or Subtract) paints it away. [ and ] change the size.'],
  brush: ['Marker brush', 'Paints the marker colour on the active layer: add marker where something should be patched.'],
  eraser: ['Eraser', 'Erases on the active layer: remove marker (or art) that should not be there.'],
  lefto: ['Remove leftovers', 'Like a background eraser: erases only pixels close to the colour under the brush centre (sampled where the stroke starts, or all along). Contiguous floods from the centre only; Protect keeps one colour (your lines). [ and ] change the size.'],
};
const isSelTool = t => ['lasso', 'poly', 'rect', 'selpen'].includes(t);
const hasSize = t => ['selpen', 'brush', 'eraser', 'lefto'].includes(t);
const hasStab = t => ['lasso', 'selpen', 'brush', 'eraser', 'lefto'].includes(t);
let I = null, poly = null, hover = null, spaceDown = false, picking = false;
function setTool(t) {
  cancelTool(); T.tool = t;
  document.querySelectorAll('#tools [data-t]').forEach(b => b.classList.toggle('on', b.dataset.t === t));
  $('optt').textContent = TOOLS[t][0]; $('thint').textContent = TOOLS[t][1];
  $('mode').hidden = !isSelTool(t); $('o-sel').hidden = !isSelTool(t); $('o-lo').hidden = t !== 'lefto'; $('o-size').hidden = !hasSize(t); $('o-stab').hidden = !hasStab(t);
  if (hasSize(t)) { $('size').value = T.size[t]; $('sizev').textContent = T.size[t]; }
  stageCls(); requestDraw('tool');
}
let modShift = false, modCtrl = false; // keys held with Space (CSP style: Shift+Space rotate, Ctrl+Space zoom)
const spaceMode = () => !spaceDown ? null : modCtrl ? 'zoom' : modShift ? 'rot' : 'pan';
function stageCls() { const st = $('stage'), m = spaceMode(); st.classList.toggle('pan', m === 'pan' || (!m && T.tool === 'hand')); st.classList.toggle('zoomc', m === 'zoom'); st.classList.toggle('rotc', m === 'rot');
  st.classList.toggle('pickc', !spaceDown && modCtrl && modShift); st.classList.toggle('brush', !spaceDown && !(modCtrl && modShift) && hasSize(T.tool) && !picking); }
function cancelTool() { I = null; poly = null; requestDraw('tool'); }
document.querySelectorAll('#tools [data-t]').forEach(b => b.addEventListener('click', () => setTool(b.dataset.t)));
$('mode').addEventListener('click', e => { const b = e.target.closest('[data-m]'); if (!b) return; T.mode = b.dataset.m; [...$('mode').children].forEach(x => x.classList.toggle('on', x === b)); });
$('size').addEventListener('input', e => { T.size[T.tool] = +e.target.value; $('sizev').textContent = e.target.value; saveSet(); requestDraw('tool'); });
// iPad: never start a text selection or the long-press menu outside text boxes, and drop any selection a long press made
const isTextEl = t => !!(t && t.closest && t.closest('input,textarea,select,[contenteditable]'));
document.addEventListener('selectstart', e => { if (!isTextEl(e.target)) e.preventDefault(); });
document.addEventListener('contextmenu', e => { if (!isTextEl(e.target)) e.preventDefault(); });
$('stage').addEventListener('pointerdown', () => { const sel = window.getSelection && window.getSelection(); if (sel && sel.rangeCount && !isTextEl(document.activeElement)) sel.removeAllRanges(); }, true);
$('amedge').value = T.amEdge; $('amshrink').value = T.amShrink; $('amedgepx').value = T.amEdgePx; $('amlinepx').hidden = $('amgaprow').hidden = T.amEdge === 'exact';
$('amedge').addEventListener('change', e => { T.amEdge = e.target.value; $('amlinepx').hidden = $('amgaprow').hidden = T.amEdge === 'exact'; saveSet(); });
$('amgap').value = $('amgapv').textContent = T.amGap; $('amoff').value = $('amoffv').textContent = T.amOffset;
$('amgap').addEventListener('input', e => { T.amGap = +e.target.value; $('amgapv').textContent = T.amGap; saveSet(); });
$('amoff').addEventListener('input', e => { T.amOffset = +e.target.value; $('amoffv').textContent = (T.amOffset > 0 ? '+' : '') + T.amOffset; saveSet(); });
$('amshrink').addEventListener('change', e => { T.amShrink = Math.max(0, Math.min(30, Math.round(+e.target.value || 0))); e.target.value = T.amShrink; saveSet(); });
$('amedgepx').addEventListener('change', e => { T.amEdgePx = Math.max(0, Math.min(5, Math.round(+e.target.value || 0))); e.target.value = T.amEdgePx; saveSet(); });
// ---------- long help texts folded into "?" ----------
// Every <p class="hint"> becomes a small "?" button; hovering (mouse), tapping (iPad) or focusing it shows the text in
// a bubble. The paragraph stays in the page, hidden, so texts that change (the tool tips) are read when shown.
(function foldHints() {
  const tip = document.createElement('div'); tip.id = 'qtip'; tip.hidden = true; document.body.appendChild(tip);
  let cur = null;
  const show = (b, p) => { if (!p.textContent.trim()) return; tip.innerHTML = p.innerHTML; tip.hidden = false; cur = b; b.classList.add('on');
    const r = b.getBoundingClientRect(), t = tip.getBoundingClientRect(), vw = innerWidth, vh = innerHeight;
    let x = r.right - t.width, y = r.bottom + 6; if (x < 8) x = 8; if (x + t.width > vw - 8) x = vw - 8 - t.width; if (y + t.height > vh - 8) y = r.top - 6 - t.height; if (y < 8) y = 8;
    tip.style.left = x + 'px'; tip.style.top = y + 'px'; };
  const hide = () => { tip.hidden = true; if (cur) cur.classList.remove('on'); cur = null; };
  for (const p of document.querySelectorAll('p.hint')) {
    const row = document.createElement('div'), b = document.createElement('button'); row.className = 'qrow'; b.type = 'button'; b.className = 'qhelp'; b.textContent = '?'; b.setAttribute('aria-label', 'Help');
    row.appendChild(b); p.before(row); p.hidden = true;
    if (p.id) row.id = p.id + '-q';
    b.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') show(b, p); });
    b.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hide(); });
    b.addEventListener('focus', () => show(b, p)); b.addEventListener('blur', hide);
    b.addEventListener('click', e => { e.preventDefault(); if (cur === b && e.pointerType !== 'mouse' && e.detail) hide(); else show(b, p); });
  }
  addEventListener('pointerdown', e => { if (cur && !e.target.closest('.qhelp')) hide(); }, true);
  // iPad has no hover: a long press (about half a second) on any button or control with a name shows that name,
  // and the press does not count as a click
  let lp = null, swallow = false;
  const showTitle = el => { const t = el.getAttribute('title') || el.getAttribute('aria-label'); if (!t) return; const p = document.createElement('p'); p.textContent = t; show(el, p); cur = el; };
  addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse') return; const el = e.target.closest('button[title],select[title],label[title],input[title],[data-tip]'); if (!el || el.closest('#stage')) return;
    const x0 = e.clientX, y0 = e.clientY; clearTimeout(lp && lp.t);
    lp = { el, x0, y0, t: setTimeout(() => { swallow = true; showTitle(el); }, 480) };
  }, true);
  addEventListener('pointermove', e => { if (lp && Math.hypot(e.clientX - lp.x0, e.clientY - lp.y0) > 10) { clearTimeout(lp.t); lp = null; } }, true);
  const endLp = () => { if (lp) clearTimeout(lp.t); lp = null; if (swallow) setTimeout(() => { swallow = false; hide(); }, 1600); };
  addEventListener('pointerup', endLp, true); addEventListener('pointercancel', endLp, true);
  addEventListener('click', e => { if (swallow) { e.preventDefault(); e.stopPropagation(); } }, true);
  addEventListener('scroll', hide, true); addEventListener('keydown', e => { if (e.key === 'Escape') hide(); });
})();
$('lsolo').addEventListener('click', () => D && setViewOnly(!viewOnly));
$('markedge').checked = T.markEdge; $('markedge').addEventListener('change', e => { T.markEdge = e.target.checked; saveSet(); selCache = null; requestDraw('sel'); });
$('pressure').checked = T.pressure; $('pressure').addEventListener('change', e => { T.pressure = e.target.checked; saveSet(); });
$('lotol').value = $('lotolv').textContent = T.lo.tol; $('lohard').value = $('lohardv').textContent = T.lo.hard; $('locont').checked = T.lo.cont; $('losamp').value = T.lo.samp; $('loprot').checked = T.lo.prot; $('lopcol').value = hex(T.lo.pcol);
$('lotol').addEventListener('input', e => { T.lo.tol = +e.target.value; $('lotolv').textContent = T.lo.tol; saveSet(); });
$('lohard').addEventListener('input', e => { T.lo.hard = +e.target.value; $('lohardv').textContent = T.lo.hard; saveSet(); });
$('locont').addEventListener('change', e => { T.lo.cont = e.target.checked; saveSet(); });
$('losamp').addEventListener('change', e => { T.lo.samp = e.target.value; saveSet(); });
$('loprot').addEventListener('change', e => { T.lo.prot = e.target.checked; saveSet(); });
$('lopcol').addEventListener('input', e => { const v = e.target.value; T.lo.pcol = [1, 3, 5].map(i => parseInt(v.slice(i, i + 2), 16)); saveSet(); });
$('stab').addEventListener('input', e => { T.stab = +e.target.value; $('stabv').textContent = e.target.value; saveSet(); });
$('stab').value = T.stab; $('stabv').textContent = T.stab;
$('stabm').value = T.stabMode; $('stabm').addEventListener('change', e => { T.stabMode = e.target.value; saveSet(); });
$('slay').onclick = () => selectLayer(act); $('mark').onclick = markSelection; $('markb').onclick = markBelow; $('automk').onclick = autoMarks; $('mkadd').onclick = () => addMark(false); $('mkshadow').onclick = () => addMark(true); $('mkname').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addMark(false); } });
$('sall').onclick = selectAll; $('snone').onclick = deselect; $('sinv').onclick = invertSel;

const pt = (e, r = cv.getBoundingClientRect()) => toDoc(e.clientX - r.left, e.clientY - r.top);
const mixP = (a, b, t) => a.length > 2 && b.length > 2 ? [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t] : [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
function chaikin(p, closed, it = 2) {
  for (let k = 0; k < it; k++) {
    const n = p.length; if (n < 3) return p; const o = []; if (!closed) o.push(p[0]);
    for (let i = 0; i < (closed ? n : n - 1); i++) { const a = p[i], b = p[(i + 1) % n]; o.push(mixP(a, b, .25), mixP(a, b, .75)); }
    if (!closed) o.push(p[n - 1]); p = o;
  }
  return p;
}
// ---------- stabilizer ----------
// 1) jitter filter: the 1€ filter (Casiez, Roussel, Vogel, CHI 2012) smooths strongly when the pen moves slowly and barely lags when it moves fast.
// 2) rubber band: the line point is pulled toward the pen like a spring; drawn fast it trails behind, but never further than the band length;
//    held still it keeps creeping in to the pen. Both grow with the Stabilizer value. 3) the finished line is smoothed once more (Chaikin).
function oneEuro(minCut, beta) {
  let x = null, dx = 0, t = 0; const a = (fc, dt) => { const r = 2 * Math.PI * fc * dt; return r / (r + 1); };
  return (v, ts) => { if (x === null) { x = v; t = ts; return v; } const dt = Math.max((ts - t) / 1000, 0.001); t = ts; dx += a(1, dt) * ((v - x) / dt - dx); x += a(minCut + beta * Math.abs(dx), dt) * (v - x); return x; };
}
// 0-10 as before; 11-30 is the heavy range (he asked for a line that feels weighted when pulled): longer band, much slower spring
const bandLen = () => T.stab <= 10 ? T.stab * 7 : 70 + (T.stab - 10) * 12, bandTau = () => T.stab <= 10 ? T.stab * 14 : 140 + (T.stab - 10) * 35; // screen px, ms
// ---------- pen pressure (brush, eraser, remove leftovers) ----------
// Each stroke point carries the pen pressure when the pen gives one. A reading of 0 while the pen is down, or no new
// reading at all (the line still catching up while the pen rests), keeps the last pressure instead; the value is
// smoothed (about 20 ms) so a sudden drop or jump cannot leave a full-size (or vanishing) dab. Mouse and finger = 1.
function prOf(ev, last) {
  if (!ev || ev.pointerType !== 'pen') return 1;
  const p = ev.pressure; return p > 0 && p <= 1 ? p : (last != null ? last : 0.5);
}
function prTick(now) { if (!I || I.prT == null) return; const dt = Math.max(0, now - (I.prt || now)); I.prt = now; I.prS += (I.prT - I.prS) * (1 - Math.exp(-dt / 20)); }
const ptP = (x, y) => I && I.usePr ? [x, y, Math.round(I.prS * 1000) / 1000] : [x, y];
function stabStart(e, r) {
  const q = { x: e.clientX - r.left, y: e.clientY - r.top }, mc = Math.max(0.8, 8 - T.stab * 0.7);
  Object.assign(I, { fx: oneEuro(mc, 0.004), fy: oneEuro(mc, 0.004), raw: { ...q }, P: { ...q }, B: { ...q }, last: { ...q }, t: e.timeStamp || performance.now(), tr: [{ ...q, s: 0 }], ts: 0, v: { x: 0, y: 0 } }); I.te = I.t;
  I.usePr = T.pressure && e.pointerType === 'pen' && ['brush', 'eraser', 'lefto'].includes(I.tool); I.prT = I.prS = prOf(e, null); I.prt = I.t;
  if (I.usePr && I.pts && I.pts.length === 1) I.pts[0] = [I.pts[0][0], I.pts[0][1], I.prS];
  I.fx(q.x, I.t); I.fy(q.y, I.t);
  const tick = () => { if (!I || I.kind !== 'stroke' || !I.B) return; const now = performance.now(); if (I.usePr) prTick(now); if (now - I.te > 16) { I.P = { x: I.fx(I.raw.x, now), y: I.fy(I.raw.y, now) }; } stabStep(now); requestDraw('tool'); requestAnimationFrame(tick); }; // the pen held still keeps feeding its position, so the line arrives there
  if (T.stab > 0) requestAnimationFrame(tick);
}
function stabInput(ev, r) {
  const ts = ev.timeStamp || performance.now(); I.te = ts; if (I.usePr) { I.prT = prOf(ev, I.prT); prTick(ts); } I.raw = { x: ev.clientX - r.left, y: ev.clientY - r.top };
  I.P = T.stab > 0 ? { x: I.fx(I.raw.x, ts), y: I.fy(I.raw.y, ts) } : { ...I.raw }; // shaking filtered first (1€), then the band
  stabStep(ts);
}
// Trail style (default, like the Clip Studio stabilizer in his video): the line tip runs along the path the pen has
// drawn, behind it in time, and catches up exponentially (time constant trailTau); the point it draws is an average
// of the path over a short stretch (trailWin px) around the tip, so wobble is smoothed but curves and hooks stay.
const trailTau = () => T.stab <= 10 ? T.stab * 12 : 120 + (T.stab - 10) * 18, trailWin = () => T.stab <= 10 ? 1 + T.stab * 1.5 : 16 + (T.stab - 10) * 1.2; // ms, screen px
function trailAt(tr, s) { // point on the path at arc length s
  let lo = 0, hi = tr.length - 1; if (s <= 0) return tr[0]; if (s >= tr[hi].s) return tr[hi];
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (tr[m].s <= s) lo = m; else hi = m; }
  const a = tr[lo], b = tr[hi], t = (s - a.s) / Math.max(1e-6, b.s - a.s); return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}
function trailPoint(s) { // the path averaged over a short stretch around s (triangle weights)
  const tr = I.tr, end = tr[tr.length - 1].s, W = Math.min(trailWin(), s, end - s); if (W < 0.5) return trailAt(tr, s);
  let x = 0, y = 0, ws = 0; for (let j = -4; j <= 4; j++) { const wt = 5 - Math.abs(j), p = trailAt(tr, s + j * W / 4); x += p.x * wt; y += p.y * wt; ws += wt; }
  return { x: x / ws, y: y / ws };
}
function trailStep(now, finish) {
  const tr = I.tr, P = I.P, l = tr[tr.length - 1];
  const d = Math.hypot(P.x - l.x, P.y - l.y); if (d >= 0.5) tr.push({ x: P.x, y: P.y, s: l.s + d });
  const end = tr[tr.length - 1].s; let s0 = I.ts || 0, s1;
  if (finish) s1 = end; else { const dt = Math.max(0, now - I.t); I.t = Math.max(I.t, now); s1 = end - Math.max(0, (end - s0) * Math.exp(-dt / Math.max(1, trailTau())) - dt * 0.12); } // plus a slow steady pull (120 px/s) so it really arrives
  for (let s = s0 + 2; s < s1; s += 2) { const q = toDoc(...Object.values(trailPoint(s))); I.pts.push(ptP(q.x, q.y)); } // follow every bend between frames
  I.ts = s1; const B = trailPoint(s1); I.B.x = B.x; I.B.y = B.y; I.lazy = toDoc(B.x, B.y); I.cur = toDoc(I.raw.x, I.raw.y);
  if (Math.hypot(B.x - I.last.x, B.y - I.last.y) >= 1.5 || finish) { I.pts.push(ptP(I.lazy.x, I.lazy.y)); I.last = { ...B }; }
}
// Weighted rubber band (default; he described Clip Studio's feel: pulled fast, the line is held back first, then
// chases along a steady path, ignoring the pen's shaking, and when the pen stops it comes in until it touches it).
// The line tip is a weight on a critically damped spring tied to the pen (second order: it starts from rest, so a
// sudden pull is held back first; shaking is filtered strongly; no overshoot). Higher levels = a softer spring and
// a heavier weight: the catch-up takes longer. Settling time 30 ms + 17 ms per level (level 10: 0.2 s, 30: 0.54 s).
const springW = () => 5.8 / ((30 + 17 * T.stab) / 1000); // rad/s
function springStep(now) {
  const B = I.B, P = I.P, om = springW(); let dt = Math.max(0, now - I.t); I.t = Math.max(I.t, now);
  if (!I.v) I.v = { x: 0, y: 0 }; const v = I.v;
  while (dt > 0) { const h = Math.min(dt, 2) / 1000; dt -= Math.min(dt, 2); // 2 ms steps (semi-implicit Euler, stable here)
    v.x += (om * om * (P.x - B.x) - 2 * om * v.x) * h; v.y += (om * om * (P.y - B.y) - 2 * om * v.y) * h; B.x += v.x * h; B.y += v.y * h; }
  // pen held still: once the weight is within 0.3 px and nearly at rest it snaps onto the pen, so the line really touches it
  if (Math.hypot(P.x - B.x, P.y - B.y) < 0.3 && Math.hypot(v.x, v.y) < 2 && Math.hypot(I.raw.x - P.x, I.raw.y - P.y) < 0.3) { B.x = P.x; B.y = P.y; v.x = v.y = 0; }
  I.lazy = toDoc(B.x, B.y); I.cur = toDoc(I.raw.x, I.raw.y);
  if (Math.hypot(B.x - I.last.x, B.y - I.last.y) >= 1.5 || (!v.x && !v.y && (B.x !== I.last.x || B.y !== I.last.y))) { I.pts.push(ptP(I.lazy.x, I.lazy.y)); I.last = { ...B }; }
}
function stabStep(now) {
  const B = I.B, P = I.P;
  if (T.stab > 0 && T.stabMode === 'spring') return springStep(now);
  if (T.stab > 0 && T.stabMode === 'trail') return trailStep(now, false);
  if (T.stab <= 0) { B.x = P.x; B.y = P.y; }
  else {
    let dt = Math.max(0, now - I.t); I.t = Math.max(I.t, now); const tau = bandTau(), L = bandLen();
    while (dt > 0) { const h = Math.min(dt, 8); dt -= h; const k = 1 - Math.exp(-h / tau); B.x += (P.x - B.x) * k; B.y += (P.y - B.y) * k; }
    const R = I.raw, dx = R.x - B.x, dy = R.y - B.y, d = Math.hypot(dx, dy); if (d > L) { const f = (d - L) / d; B.x += dx * f; B.y += dy * f; } // the band never stretches past its length from the pen itself
  }
  I.lazy = toDoc(B.x, B.y); I.cur = toDoc(I.raw.x, I.raw.y);
  if (Math.hypot(B.x - I.last.x, B.y - I.last.y) >= 1.5) { I.pts.push(ptP(I.lazy.x, I.lazy.y)); I.last = { ...B }; }
}
function stabFinish() { // let the band catch up with where the pen was lifted, so the line ends there
  if (T.stab <= 0 || !I.B) return; I.P = { ...I.raw };
  if (T.stabMode === 'trail') { trailStep(performance.now(), true); const e = toDoc(I.raw.x, I.raw.y); I.pts.push(ptP(e.x, e.y)); return; }
  if (T.stabMode === 'spring') { // keep the weight moving after the lift until it rests on the lift point: the line ends there along its own curve
    for (let i = 0; i < 2000 && (Math.hypot(I.P.x - I.B.x, I.P.y - I.B.y) > 0.5 || Math.hypot(I.v ? I.v.x : 0, I.v ? I.v.y : 0) > 5); i++) springStep(I.t + 8);
    const e = toDoc(I.raw.x, I.raw.y); I.pts.push(ptP(e.x, e.y)); return; }
  for (let i = 0; i < 1000 && Math.hypot(I.P.x - I.B.x, I.P.y - I.B.y) > 0.75; i++) stabStep(I.t + 16);
  const e = toDoc(I.raw.x, I.raw.y); I.pts.push(ptP(e.x, e.y));
}
function pickLayerAt(p) { // Ctrl+Shift+click: make the top visible layer that has a pixel here the active layer
  if (!D) return; let hit = null;
  const rec = (arr, vis) => { for (const n of arr) { if (hit) return; const v = vis && !n.hidden && (n.opacity ?? 255) > 0;
    if (n.kids) { rec(n.kids, v); continue; }
    if (!v || !n.c) continue; const x = Math.floor(p.x - n.x), y = Math.floor(p.y - n.y);
    if (x < 0 || y < 0 || x >= n.c.width || y >= n.c.height) continue;
    if (n.c.getContext('2d', { willReadFrequently: true }).getImageData(x, y, 1, 1).data[3] > 8) hit = n; } };
  rec(D.root, true);
  if (!hit) { status('No visible layer has a pixel there.'); return; }
  act = hit; picked = new Set([hit]);
  walk((m, arr, i, d, par) => { if (par && isDesc(hit, par)) par.open = true; }); // open folders so the row is visible
  list(); ui(); status('Active layer: ' + hit.name);
}
function activeLayer(forPaint) {
  if (!act || act.kids) { status('Choose a single layer first (click it in Layers).'); return null; }
  if (forPaint && act.hidden) { status('The active layer is hidden. Show it first.'); return null; }
  return act;
}
// two fingers on a touch screen (iPad): move, zoom and rotate the view; a stroke in progress is dropped
const touches = new Map(); let pinch = null, tap = null, pinch0 = null;
const two = () => { const [a, b] = [...touches.values()], r = cv.getBoundingClientRect(); return { mx: (a.x + b.x) / 2 - r.left, my: (a.y + b.y) / 2 - r.top, d: Math.hypot(a.x - b.x, a.y - b.y) || 1, ang: Math.atan2(b.y - a.y, b.x - a.x) }; };
function pinchStart() { const t = two(); pinch0 = { s: view.s, r: view.r, ox: view.ox, oy: view.oy }; pinch = { ...t, s0: view.s, r0: view.r, doc: toDoc(t.mx, t.my) }; I = null; if (poly && poly.pts.length <= 1) poly = null; requestDraw('tool'); }
function pinchMove() {
  const t = two(), P = pinch; view.s = clamp(P.s0 * t.d / P.d, 0.01, 32);
  let r = P.r0 + t.ang - P.ang; r = Math.atan2(Math.sin(r), Math.cos(r)); const q = Math.round(r / (Math.PI / 2)) * Math.PI / 2; if (Math.abs(r - q) < 0.07) r = q; // snaps to straight angles
  view.r = r; setO(P.doc, t.mx, t.my); zl(); requestDraw();
}
cv.addEventListener('pointerdown', e => { if (e.pointerType === 'touch' && I && I.kind === 'stroke' && I.ptype === 'pen') { e.stopImmediatePropagation(); return; }
  if (e.pointerType === 'touch') { touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    // quick taps with several fingers (like Procreate / Clip Studio on iPad): 2 fingers = undo, 3 fingers = redo
    if (touches.size === 1) { tap = { t0: performance.now(), max: 1, st: new Map(), moved: false }; pinch0 = null; } if (tap) { tap.max = Math.max(tap.max, touches.size); tap.st.set(e.pointerId, { x: e.clientX, y: e.clientY }); }
    if (touches.size === 2) { pinchStart(); e.stopImmediatePropagation(); } } }, true);
cv.addEventListener('pointermove', e => { if (touches.has(e.pointerId)) { touches.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (tap) { const p0 = tap.st.get(e.pointerId); if (p0 && Math.hypot(e.clientX - p0.x, e.clientY - p0.y) > 12) tap.moved = true; } if (pinch) { if (touches.size >= 2) pinchMove(); e.stopImmediatePropagation(); } } }, true);
const touchEnd = e => { if (!touches.has(e.pointerId)) return; touches.delete(e.pointerId);
  if (pinch) { e.stopImmediatePropagation(); if (touches.size < 2) pinch = null; if (!touches.size) I = null; }
  if (!touches.size && tap) { const t = tap; tap = null;
    if (e.type === 'pointerup' && !t.moved && (t.max === 2 || t.max === 3) && performance.now() - t.t0 < 400) {
      if (pinch0) { Object.assign(view, pinch0); requestDraw(); } // a tap is not a zoom: put the view back exactly
      e.stopImmediatePropagation(); I = null; if (t.max === 2) { undo(); status('Undo (two-finger tap).'); } else { redo(); status('Redo (three-finger tap).'); } } } };
cv.addEventListener('pointerup', touchEnd, true); cv.addEventListener('pointercancel', touchEnd, true);
cv.addEventListener('pointerdown', e => {
  if (!D || pinch) return; const p = pt(e); hover = p;
  if (picking) { pickColour(p); return; }
  try { cv.setPointerCapture(e.pointerId); } catch (er) {}
  if (I) return; // another pointer (a palm, a second finger) while drawing
  if (spaceDown && e.button === 0 && (e.ctrlKey || e.metaKey)) { const r = cv.getBoundingClientRect(); I = { kind: 'zoom', pid: e.pointerId, sx: e.clientX, sy: e.clientY, s0: view.s, cx: e.clientX - r.left, cy: e.clientY - r.top, out: e.altKey, moved: false }; return; }
  if (spaceDown && e.button === 0 && e.shiftKey) { const [cx, cy] = centre(), r = cv.getBoundingClientRect(); I = { kind: 'rot', pid: e.pointerId, cx, cy, a0: Math.atan2(e.clientY - r.top - cy, e.clientX - r.left - cx), r0: view.r, doc: toDoc(cx, cy) }; return; }
  if (!spaceDown && e.button === 0 && (e.ctrlKey || e.metaKey) && e.shiftKey) { pickLayerAt(p); I = null; return; }
  if (spaceDown || T.tool === 'hand' || e.button === 1 || (T.penOnly && e.pointerType === 'touch')) { I = { kind: 'pan', pid: e.pointerId, sx: e.clientX, sy: e.clientY, ox: view.ox, oy: view.oy }; $('stage').classList.add('panning'); return; }
  if (e.button !== 0) return;
  const mode = e.shiftKey ? 'add' : e.altKey ? 'sub' : T.mode;
  const t = T.tool;
  if (t === 'brush' || t === 'eraser' || t === 'lefto') { if (!activeLayer(true)) return; }
  if (t === 'lasso' || t === 'selpen' || t === 'brush' || t === 'eraser' || t === 'lefto') { I = { kind: 'stroke', pid: e.pointerId, ptype: e.pointerType, tool: t, mode, pts: [[p.x, p.y]], lazy: { x: p.x, y: p.y }, cur: p }; stabStart(e, cv.getBoundingClientRect()); }
  else if (t === 'rect') I = { kind: 'rect', pid: e.pointerId, mode, a: p, b: p };
  else if (t === 'poly') polyClick(p, mode, e);
  requestDraw('tool');
});
cv.addEventListener('pointermove', e => {
  if (!D || (I && e.pointerId !== I.pid)) return; const r = cv.getBoundingClientRect(); hover = pt(e, r);
  if (I && I.kind === 'pan') { view.ox = I.ox + e.clientX - I.sx; view.oy = I.oy + e.clientY - I.sy; requestDraw(); return; }
  if (I && I.kind === 'zoom') { const dx = e.clientX - I.sx, dy = e.clientY - I.sy; if (Math.abs(dx) + Math.abs(dy) > 3) I.moved = true; if (I.moved) zoomAt(I.s0 * Math.exp((dx - dy) * 0.006), I.cx, I.cy); return; }
  if (I && I.kind === 'rot') { let a = I.r0 + Math.atan2(e.clientY - r.top - I.cy, e.clientX - r.left - I.cx) - I.a0; a = Math.atan2(Math.sin(a), Math.cos(a)); const q = Math.round(a / (Math.PI / 2)) * Math.PI / 2; if (Math.abs(a - q) < 0.07) a = q; view.r = a; setO(I.doc, I.cx, I.cy); zl(); requestDraw(); return; }
  if (I && I.kind === 'stroke') { let evs = e.getCoalescedEvents ? e.getCoalescedEvents() : []; if (!evs.length) evs = [e]; for (const ev of evs) stabInput(ev, r); }
  else if (I && I.kind === 'rect') I.b = hover;
  requestDraw('tool');
});
cv.addEventListener('pointerleave', () => { hover = null; requestDraw('tool'); });
const endPointer = e => {
  if (!I || e.pointerId !== I.pid) return; if (I.kind === 'stroke') stabFinish(); const it = I; I = null; $('stage').classList.remove('panning');
  if (it.kind === 'zoom' && !it.moved) zoomAt(view.s * (it.out ? 1 / 1.25 : 1.25), it.cx, it.cy);
  if (it.kind === 'stroke') finishStroke(it);
  else if (it.kind === 'rect') {
    const x = Math.min(it.a.x, it.b.x), y = Math.min(it.a.y, it.b.y), w = Math.abs(it.a.x - it.b.x), h = Math.abs(it.a.y - it.b.y);
    if (w * view.s < 3 || h * view.s < 3) { if (it.mode === 'new') deselect(); }
    else addSel({ t: 'poly', pts: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] }, it.mode);
  }
  requestDraw(['pan', 'zoom', 'rot'].includes(it.kind) ? 'all' : 'tool');
};
cv.addEventListener('pointerup', endPointer); cv.addEventListener('pointercancel', () => { I = null; requestDraw('tool'); });
function finishStroke(it) {
  let pts = it.pts; const closed = it.tool === 'lasso';
  if (T.stab > 0 && pts.length > 3) pts = chaikin(pts, closed);
  if (it.tool === 'lasso') {
    let len = 0; for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (pts.length < 3 || len * view.s < 8) { if (it.mode === 'new') deselect(); return; }
    addSel({ t: 'poly', pts }, it.mode);
  } else if (it.tool === 'selpen') addSel({ t: 'line', pts, r: T.size.selpen / 2 }, it.mode);
  else if (it.tool === 'lefto') leftoverErase(pts, T.size.lefto);
  else paintStroke(pts, T.size[it.tool], it.tool === 'eraser');
}
function polyClick(p, mode, e) {
  if (!poly) { poly = { pts: [[p.x, p.y]], mode }; return; }
  const f = poly.pts[0];
  if (e.detail >= 2 || (poly.pts.length >= 3 && Math.hypot(p.x - f[0], p.y - f[1]) * view.s < 10)) return closePoly();
  poly.pts.push([p.x, p.y]);
}
function closePoly() { if (!poly) return; const pp = poly; poly = null; if (pp.pts.length >= 3) addSel({ t: 'poly', pts: pp.pts }, pp.mode); requestDraw('tool'); }
cv.addEventListener('wheel', e => { if (!D) return; e.preventDefault(); const r = cv.getBoundingClientRect(); zoomAt(view.s * Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top); }, { passive: false });

function drawTool(s, dpr) {
  const M = mat(s); ctx.setTransform(...M); const px = 1 / s;
  const mark = (x, y, rad) => { const X = M[0] * x + M[2] * y + M[4], Y = M[1] * x + M[3] * y + M[5], R = rad * s + 4 * dpr; // remember what was drawn, so the next frame only clears that
    const b = { x: Math.floor(X - R), y: Math.floor(Y - R), w: Math.ceil(2 * R) + 1, h: Math.ceil(2 * R) + 1 }; toolBox = toolBox ? union(toolBox, b) : b; };
  const markAll = (pts, rad) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const q of pts) { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }
    if (x0 <= x1) { mark(x0, y0, rad); mark(x1, y1, rad); mark(x0, y1, rad); mark(x1, y0, rad); } };
  const line = (pts, closed, dash) => { if (!pts.length) return; ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (const q of pts) ctx.lineTo(q[0], q[1]); if (closed) ctx.closePath();
    ctx.setLineDash([]); ctx.lineWidth = 3 * px * dpr; ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.stroke(); ctx.lineWidth = 1.4 * px * dpr; ctx.strokeStyle = '#6a4fb0'; if (dash) ctx.setLineDash([5 * px * dpr, 4 * px * dpr]); ctx.stroke(); ctx.setLineDash([]); };
  if (I && I.kind === 'stroke') {
    const pts = I.pts.concat([[I.lazy.x, I.lazy.y]]); markAll(pts.concat(I.cur ? [[I.cur.x, I.cur.y]] : []), I.tool === 'lasso' ? 0 : T.size[I.tool] / 2);
    if (I.tool === 'lasso') line(pts, false, false);
    else {
      ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (const q of pts) ctx.lineTo(q[0], q[1]); if (pts.length === 1) ctx.lineTo(pts[0][0] + .01, pts[0][1]);
      ctx.lineCap = ctx.lineJoin = 'round'; ctx.lineWidth = T.size[I.tool];
      ctx.strokeStyle = I.tool === 'brush' ? hex(T.color) : I.tool === 'eraser' || I.tool === 'lefto' ? 'rgba(255,255,255,.85)' : 'rgba(124,182,230,.55)';
      if (I.tool === 'selpen' && I.mode === 'sub') ctx.strokeStyle = 'rgba(217,119,159,.5)';
      ctx.stroke();
    }
    if (T.stab > 0 && I.cur) { ctx.beginPath(); ctx.moveTo(I.lazy.x, I.lazy.y); ctx.lineTo(I.cur.x, I.cur.y); ctx.lineWidth = 1 * px * dpr; ctx.strokeStyle = 'rgba(106,79,176,.6)'; ctx.stroke(); }
  }
  if (I && I.kind === 'rect') { const a = I.a, b = I.b; markAll([[a.x, a.y], [b.x, b.y]], 0); line([[a.x, a.y], [b.x, a.y], [b.x, b.y], [a.x, b.y]], true, true); }
  if (poly) { markAll(hover ? poly.pts.concat([[hover.x, hover.y]]) : poly.pts, 6 * px * dpr);
    line(hover ? poly.pts.concat([[hover.x, hover.y]]) : poly.pts, false, true);
    const f = poly.pts[0]; ctx.beginPath(); ctx.arc(f[0], f[1], 5 * px * dpr, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = 1.5 * px * dpr; ctx.strokeStyle = '#6a4fb0'; ctx.stroke();
  }
  const c = I && I.kind === 'stroke' ? I.lazy : hover;
  if (c && hasSize(T.tool) && !spaceDown && !picking) { mark(c.x, c.y, Math.max(T.size[T.tool] / 2, 1.5 * px));
    ctx.beginPath(); ctx.arc(c.x, c.y, Math.max(T.size[T.tool] / 2, 1.5 * px), 0, 7); ctx.lineWidth = 2.5 * px * dpr; ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.stroke(); ctx.lineWidth = 1.2 * px * dpr; ctx.strokeStyle = '#6a4fb0'; ctx.stroke();
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

// ---------- painting (marker brush, eraser) ----------
function ensureCovers(L, b) { // grow a layer's canvas when painting outside it
  if (!L.c) { L.c = cpu(b.w, b.h); L.x = b.x; L.y = b.y; return; }
  const u = union(rectOf(L), b); if (u.x === L.x && u.y === L.y && u.w === L.c.width && u.h === L.c.height) return;
  const n = cpu(u.w, u.h); g2(n).drawImage(L.c, L.x - u.x, L.y - u.y); L.c = n; L.x = u.x; L.y = u.y;
}
function paintStroke(pts, size, erase) {
  const L = activeLayer(true); if (!L) return;
  if (erase && !L.c) return;
  let b = null; for (const [x, y] of pts) b = union(b, { x: x - size / 2 - 2, y: y - size / 2 - 2, w: size + 4, h: size + 4 });
  b = inter(roundR(b), erase ? rectOf(L) : { x: 0, y: 0, w: D.w, h: D.h }); if (!b) return;
  edit(erase ? 'Erase' : 'Marker brush', pix => {
    if (!erase) ensureCovers(L, b);
    grab(pix, L, b);
    const g = g2(L.c); g.save(); g.translate(-L.x, -L.y); g.lineCap = g.lineJoin = 'round'; g.lineWidth = size;
    g.globalCompositeOperation = erase ? 'destination-out' : 'source-over'; g.strokeStyle = g.fillStyle = erase ? '#000' : hex(markLayer(L) ? markColour(L) : T.color);
    if (pts[0].length > 2) { // pen pressure: round dabs along the stroke, each sized by the (smoothed) pressure at that point
      for (let i = 0; i < pts.length; i++) { const p1 = pts[i], p0 = pts[Math.max(0, i - 1)], r1 = size / 2 * Math.max(0.05, p1[2]), stp = Math.max(0.5, r1 * 0.2), n = i ? Math.max(1, Math.ceil(Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) / stp)) : 1;
        for (let j = i ? 1 : 0; j <= n; j++) { const t = i ? j / n : 0, r = size / 2 * Math.max(0.05, p0[2] + (p1[2] - p0[2]) * t); g.beginPath(); g.arc(p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t, r, 0, Math.PI * 2); g.fill(); } }
    } else { g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (const q of pts) g.lineTo(q[0], q[1]); if (pts.length === 1) g.lineTo(pts[0][0] + .01, pts[0][1]); g.stroke(); }
    g.restore(); touchC(L.c);
  });
}

// ---------- remove leftovers (a background eraser) ----------
// Each brush dab samples a colour (once at the start of the stroke, or under every dab) and erases only pixels of the
// active layer close to it: within the tolerance (RGB distance, 100% = any colour), fading out by the hardness near
// the tolerance and near the brush edge. Contiguous: only matching pixels connected to the dab centre (a flood from
// there). Protect: pixels close to the protected colour are never touched. One stroke = one undo step.
function leftoverErase(pts, size) {
  const L = activeLayer(true); if (!L || !L.c || !pts.length) return;
  const R0 = size / 2; let b = null; for (const q of pts) { const R = R0 * (q[2] != null ? Math.max(0.05, q[2]) : 1); b = union(b, { x: q[0] - R - 2, y: q[1] - R - 2, w: 2 * R + 4, h: 2 * R + 4 }); }
  b = inter(roundR(b), rectOf(L)); if (!b) return;
  const o = T.lo, tol = o.tol / 100 * 441.7, hard = Math.min(0.999, o.hard / 100), pc = o.pcol, ptol = Math.max(18, tol * 0.6);
  let erased = 0;
  edit('Remove leftovers', pix => {
    grab(pix, L, b);
    const g = g2(L.c), lx = b.x - L.x, ly = b.y - L.y, id = g.getImageData(lx, ly, b.w, b.h), d = id.data, w = b.w, h = b.h;
    const dist = (k, c) => { const dr = d[k * 4] - c[0], dg = d[k * 4 + 1] - c[1], db = d[k * 4 + 2] - c[2]; return Math.sqrt(dr * dr + dg * dg + db * db); };
    const at = (x, y) => { x = Math.round(x - b.x); y = Math.round(y - b.y); return x >= 0 && y >= 0 && x < w && y < h ? y * w + x : -1; };
    let samp = null; { const k0 = at(pts[0][0], pts[0][1]); if (k0 >= 0 && d[k0 * 4 + 3]) samp = [d[k0 * 4], d[k0 * 4 + 1], d[k0 * 4 + 2]]; }
    const seen = new Int32Array(w * h).fill(-1), gone = new Uint8Array(w * h); let dabId = 0;
    const dab = (cx, cy, R) => {
      const kc = at(cx, cy); if (kc < 0) return;
      let s = samp; if (o.samp === 'cont' || !s) { if (!d[kc * 4 + 3]) return; s = [d[kc * 4], d[kc * 4 + 1], d[kc * 4 + 2]]; if (!samp) samp = s; }
      const x0 = Math.max(0, Math.floor(cx - b.x - R)), x1 = Math.min(w - 1, Math.ceil(cx - b.x + R)), y0 = Math.max(0, Math.floor(cy - b.y - R)), y1 = Math.min(h - 1, Math.ceil(cy - b.y + R));
      const ccx = cx - b.x, ccy = cy - b.y, id2 = ++dabId;
      const amount = k => { if (!d[k * 4 + 3]) return 0; if (o.prot && dist(k, pc) <= ptol) return 0; const dc = dist(k, s); if (dc > tol) return 0;
        const x = k % w, y = (k / w) | 0, rr = Math.hypot(x - ccx, y - ccy); if (rr > R) return 0;
        const cw = dc <= tol * hard ? 1 : (tol - dc) / (tol * (1 - hard) || 1), rw = rr <= R * hard ? 1 : (R - rr) / (R * (1 - hard) || 1); return Math.max(0, Math.min(1, cw * rw)); };
      const apply = k => { const a = amount(k); if (a > 0) { const na = Math.round(d[k * 4 + 3] * (1 - a)); if (na !== d[k * 4 + 3]) { d[k * 4 + 3] = na; erased++; gone[k] = 1; } } };
      if (o.cont) { // flood from the centre through matching pixels inside the brush circle (and through what this stroke already erased)
        const pass = k => amount(k) > 0 || gone[k];
        if (!pass(kc)) return; // the centre is on another colour: nothing to flood
        const st = [kc]; seen[kc] = id2;
        while (st.length) { const k = st.pop(); if (!pass(k)) continue; const x = k % w, y = (k / w) | 0; if (Math.hypot(x - ccx, y - ccy) > R) continue; apply(k);
          for (const p of [x > x0 ? k - 1 : -1, x < x1 ? k + 1 : -1, y > y0 ? k - w : -1, y < y1 ? k + w : -1]) if (p >= 0 && seen[p] !== id2) { seen[p] = id2; st.push(p); } }
      } else for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) apply(y * w + x);
    };
    // dabs every quarter of the brush radius along the stroke (the brush size follows pen pressure when there is one)
    for (let i = 0; i < pts.length; i++) {
      const p1 = pts[i], p0 = pts[Math.max(0, i - 1)], len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      const R1 = R0 * (p1[2] != null ? Math.max(0.05, p1[2]) : 1), stp = Math.max(1, R1 * 0.25), n = i ? Math.max(1, Math.ceil(len / stp)) : 1;
      for (let j = i ? 1 : 0; j <= n; j++) { const t = i ? j / n : 0, pr0 = p0[2] != null ? p0[2] : 1, pr1 = p1[2] != null ? p1[2] : 1; dab(p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t, R0 * Math.max(0.05, pr0 + (pr1 - pr0) * t)); }
    }
    if (!erased) return false; // nothing matched: no undo step
    g.putImageData(id, lx, ly); touchC(L.c);
  });
  if (!erased) status('Nothing erased: no pixels close to the sampled colour under the brush (raise the tolerance, or start the stroke on the colour to remove).');
}

// ---------- cut ----------
function alphaBox(c) {
  const w = c.width, h = c.height, d = g2(c).getImageData(0, 0, w, h).data; let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) { const o = y * w * 4; for (let x = 0; x < w; x++) if (d[o + x * 4 + 3]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; } }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
function markIn(pix, L, ops) { // paint the marker inside the selection, only where the layer has pixels (alpha kept)
  const r = inter(selBox(ops), rectOf(L)); if (!r) return false;
  const m = selMask(r, ops), mc = cpu(r.w, r.h), mg = g2(mc);
  mg.fillStyle = hex(T.color); mg.fillRect(0, 0, r.w, r.h); mg.globalCompositeOperation = 'destination-in'; mg.drawImage(m, 0, 0);
  mg.globalCompositeOperation = 'destination-in'; mg.drawImage(L.c, L.x - r.x, L.y - r.y); // keep only where the layer has pixels
  if (!alphaBox(mc)) return false;
  grab(pix, L, r);
  const lg = g2(L.c); lg.globalCompositeOperation = 'source-atop'; lg.drawImage(mc, r.x - L.x, r.y - L.y); lg.globalCompositeOperation = 'source-over'; touchC(L.c);
  return true;
}
function markSelection() {
  if (!D) return; const L = activeLayer(false); if (!L) return;
  if (!L.c) return status('"' + L.name + '" is empty.');
  if (!D.sel.length) return status('Select an area first (or Ctrl+click a layer thumbnail to select that layer).');
  if (edit('Marker in selection', pix => markIn(pix, L, D.sel))) status(`Painted the marker ${hex(T.color)} in the selection on "${L.name}".`);
  else status('The selection does not cover any pixels of "' + L.name + '". Is the right layer active?');
}
function layerBelow(L) { // the next layer under L in the stack, skipping folders, hidden and clipped layers
  const all = layers(); for (let i = all.indexOf(L) + 1; i < all.length; i++) { const n = all[i]; if (!n.hidden && !n.clip && n.c) return n; } return null;
}
function markBelow() {
  if (!D) return; const parts = pickedTop().filter(n => !n.kids && n.c);
  if (!parts.length) return status('Choose the part layer(s) you already cut (the ones on top).');
  const done = [], miss = [];
  edit('Mark layer below', pix => {
    for (const P of parts) { const B = layerBelow(P); if (B && markIn(pix, B, [{ ...layerOp(P), m: 'add' }])) done.push(`"${P.name}" → "${B.name}"`); else miss.push(P.name); }
    if (!done.length) return false;
  });
  status(done.length ? `Marked ${hex(T.color)} under ${done.join(', ')}.` + (miss.length ? ' Nothing to mark below: ' + miss.join(', ') + '.' : '') + ' Wrong layer? Undo, then use Fill selection with marker on the right one.'
    : 'Nothing to mark: the layer below does not overlap ' + miss.join(', ') + '.');
}
function partName(L) { const names = new Set(layers().map(l => l.name)); let k = 1, n = L.name + ' part'; while (names.has(n)) n = L.name + ' part ' + (++k); return n; }
async function cut() {
  if (!D) return; const L = activeLayer(false); if (!L) return;
  if (!L.c) return status('"' + L.name + '" is empty.');
  if (!D.sel.length) return status('Select a part first (Lasso, Polygon, Rectangle or Selection pen).');
  const r = inter(selBox(), rectOf(L)); if (!r) return status('The selection does not touch "' + L.name + '".');
  const m = selMask(r);
  const P = cpu(r.w, r.h), pg = g2(P); pg.drawImage(L.c, r.x - L.x, r.y - L.y, r.w, r.h, 0, 0, r.w, r.h); pg.globalCompositeOperation = 'destination-in'; pg.drawImage(m, 0, 0); pg.globalCompositeOperation = 'source-over';
  const bb = alphaBox(P); if (!bb) return status('Nothing of "' + L.name + '" is inside the selection. Is the right layer active?');
  const part = cpu(bb.w, bb.h); g2(part).drawImage(P, -bb.x, -bb.y);
  const name = $('pname').value.trim() || partName(L), auto = T.autoPatch;
  let res = null;
  if (auto) { showBusy('Cutting "' + name + '" and patching "' + L.name + '"…'); await tick(); }
  edit(auto ? 'Cut + patch' : 'Cut', pix => {
    grab(pix, L, r);
    const mc = cpu(r.w, r.h), mg = g2(mc); mg.fillStyle = hex(T.color); mg.fillRect(0, 0, r.w, r.h); mg.globalCompositeOperation = 'destination-in'; mg.drawImage(m, 0, 0);
    const lg = g2(L.c); lg.globalCompositeOperation = 'source-atop'; lg.drawImage(mc, r.x - L.x, r.y - L.y); lg.globalCompositeOperation = 'source-over'; touchC(L.c);
    const N = newLayer(name, part, r.x + bb.x, r.y + bb.y, { opacity: L.opacity, blend: L.blend, clip: L.clip });
    const w = where(L); w.arr.splice(w.i, 0, N);
    D.sel = [];
    if (auto) { try { res = patchLayer(L, pix); } catch (e) { console.error(e); res = 'err'; } }
  });
  if (auto) hideBusy();
  $('pname').value = '';
  if (!auto) status(`Cut "${name}" from "${L.name}". The hole in "${L.name}" is marked ${hex(T.color)}. Select the next part, or click Patch marked areas when done.`);
  else if (res === 'ok') status(`Cut "${name}" and patched the hole in "${L.name}". One Ctrl+Z undoes both. Select the next part.`);
  else status(`Cut "${name}" from "${L.name}", but the hole could not be patched (nothing left on "${L.name}" to take colour from), so it stays marked ${hex(T.color)}.`);
}


// ---------- marking parts in the page (for the From marks tab) ----------
// A mark is a layer in the MARKS folder (or SHADOW for cast shadows). On a mark layer the selection tools paint
// instead of selecting: Lasso / Polygon / Rectangle / Selection pen fill the mark with its colour, Subtract (or Alt)
// erases. The brush paints in the mark's colour. Order and names are the normal layer list (drag, ↑ ↓, double-click).
const MARK_COLS = [[255, 99, 132], [54, 162, 235], [255, 206, 86], [75, 192, 120], [153, 102, 255], [255, 159, 64], [0, 200, 200], [230, 90, 220], [140, 200, 60], [255, 120, 90], [90, 120, 255], [200, 160, 100]];
function folderOf(n) { const w = n && where(n); return w ? w.parent : null; }
function insideF(n, test) { for (let p = folderOf(n); p; p = folderOf(p)) if (test(p)) return p; return null; }
const markLayer = L => !!L && !L.kids && !!(insideF(L, isMarks) || insideF(L, isShadow));
function markColour(L) {
  if (L.mc) return L.mc;
  if (insideF(L, isShadow)) return (L.mc = [70, 40, 110]);
  if (L.c) { const d = g2(L.c).getImageData(0, 0, L.c.width, L.c.height).data; for (let k = 0; k < d.length; k += 4 * 97) if (d[k + 3] > 200) return (L.mc = [d[k], d[k + 1], d[k + 2]]); }
  const used = new Set(leavesOf(findMarks()).map(l => l.mc && l.mc.join())); return (L.mc = MARK_COLS.find(c => !used.has(c.join())) || MARK_COLS[Math.floor(Math.random() * MARK_COLS.length)]);
}
function paintMark(op, erase) {
  const L = act; if (L.hidden) return status('The mark "' + L.name + '" is hidden. Show it first.');
  const pad = op.t === 'line' ? op.r + 2 : 2; let b = null; for (const [x, y] of op.pts) b = union(b, { x: x - pad, y: y - pad, w: 2 * pad, h: 2 * pad });
  b = inter(roundR(b), erase ? rectOf(L) : { x: 0, y: 0, w: D.w, h: D.h }); if (!b) return;
  edit(erase ? 'Erase mark' : 'Mark', pix => {
    if (!erase) ensureCovers(L, b);
    grab(pix, L, b);
    const g = g2(L.c); g.save(); g.translate(-L.x, -L.y); g.lineCap = g.lineJoin = 'round';
    g.globalCompositeOperation = erase ? 'destination-out' : 'source-over'; g.fillStyle = g.strokeStyle = erase ? '#000' : hex(markColour(L));
    if (op.t === 'poly') g.fill(pathOf(op), 'nonzero'); else { g.lineWidth = op.r * 2; g.stroke(pathOf(op)); }
    g.restore(); touchC(L.c);
  });
}
function addMark(shadow) {
  if (!D) return; cancelTool();
  const test = shadow ? isShadow : isMarks, name0 = $('mkname').value.trim();
  let F = findFolder(test), L;
  edit(shadow ? 'New shadow mark' : 'New mark', () => {
    if (!F) { F = newGroup(shadow ? 'SHADOW' : 'MARKS', [], { opacity: 128 }); const M = findMarks(); if (shadow && M) { const w = where(M); w.arr.splice(w.i + 1, 0, F); } else D.root.unshift(F); }
    const n = leavesOf(F).length + 1, names = new Set(layers().map(l => l.name));
    let name = name0 || (shadow ? 'Shadow ' + n : 'Part ' + n); if (!name0) { let k = n; while (names.has(name)) name = (shadow ? 'Shadow ' : 'Part ') + (++k); }
    L = newLayer(name, null, 0, 0);
    const inF = act && insideF(act, test) === F && !act.kids; if (inF) { const w = where(act); w.arr.splice(w.i + 1, 0, L); } else F.kids.push(L); // new marks go behind the active one (he usually marks front to back)
    F.hidden = false; F.open = true; act = L; picked = new Set([L]);
  });
  markColour(L); $('mkname').value = ''; if (!isSelTool(T.tool) && T.tool !== 'brush' && T.tool !== 'eraser') setTool('lasso');
  status(`Mark "${L.name}" added. Draw around the part with the Lasso (or paint with the brush): on a mark layer the selection tools paint the mark. Subtract or Alt erases. It goes behind the selected mark; use ↑ ↓ in Layers to move it.`);
}

// ---------- auto cut from a MARKS folder ----------
// He paints one rough mark per part in a folder named MARKS (layer name = part name, top layer = front part, each
// mark covers the whole part, the hidden bit too); optionally a folder SHADOW with marks over cast shadows to remove.
// The art is every other visible layer, minus a flat background ("paper"). AutoMarks gives every visible pixel to a
// part (areas closed by lines, decided by marks and colours), then each part gets its own layer and the bit hidden
// behind the parts in front is patched. Everything before goes into a hidden folder; one undo reverts it all.
const isMarks = n => !!n.kids && /^marks?$/i.test(n.name.trim());
const isShadow = n => !!n.kids && /^(shadows?|shade|cast ?shadows?)$/i.test(n.name.trim());
function findFolder(f) { let r = null; walk(n => { if (!r && f(n)) { r = n; return false; } }); return r; }
const findMarks = () => findFolder(isMarks);
function leavesOf(F) { const o = []; const rec = arr => { for (const n of arr) { if (n.hidden) continue; if (n.kids) rec(n.kids); else if (n.c) o.push(n); } }; if (F) rec(F.kids); return o; }
// a flat background (white paper and the like) is not art: the bottom visible layer, covering the whole canvas, one colour
function findPaper(skip) {
  let last = null; const rec = arr => { for (const n of arr) { if (n.hidden || skip.includes(n)) continue; if (n.kids) rec(n.kids); else if (n.c) last = n; } }; rec(D.root);
  if (!last || last.x > 0 || last.y > 0 || last.x + last.c.width < D.w || last.y + last.c.height < D.h) return null;
  const d = g2(last.c).getImageData(0, 0, last.c.width, last.c.height).data, n = d.length / 4, step = Math.max(1, Math.floor(n / 4000));
  let r0 = -1, g0 = 0, b0 = 0;
  for (let k = 0; k < n; k += step) { const j = k * 4; if (d[j + 3] < 250) return null; if (r0 < 0) { r0 = d[j]; g0 = d[j + 1]; b0 = d[j + 2]; continue; }
    if (Math.abs(d[j] - r0) > 12 || Math.abs(d[j + 1] - g0) > 12 || Math.abs(d[j + 2] - b0) > 12) return null; }
  return last;
}
function alphaCrop(L, s, w, h) { // a layer's alpha (>64) at scale s, cropped to the canvas: { x, y, w, h, m }
  const x0 = Math.max(0, Math.floor(L.x * s)), y0 = Math.max(0, Math.floor(L.y * s)), x1 = Math.min(w, Math.ceil((L.x + L.c.width) * s)), y1 = Math.min(h, Math.ceil((L.y + L.c.height) * s));
  if (x1 <= x0 || y1 <= y0) return null;
  const t = cpu(x1 - x0, y1 - y0), tg = g2(t); tg.drawImage(L.c, L.x * s - x0, L.y * s - y0, L.c.width * s, L.c.height * s);
  const a = tg.getImageData(0, 0, x1 - x0, y1 - y0).data, m = new Uint8Array((x1 - x0) * (y1 - y0)); for (let k = 0; k < m.length; k++) m[k] = a[k * 4 + 3] > 64 ? 1 : 0;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0, m };
}
async function autoMarks() {
  if (!D) return; cancelTool();
  const M = findMarks();
  if (!M) return status('Make a folder named MARKS first (or use + Part): one layer per part, painted over the whole part (the hidden bit too). Layer name = part name, top layer = front.');
  const allParts = leavesOf(M);
  if (!allParts.length) return status('The MARKS folder has no visible layers with paint on them.');
  const S = findFolder(isShadow), shadows = leavesOf(S), paper = findPaper([M, S].filter(Boolean));
  const exact = T.amEdge === 'exact', W = D.w, H = D.h, N = W * H, docR = { x: 0, y: 0, w: W, h: H };
  const base = n => n !== M && n !== S && n !== paper && visN(n);
  // A folder inside MARKS named like a layer (or folder) of the art holds the marks for that layer only: those marks
  // cut and patch just that layer, without merging it with the rest (e.g. a separate "Mask" layer over the character).
  const key = t => t.trim().toLowerCase(), byName = new Map(), order = new Map(); let pos = 0;
  const rec = arr => { for (const n of arr) { if (n === M || n === S) continue; order.set(n, pos++); const k = key(n.name); if (!byName.has(k)) byName.set(k, []); byName.get(k).push(n); if (n.kids) rec(n.kids); } }; rec(D.root);
  const groups = [], targeted = new Set();
  for (const sub of M.kids) { if (!sub.kids || sub.hidden) continue; const t = byName.get(key(sub.name)); if (!t) continue; const ps = leavesOf(sub); if (!ps.length) continue; groups.push({ name: t[0].name, targets: t, parts: ps }); t.forEach(x => targeted.add(x)); }
  const inSet = (n, set) => { for (let p = n; p; p = folderOf(p)) if (set.has(p)) return true; return false; };
  // Shadows work the same way: a folder inside SHADOW named like a layer holds the shadows for that layer's group.
  const groupShadows = new Map(), takenSh = new Set();
  if (S) for (const sub of S.kids) { if (!sub.kids || sub.hidden) continue; const g = groups.find(g => key(g.name) === key(sub.name)); if (!g) continue; const ls = leavesOf(sub); groupShadows.set(g, [...(groupShadows.get(g) || []), ...ls]); ls.forEach(l => takenSh.add(l)); }
  const mainShadows = shadows.filter(l => !takenSh.has(l));
  const grouped = new Set(groups.flatMap(g => g.parts)), restParts = allParts.filter(p => !grouped.has(p));
  const total = allParts.length;
  showBusy('Reading the art and ' + total + ' marks…'); await tick();
  // one group of marks cut from one piece of art (notM says which layers are that art)
  const cutGroup = async (parts, notM, shadows, gname, P0, P1) => {
    const nM = parts.length;
      // 1. the art (every visible layer except marks and a flat background), at full size
      const ac = cpu(W, H), ag = g2(ac); renderNodes(ag, D.root, { s: 1, ox: 0, oy: 0, mode: 'full', vis: notM });
      const art = ag.getImageData(0, 0, W, H).data;
      let any = false; for (let k = 3; k < art.length; k += 4) if (art[k] > 20) { any = true; break; }
      if (!any) return null;
      const cropArt = r => { const o = new Uint8ClampedArray(r.w * r.h * 4); for (let y = 0; y < r.h; y++) o.set(art.subarray(((r.y + y) * W + r.x) * 4, ((r.y + y) * W + r.x + r.w) * 4), y * r.w * 4); return o; };
      const maskCrop = (Ls, r) => { const mc = cpu(r.w, r.h), mg = g2(mc); for (const L of Ls) mg.drawImage(L.c, L.x - r.x, L.y - r.y); const d = mg.getImageData(0, 0, r.w, r.h).data, m = new Uint8Array(r.w * r.h); for (let k = 0; k < m.length; k++) m[k] = d[k * 4 + 3] > 64 ? 1 : 0; return m; };
      // sizes scale with the canvas (tuned on his 3800 x 5000 models)
      const big = Math.max(W, H), lineW = Math.max(2, Math.round(big * 0.0016)), reach = Math.max(4, Math.round(big * (T.amReach ?? 0.6) / 100));
      const shrink = Math.max(0, T.amShrink ?? 3), edgePx = Math.max(0, T.amEdgePx ?? 1);
      // 2. each part's shape (in the workers, 2 at a time), then front to back: a pixel of art belongs to the frontmost
      // part whose shape covers it. Shapes are kept as tile masks (light on memory) until the parts are built.
      const gap = Math.max(0, Math.min(64, T.amGap || 0)), offset = Math.max(-64, Math.min(64, T.amOffset || 0)), pad = reach + 4 + gap + Math.max(0, offset);
      const lab = new Int16Array(N).fill(-1), shapes = [], rects = parts.map(L => inter(roundR({ x: L.x - pad, y: L.y - pad, w: L.c.width + 2 * pad, h: L.c.height + 2 * pad }), docR));
      const shapeJobs = parts.map((L, i) => rects[i] ? Work.run('snap', () => { const r = rects[i], m = maskCrop([L], r), a = exact ? null : cropArt(r), sm = !exact && shadows.length ? maskCrop(shadows, r) : null;
        return { a: { exact, art: a, m, shade: sm, w: r.w, h: r.h, o: { reach, shrink, edge: edgePx, lineW, gap, offset } }, tr: [m.buffer, a && a.buffer, sm && sm.buffer] }; }) : null);
      for (let i = 0; i < nM; i++) {
        $('busyt').textContent = `${gname}${exact ? 'Reading' : 'Snapping'} "${parts[i].name}" to the lines (${i + 1}/${nM})…`; bar(P0 + (P1 - P0) * (0.05 + 0.4 * i / nM));
        if (!shapeJobs[i]) { shapes[i] = null; continue; }
        const r = rects[i], Sh = (await shapeJobs[i]).S;
        for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) { if (!Sh[y * r.w + x]) continue; const g = (r.y + y) * W + r.x + x; if (lab[g] < 0 && art[g * 4 + 3] > 20) lab[g] = i; }
        shapes[i] = { r, T: new AutoMarks.TileMask(W, H).put(r, Sh) };
      }
      // 3. art left between shapes (where a mark was shrunk on both sides) goes to the nearest part; far away it is "unmarked".
      { const REST = nM; let q = [];
        for (let g = 0; g < N; g++) if (lab[g] < 0 && art[g * 4 + 3] > 20) { const x = g % W; if ((x > 0 && lab[g - 1] >= 0) || (x < W - 1 && lab[g + 1] >= 0) || (g >= W && lab[g - W] >= 0) || (g < N - W && lab[g + W] >= 0)) q.push(g); }
        const near = shrink * 2 + 2, spread = exact ? [] : null; // exact: remember what the spread gave (pixel, step) to check it below
        for (let step = 0; step < shrink * 2 + lineW + 2 && q.length; step++) { const upd = [];
          for (const g of q) { if (lab[g] >= 0) continue; const x = g % W; let best = -1; for (const p of [g - W, g + W, x > 0 ? g - 1 : -1, x < W - 1 ? g + 1 : -1]) if (p >= 0 && p < N && lab[p] >= 0 && lab[p] < REST && (best < 0 || lab[p] > best)) best = lab[p]; if (best >= 0) upd.push(g, best); }
          const nxt = []; for (let j = 0; j < upd.length; j += 2) { const g = upd[j]; if (lab[g] >= 0) continue; lab[g] = upd[j + 1]; if (spread && step >= near) spread.push(g); const x = g % W; for (const p of [g - W, g + W, x > 0 ? g - 1 : -1, x < W - 1 ? g + 1 : -1]) if (p >= 0 && p < N && lab[p] < 0 && art[p * 4 + 3] > 20) nxt.push(p); }
          q = nxt; }
        // Exactly my marks: the lineart between two tight marks must still go to a part (else outlines break up and bits are
        // left over), but a flat area nobody marked (skin under the shirt, next to an arm) must not grow into the part.
        // So a pixel the spread reached past the mark's rim is taken back when it is connected to art that stayed unmarked,
        // unless it is a line (clearly darker than the part it went to).
        if (spread && spread.length) {
          const lum = g => 0.3 * art[g * 4] + 0.59 * art[g * 4 + 1] + 0.11 * art[g * 4 + 2], sum = new Float64Array(nM), cnt = new Float64Array(nM);
          const inSp = new Uint8Array(N); for (const g of spread) inSp[g] = 1;
          for (let g = 0; g < N; g += 3) { const l = lab[g]; if (l >= 0 && !inSp[g] && art[g * 4 + 3] > 200) { sum[l] += lum(g); cnt[l]++; } }
          const back = new Uint8Array(N), st = [];
          for (const g of spread) { const x = g % W; for (const p of [g - W, g + W, x > 0 ? g - 1 : -1, x < W - 1 ? g + 1 : -1]) if (p >= 0 && p < N && lab[p] < 0 && art[p * 4 + 3] > 20) { back[g] = 1; st.push(g); break; } }
          while (st.length) { const g = st.pop(), x = g % W; for (const p of [g - W, g + W, x > 0 ? g - 1 : -1, x < W - 1 ? g + 1 : -1]) if (p >= 0 && p < N && inSp[p] && !back[p]) { back[p] = 1; st.push(p); } }
          for (const g of spread) if (back[g]) { const l = lab[g], m = cnt[l] ? sum[l] / cnt[l] : 255; if (!(lum(g) < Math.min(110, m * 0.7))) lab[g] = -1; }
        }
        for (let g = 0; g < N; g++) if (lab[g] < 0 && art[g * 4 + 3] > 20) lab[g] = REST; }
      const REST = nM;
      if (window.__AMDBG) window.__AMDBG = { lab, w: W, h: H, s: 1, names: parts.map(p => p.name) }; // for tests
      // Cast shadows: each separate blob of the shadow marks is checked on its own (who casts it, who it falls on; below).
      const shadowFor = new Map(); // part index -> tile mask of the blobs that lie on it
      if (shadows.length) {
        const SMt = new AutoMarks.TileMask(W, H); for (const L of shadows) { const r0 = inter(rectOf(L), docR); if (r0) SMt.put(r0, maskCrop([L], r0), 'or'); }
        const SM = { length: N }; const smAt = g => SMt.get(g % W, (g / W) | 0);
        const Lst = k => { const r = art[k * 4] / 255, g = art[k * 4 + 1] / 255, b = art[k * 4 + 2] / 255; return 116 * Math.cbrt(0.2126 * r * r + 0.7152 * g * g + 0.0722 * b * b) - 16; };
        const seen = new Uint8Array(N), st = [];
        for (let s0 = 0; s0 < N; s0++) { if (seen[s0] || !smAt(s0)) continue; const px = []; let x0 = W, y0 = H, x1 = 0, y1 = 0; seen[s0] = 1; st.push(s0);
          while (st.length) { const g = st.pop(); px.push(g); const x = g % W, y = (g / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
            for (const p of [g - W, g + W, x > 0 ? g - 1 : -1, x < W - 1 ? g + 1 : -1]) if (p >= 0 && p < N && !seen[p] && smAt(p)) { seen[p] = 1; st.push(p); } }
          const r = inter({ x: x0 - 32, y: y0 - 32, w: x1 - x0 + 65, h: y1 - y0 + 65 }, docR), bw = r.w, bh = r.h, inB = new Uint8Array(bw * bh);
          for (const g of px) inB[((g / W | 0) - r.y) * bw + (g % W) - r.x] = 1;
          const notB = Uint8Array.from(inB, v => v ? 0 : 1), dB = Core.distIn(notB, bw, bh), ring = new Map(), mine = new Map();
          for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { const q = y * bw + x, g = (r.y + y) * W + r.x + x, l = lab[g]; if (l < 0 || l >= nM || art[g * 4 + 3] < 128) continue;
            if (inB[q]) { (mine.get(l) || mine.set(l, []).get(l)).push(g); } else if (dB[q] >= 6 && dB[q] <= 30) { (ring.get(l) || ring.set(l, []).get(l)).push(Lst(g)); } }
          // A shadow is cast by a part in front onto parts behind it. The blob is usually painted over both: the strand
          // casting it and the skin (or hair) it falls on. So the frontmost part that fills a good share of the blob
          // (>= 10%) is taken as the caster and keeps its pixels; every part behind it that has a real share here
          // (>= 3%) and is clearly darker inside than around (>= 30% of its pixels) loses the shadow. If only one part
          // fills the blob (painted on the shadow alone), that part is the one it falls on.
          // (Before Dec 15 only ONE part, the backmost with >= 15%, got each blob: a shadow over two skin parts, or a
          // skin part at 14.8%, was left in place.)
          const cand = [];
          for (const [l, ps] of mine) { const rg = ring.get(l); if (!rg || rg.length < 20) continue; rg.sort((a, b) => a - b); const ref = rg[Math.floor(rg.length * 0.7)]; // same test as the removal in buildPart
            let dk = 0; for (const g of ps) { const v = Lst(g); if (v < ref - 4 && v > Math.max(ref - 45, ref * 0.55)) dk++; }
            if (window.__shadowStats) window.__shadowStats.push({ blob: px.length, at: [x0, y0], part: parts[l].name, l, ps: ps.length, dk, ring: rg.length, ref: Math.round(ref) });
            cand.push({ l, share: ps.length / px.length, dark: dk / ps.length }); }
          const big = cand.filter(c => c.share >= 0.1).sort((a, b) => a.l - b.l), caster = big.length > 1 ? big[0].l : -1;
          const recv = cand.filter(c => c.l !== caster && c.l > caster && c.share >= 0.03 && c.dark >= 0.3).map(c => c.l);
          if (!recv.length) continue;
          const bm = new Uint8Array(r.w * r.h); for (const g of px) bm[((g / W | 0) - r.y) * r.w + (g % W) - r.x] = 1;
          for (const target of recv) { let M2 = shadowFor.get(target); if (!M2) shadowFor.set(target, M2 = new AutoMarks.TileMask(W, H)); M2.put(r, bm, 'or'); } } }
      const shadowCrop = (i, r) => { const M2 = shadowFor.get(i); if (!M2 || !M2.any(r)) return null; const o = M2.crop(r); return o.some(v => v) ? o : null; };
      // 4. each part: its own pixels, and its shape where parts in front cover it, patched
      const out = [], bad = [], empty = [], mode = T.fill === 'main' ? null : T.fill; let nShadow = 0;
      const tight = Math.max(6, Math.round(big * 0.005)), owns = new Int32Array(nM + 1); for (let g = 0; g < N; g++) if (lab[g] >= 0 && lab[g] < nM) owns[lab[g]]++;
      const buildJobs = shapes.map((sh0, i) => sh0 && owns[i] ? Work.run('build', () => { const r = sh0.r, labC = new Int16Array(r.w * r.h);
        for (let y = 0; y < r.h; y++) labC.set(lab.subarray((r.y + y) * W + r.x, (r.y + y) * W + r.x + r.w), y * r.w);
        const artC = cropArt(r), mark = sh0.T.crop(r), shd = shadowCrop(i, r);
        return { a: { art: artC, lab: labC, mark, w: r.w, h: r.h, i, o: { mode, shadow: shd, rest: REST, tight } }, tr: [artC.buffer, labC.buffer, mark.buffer, shd && shd.buffer] }; }) : null);
      for (let i = 0; i < nM; i++) {
        $('busyt').textContent = `${gname}Cutting and patching "${parts[i].name}" (${i + 1}/${nM})…`; bar(P0 + (P1 - P0) * (0.45 + 0.5 * i / nM)); await tick();
        const sh0 = shapes[i]; if (!sh0) { empty.push(parts[i].name); continue; }
        const r = sh0.r, own = owns[i];
        if (!own) { empty.push(parts[i].name); continue; } // no visible art for this part
        const res = await buildJobs[i]; shapes[i] = null; // the tile mask is no longer needed
        const labC = { length: r.w * r.h };
        if (!res.ok) { const [cr, cg, cb] = T.color; for (let k = 0; k < labC.length; k++) if (res.fill[k]) { res.rgba[k * 4] = cr; res.rgba[k * 4 + 1] = cg; res.rgba[k * 4 + 2] = cb; res.rgba[k * 4 + 3] = 255; } bad.push(parts[i].name); }
        const c = cpu(r.w, r.h), g = g2(c); g.putImageData(new ImageData(res.rgba, r.w, r.h), 0, 0);
        const bb = alphaBox(c); if (!bb) { if (own) empty.push(parts[i].name); continue; }
        const pc = cpu(bb.w, bb.h); g2(pc).drawImage(c, -bb.x, -bb.y);
        if (res.shadowPx) { const sc = cpu(r.w, r.h); g2(sc).putImageData(new ImageData(res.shadowPx, r.w, r.h), 0, 0); const sb = alphaBox(sc);
          if (sb) { const sp = cpu(sb.w, sb.h); g2(sp).drawImage(sc, -sb.x, -sb.y); out.push(newLayer(parts[i].name + ' shadow', sp, r.x + sb.x, r.y + sb.y, { hidden: true })); nShadow++; } }
        out.push(newLayer(parts[i].name, pc, r.x + bb.x, r.y + bb.y, { state: res.ok ? (res.hidden ? 'ok' : null) : 'bad' }));
      }
      // art nobody marked stays together on one layer
      let rest = null; { let x0 = W, y0 = H, x1 = -1, y1 = -1; for (let g = 0; g < N; g++) if (lab[g] === REST) { const x = g % W, y = (g / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        if (x1 >= 0) { const r = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }, d = cropArt(r); for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) if (lab[(r.y + y) * W + r.x + x] !== REST) d[(y * r.w + x) * 4 + 3] = 0;
          const c = cpu(r.w, r.h); g2(c).putImageData(new ImageData(d, r.w, r.h), 0, 0); rest = newLayer('Unmarked', c, r.x, r.y); } }
      return { out, rest, bad, empty, nShadow };
  };
  try {
    const results = []; let done = 0;
    const firstLeafPos = test => { let best = Infinity; const r2 = arr => { for (const n of arr) { if (n === M || n === S || n === paper || n.hidden) continue; if (n.kids) r2(n.kids); else if (test(n)) best = Math.min(best, order.get(n)); } }; r2(D.root); return best; };
    if (restParts.length) {
      const res = await cutGroup(restParts, n => base(n) && !targeted.has(n), mainShadows, groups.length ? 'Main art: ' : '', 0, restParts.length / total);
      done += restParts.length; if (res) results.push({ name: 'Parts', pos: firstLeafPos(n => !inSet(n, targeted)), ...res });
    }
    for (const g of groups) {
      const anc = new Set(); for (const t of g.targets) for (let p = folderOf(t); p; p = folderOf(p)) anc.add(p);
      const tset = new Set(g.targets);
      const res = await cutGroup(g.parts, n => base(n) && (anc.has(n) || inSet(n, tset)), groupShadows.get(g) || [], g.name + ': ', done / total, (done + g.parts.length) / total);
      done += g.parts.length; if (res) results.push({ name: g.name, pos: Math.min(...g.targets.map(t => order.get(t))), ...res });
    }
    if (!results.length) { hideBusy(); return status('There is no visible art outside the MARKS folder to cut.'); }
    results.sort((a, b) => a.pos - b.pos);
    let pap = null; if (paper) { const pc = cpu(paper.c.width, paper.c.height); g2(pc).drawImage(paper.c, 0, 0); pap = newLayer(paper.name, pc, paper.x, paper.y); }
    bar(1); await tick();
    const outAll = results.flatMap(r => r.out), restAll = results.map(r => r.rest).filter(Boolean);
    edit('Auto cut from marks', () => {
      const folders = results.map(r => newGroup(r.name, [...r.out, ...(r.rest ? [r.rest] : [])]));
      const O = newGroup('Before auto cut', D.root.slice(), { hidden: true, open: false });
      D.root.splice(0, D.root.length, ...folders, ...(pap ? [pap] : []), O); D.sel = [];
      act = outAll.find(l => !l.hidden) || restAll[0]; picked = new Set(act ? [act] : []);
    });
    hideBusy();
    const nShadow = results.reduce((a, r) => a + r.nShadow, 0), bad = results.flatMap(r => r.bad), empty = results.flatMap(r => r.empty);
    status(`Made ${outAll.length - nShadow} part layers (${exact ? (T.amShrink ? `exactly as marked, ${T.amShrink} px smaller` : 'exactly as marked') : 'edges snapped to the lines' + (T.amGap ? `, gaps up to ${T.amGap} px closed` : '')}${T.amOffset ? `, offset ${T.amOffset > 0 ? '+' : ''}${T.amOffset} px` : ''})` + (groups.length ? `, in ${results.length} folders: ${results.map(r => r.name).join(', ')} (each cut from its own layer)` : '') + (restAll.length ? ' plus "Unmarked" (art no mark covered)' : '') + (nShadow ? `, and ${nShadow} hidden shadow layer(s) with the shadows that were patched away` : '') + '.'
      + (paper ? ` "${paper.name}" was left out of the art (a flat background).` : '') + ' The originals and marks are in the hidden folder "Before auto cut"; one Ctrl+Z undoes everything.'
      + (bad.length ? ` Could not patch (nothing to take colour from, left in the marker colour): ${bad.join(', ')}.` : '')
      + (empty.length ? ` No visible art under: ${empty.join(', ')}.` : ''));
  } catch (e) { console.error(e); hideBusy(); status('Auto cut failed: ' + (e && e.message || e) + '. The file may be too big for this device.'); }
}

// ---------- merge / organise ----------
function baseOf(n) { const w = where(n); for (let i = w.i + 1; i < w.arr.length; i++) if (!w.arr[i].clip || w.arr[i].kids) return w.arr[i]; return null; }
function mergeNodes() {
  if (!D) return; let ns = pickedTop();
  if (ns.length === 1 && !ns[0].kids) { const w = where(ns[0]), below = w.arr[w.i + 1]; if (!below) return status('There is no layer below "' + ns[0].name + '" to merge with.'); ns = [ns[0], below]; }
  if (!ns.length) return;
  const vis = ns.filter(n => !n.hidden); if (!vis.length) return status('The chosen layers are all hidden. Show them first.');
  let b = null; const addB = n => { if (n.hidden) return; if (n.kids) n.kids.forEach(addB); else if (n.c) b = union(b, rectOf(n)); }; vis.forEach(addB);
  const top = vis[0], name = top.name, skipped = ns.length - vis.length;
  edit('Merge', () => {
    let c = null;
    if (b) { c = cpu(b.w, b.h); const lst = vis.map(n => n.clip && !n.kids && !vis.includes(baseOf(n)) ? Object.assign(Object.create(n), { clip: false }) : n); renderNodes(g2(c), lst, { s: 1, ox: b.x, oy: b.y, mode: 'full', vis: visN }); }
    const N = newLayer(name, c, b ? b.x : 0, b ? b.y : 0, { clip: !top.kids && top.clip && !vis.includes(baseOf(top)) });
    const w = where(top); w.arr.splice(w.i, 0, N);
    for (const n of vis) { const q = where(n); q.arr.splice(q.i, 1); }
    act = N; picked = new Set([N]);
  });
  status(`Merged ${vis.length} into "${name}".` + (skipped ? ` ${skipped} hidden layer(s) were left as they are.` : ''));
}
function renameAct() { // same inline box as a double-click on the name
  if (!act) return; let n = act;
  for (let p = folderOf(n); p; p = folderOf(p)) p.open = true; list();
  const sp = document.querySelector(`#list .lr[data-id="${n.id}"] .n`); if (sp) sp.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
}
function ungroup() { // the picked folders are replaced by their layers, in place
  if (!D) return; const fs = pickedTop().filter(n => n.kids); if (!fs.length) return status('Pick a folder to ungroup.');
  const moved = [];
  edit('Ungroup', () => { for (const f of fs) { const w = where(f); w.arr.splice(w.i, 1, ...f.kids); moved.push(...f.kids); } act = moved[0] || null; picked = new Set(moved); });
  status(`Ungrouped ${fs.length} folder${fs.length > 1 ? 's' : ''}.`);
}
function newFolder() {
  if (!D) return; const ns = pickedTop();
  edit('New folder', () => {
    const g = newGroup('Folder');
    if (ns.length) { const w = where(ns[0]); w.arr.splice(w.i, 0, g); for (const n of ns) { const q = where(n); q.arr.splice(q.i, 1); } g.kids.push(...ns); }
    else if (act) { const w = where(act); w.arr.splice(w.i, 0, g); } else D.root.unshift(g);
    act = g; picked = new Set([g]);
  });
}
function cloneNode(n) {
  if (n.kids) return newGroup(n.name, n.kids.map(cloneNode), { hidden: n.hidden, opacity: n.opacity, blend: n.blend, open: n.open });
  let c = null; if (n.c) { c = cpu(n.c.width, n.c.height); g2(c).drawImage(n.c, 0, 0); }
  return newLayer(n.name, c, n.x, n.y, { hidden: n.hidden, opacity: n.opacity, blend: n.blend, clip: n.clip });
}
function duplicate() {
  if (!D) return; const ns = pickedTop(); if (!ns.length) return;
  edit('Duplicate', () => { const made = []; for (const n of ns) { const k = cloneNode(n); k.name = n.name + ' copy'; const w = where(n); w.arr.splice(w.i, 0, k); made.push(k); } act = made[0]; picked = new Set(made); });
}
function del() {
  if (!D) return; const ns = pickedTop(); if (!ns.length) return;
  const rows = visibleRows(), after = rows.slice(rows.indexOf(ns[ns.length - 1]) + 1).find(n => !ns.some(m => m === n || isDesc(n, m)));
  edit('Delete', () => { for (const n of ns) { const q = where(n); q.arr.splice(q.i, 1); } act = after || null; picked = new Set(act ? [act] : []); fixAct(); });
}
function nudge(dir) {
  if (!D || !act) return; const w = where(act), j = w.i + dir; if (j < 0 || j >= w.arr.length) return;
  edit(dir < 0 ? 'Move up' : 'Move down', () => { const a = w.arr; [a[w.i], a[j]] = [a[j], a[w.i]]; });
}
function moveNodes(ns, target, pos) {
  if (!ns || !ns.length) return;
  if (target && (ns.includes(target) || ns.some(m => isDesc(target, m)))) return;
  edit('Move layers', () => {
    for (const m of ns) { const w = where(m); w.arr.splice(w.i, 1); }
    if (!target) D.root.push(...ns);
    else if (pos === 'into') { target.kids.unshift(...ns); target.open = true; }
    else { const w = where(target); w.arr.splice(w.i + (pos === 'after' ? 1 : 0), 0, ...ns); }
  });
}
$('lmerge').onclick = mergeNodes; $('lfolder').onclick = newFolder; $('lungroup').onclick = ungroup; $('lren').onclick = renameAct; $('ldup').onclick = duplicate; $('ldel').onclick = del;
$('lup').onclick = () => nudge(-1); $('ldown').onclick = () => nudge(1);

// ---------- layer list ----------
const EYE = '<svg viewBox="0 0 24 24"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF = '<svg viewBox="0 0 24 24" style="opacity:.45"><path d="M4 4l16 16M9.9 5.8A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-3 3.7M6.2 7.4C3.9 9.2 2.5 12 2.5 12S6 18.5 12 18.5c1.7 0 3.2-.5 4.4-1.2"/></svg>';
function list() {
  if (!D) { $('list').innerHTML = ''; return; }
  let h = '';
  const rec = (arr, d) => { for (const n of arr) {
    const cls = ['lr', n === act ? 'act' : '', picked.has(n) ? 'pk' : '', n.kids ? 'grp' : '', n.hidden ? 'off' : ''].join(' ');
    h += `<div class="${cls}" draggable="true" data-id="${n.id}" style="--d:${d}"><button class="eye" data-eye title="Show or hide">${n.hidden ? EYE_OFF : EYE}</button>`
      + (n.kids ? `<button class="tw" data-tw title="Open or close the folder">${n.open ? '▾' : '▸'}</button>` : '<canvas class="th" width="34" height="34"></canvas>')
      + `<span class="n" title="Double-click to rename">${n.clip && !n.kids ? '<i class="cl">↳</i>' : ''}${esc(n.name)}</span>`
      + (n.state === 'ok' ? '<span class="tag ok">patched</span>' : n.state === 'bad' ? '<span class="tag bad">failed</span>' : '<span></span>') + '</div>';
    if (n.kids && n.open) rec(n.kids, d + 1);
  } };
  rec(D.root, 0); $('list').innerHTML = h;
  const map = new Map(); walk(n => { map.set(n.id, n); });
  $('list').querySelectorAll('canvas.th').forEach(c => { const n = map.get(+c.parentNode.dataset.id); if (!n || !n.c) return; const t = thumbOf(n.c), k = Math.min(34 / t.width, 34 / t.height), w = t.width * k, hh = t.height * k; const g = g2(c); g.imageSmoothingQuality = 'high'; g.drawImage(t, (34 - w) / 2, (34 - hh) / 2, w, hh); });
  $('lh').textContent = `Layers (${layers().length})`;
}
const rowNode = el => { const r = el && el.closest && el.closest('.lr'); return r ? byId(+r.dataset.id) : null; };
$('list').addEventListener('click', e => {
  const n = rowNode(e.target); if (!n) return;
  if (e.target.closest('[data-eye]')) { n.hidden = !n.hidden; changed(); return; } // not recorded in undo
  if (e.target.closest('[data-tw]')) { n.open = !n.open; list(); return; }
  if ((e.ctrlKey || e.metaKey) && e.target.closest('canvas.th')) { selectLayer(n, e.shiftKey ? 'add' : e.altKey ? 'sub' : 'new'); return; }
  if (swiped) { swiped = false; return; }
  if (multi) { togglePick(n); return; }
  if (e.ctrlKey || e.metaKey) { if (picked.has(n) && picked.size > 1) { picked.delete(n); if (act === n) act = [...picked][0]; } else { picked.add(n); act = n; } }
  else if (e.shiftKey && act) { const rows = visibleRows(), a = rows.indexOf(act), b = rows.indexOf(n); picked = new Set(rows.slice(Math.min(a, b), Math.max(a, b) + 1)); act = n; }
  else { act = n; picked = new Set([n]); }
  list(); ui();
});
$('list').addEventListener('dblclick', e => {
  const sp = e.target.closest('.n'); if (!sp) return; const row = sp.closest('.lr'), n = byId(+row.dataset.id); row.draggable = false;
  const inp = document.createElement('input'); inp.type = 'text'; inp.value = n.name; inp.className = 'ren'; sp.replaceWith(inp); inp.focus(); inp.select();
  let done = false; const fin = ok => { if (done) return; done = true; const v = inp.value.trim(); if (ok && v && v !== n.name) edit('Rename', () => { n.name = v; }); else list(); };
  inp.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Enter') fin(true); if (ev.key === 'Escape') fin(false); });
  inp.addEventListener('blur', () => fin(true));
});
// touch: swipe a layer to the right to add it to (or take it out of) the selection, or use "Select several"
let multi = false, swipe = null, swiped = false;
function togglePick(n) { if (picked.has(n)) { if (picked.size > 1) { picked.delete(n); if (act === n) act = [...picked].pop(); } } else { picked.add(n); act = n; } list(); ui(); status(picked.size + ' layer' + (picked.size > 1 ? 's' : '') + ' selected.'); }
$('lmulti').onclick = () => { multi = !multi; $('lmulti').classList.toggle('on', multi); status(multi ? 'Tap layers to add them to the selection or take them out. Tap "Select several" again when done.' : 'Back to single selection.'); };
$('list').addEventListener('pointerdown', e => { swiped = false; if (e.pointerType === 'mouse' || e.target.closest('button,input')) return; const row = e.target.closest('.lr'); if (row) swipe = { id: +row.dataset.id, x: e.clientX, y: e.clientY }; });
$('list').addEventListener('pointermove', e => { if (!swipe) return; const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y; if (Math.abs(dy) > 24 || dx < -24) { swipe = null; return; } if (dx > 40) { const n = byId(swipe.id); swipe = null; swiped = true; if (n) togglePick(n); } });
['pointerup', 'pointercancel'].forEach(t => $('list').addEventListener(t, () => { swipe = null; }));
let dragNs = null;
const clearDr = () => $('list').querySelectorAll('.dr-before,.dr-after,.dr-into').forEach(r => r.classList.remove('dr-before', 'dr-after', 'dr-into'));
const dropPos = (row, n, e) => { const r = row.getBoundingClientRect(), y = (e.clientY - r.top) / r.height; return n.kids && y > .28 && y < .72 ? 'into' : y < .5 ? 'before' : 'after'; };
$('list').addEventListener('dragstart', e => { const n = rowNode(e.target); if (!n) return; if (!picked.has(n)) { act = n; picked = new Set([n]); } dragNs = pickedTop(); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', 'layers'); });
$('list').addEventListener('dragover', e => { if (!dragNs) return; e.preventDefault(); clearDr(); const row = e.target.closest('.lr'); if (!row) return; row.classList.add('dr-' + dropPos(row, byId(+row.dataset.id), e)); });
$('list').addEventListener('drop', e => { if (!dragNs) return; e.preventDefault(); e.stopPropagation(); clearDr(); const row = e.target.closest('.lr'), ns = dragNs; dragNs = null;
  if (!row) return moveNodes(ns, null, 'end'); const n = byId(+row.dataset.id); moveNodes(ns, n, dropPos(row, n, e)); });
$('list').addEventListener('dragend', () => { dragNs = null; clearDr(); });
let opTx = null;
$('lop').addEventListener('input', e => { if (!act) return; if (!opTx) opTx = begin(); act.opacity = Math.round(e.target.value * 2.55); $('lopv').textContent = e.target.value; D.ver++; compDirty = true; requestDraw(); });
$('lop').addEventListener('change', () => { if (opTx) { commit(opTx, 'Opacity'); opTx = null; } });
$('lclip').addEventListener('change', e => { if (act && !act.kids) edit(e.target.checked ? 'Clip to layer below' : 'Release clipping', () => { act.clip = e.target.checked; }); });

// ---------- marker colour ----------
function setColor(c) {
  T.color = c; $('hex').value = hex(c); $('col').value = hex(c).toLowerCase(); $('tol').value = T.tol; $('tolv').textContent = T.tol; $('mhex').textContent = hex(c);
  document.querySelectorAll('.swb[data-c]').forEach(b => b.classList.toggle('on', b.dataset.c.toUpperCase() === hex(c)));
  document.querySelectorAll('.sw,#tools .dot').forEach(e => e.style.background = hex(c));
  saveSet();
}
$('sws').addEventListener('click', e => { const b = e.target.closest('.swb[data-c]'); if (b) setColor(parseHex(b.dataset.c)); });
$('col').addEventListener('input', e => setColor(parseHex(e.target.value)));
$('hex').addEventListener('change', e => { const c = parseHex(e.target.value); if (c) setColor(c); else $('hex').value = hex(T.color); });
$('tol').addEventListener('input', e => { T.tol = +e.target.value; $('tolv').textContent = T.tol; saveSet(); });
$('fmode').value = T.fill; $('fmode').addEventListener('change', e => { T.fill = e.target.value; saveSet(); });
$('dots').addEventListener('change', e => { T.dots = e.target.checked; });
$('autop').checked = T.autoPatch; $('autop').addEventListener('change', e => { T.autoPatch = e.target.checked; saveSet(); status(T.autoPatch ? 'Each cut now patches the layer it was cut from right away.' : 'Cuts only mark the hole; click Patch marked areas when all parts are cut.'); });
$('pname').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); cut(); } else if (e.key === 'Escape') e.target.blur(); });
$('eyed').onclick = () => { picking = !picking; $('eyed').classList.toggle('on', picking); stageCls(); if (picking) status('Click on the canvas to take the marker colour from there.'); };
function pickColour(p) {
  const c = cpu(1, 1); renderNodes(g2(c), D.root, { s: 1, ox: Math.floor(p.x), oy: Math.floor(p.y), mode: 'full', vis: visN });
  const d = g2(c).getImageData(0, 0, 1, 1).data;
  picking = false; $('eyed').classList.remove('on'); stageCls();
  if (d[3] > 0) { setColor([d[0], d[1], d[2]]); status('Marker colour is now ' + hex(T.color) + '. New cuts use it, and Patch looks for it.'); } else status('Nothing there to pick. Try again on a coloured spot.');
}
setColor(T.color);

// ---------- patch ----------
function showBusy(t) { $('busyt').textContent = t; $('busy').style.display = 'grid'; bar(0); }
function hideBusy() { $('busy').style.display = 'none'; }
function bar(p) { $('bar').firstChild.style.width = Math.round(p * 100) + '%'; }
const lastPatch = () => H.i > 0 && H.list[H.i - 1].kind === 'patch' ? 'after' : H.i < H.list.length && H.list[H.i].kind === 'patch' ? 'before' : null;
// patch the marked areas of one layer in place; pix (optional) records the layer for undo first
function patchLayer(L, pix) {
  const w = L.c.width, h = L.c.height, n = w * h, id = g2(L.c).getImageData(0, 0, w, h), d = id.data, fill = new Uint8Array(n), src = new Uint8Array(n); let m = 0;
  const [R, G, B] = T.color, t2 = T.tol * T.tol * 3;
  for (let k = 0, j = 0; k < n; k++, j += 4) { const a = d[j + 3]; if (!a) continue; const dr = d[j] - R, dg = d[j + 1] - G, db = d[j + 2] - B; if (dr * dr + dg * dg + db * db <= t2) { fill[k] = 1; m++; } else if (a > 127) src[k] = 1; }
  if (m < 16) return null; // ignore a few stray pixels that happen to match
  const r = C.autofill(d, src, fill, w, h, { clean: 2, mode: T.fill === 'main' ? null : T.fill, dots: T.dots });
  if (!r.ok) { L.state = 'bad'; return 'bad'; }
  if (pix) pix.push({ c: L.c, x: 0, y: 0, before: id });
  g2(L.c).putImageData(new ImageData(new Uint8ClampedArray(r.rgba.buffer, r.rgba.byteOffset, n * 4), w, h), 0, 0); touchC(L.c); L.state = 'ok'; return 'ok';
}
async function patch() {
  if (!D) return; cancelTool();
  if (lastPatch() === 'after') undo(); // patch again with the current settings
  showBusy('Looking for marked areas…'); await tick();
  const tx = begin(), ls = layers().filter(l => l.c), bad = []; let found = 0;
  try {
    for (const l of layers()) l.state = null;
    const [R, G, B] = T.color, t2 = T.tol * T.tol * 3, o = { clean: 2, mode: T.fill === 'main' ? null : T.fill, dots: T.dots };
    // find the marked pixels of each layer, then fill them in the workers (2 layers at a time when possible)
    const jobs = ls.map(L => {
      const w = L.c.width, h = L.c.height, n = w * h, id = g2(L.c).getImageData(0, 0, w, h), d = id.data; let m = 0;
      for (let k = 0, j = 0; k < n; k++, j += 4) { const a = d[j + 3]; if (!a) continue; const dr = d[j] - R, dg = d[j + 1] - G, db = d[j + 2] - B; if (dr * dr + dg * dg + db * db <= t2) m++; }
      if (m < 16) return null; // ignore a few stray pixels that happen to match
      return { L, id, run: Work.run('fill', () => { const fill = new Uint8Array(n), src = new Uint8Array(n), cp = new Uint8ClampedArray(d);
        for (let k = 0, j = 0; k < n; k++, j += 4) { const a = d[j + 3]; if (!a) continue; const dr = d[j] - R, dg = d[j + 1] - G, db = d[j + 2] - B; if (dr * dr + dg * dg + db * db <= t2) fill[k] = 1; else if (a > 127) src[k] = 1; }
        return { a: { rgba: cp, src, fill, w, h, o }, tr: [cp.buffer, src.buffer, fill.buffer] }; }) };
    });
    for (let i = 0; i < ls.length; i++) {
      const J = jobs[i];
      if (J) { const L = J.L, w = L.c.width, h = L.c.height, n = w * h;
        found++; $('busyt').textContent = 'Patching "' + L.name + '"…';
        const r = await J.run;
        if (r.ok) { tx.pix.push({ c: L.c, x: 0, y: 0, before: J.id }); g2(L.c).putImageData(new ImageData(new Uint8ClampedArray(r.rgba.buffer, r.rgba.byteOffset, n * 4), w, h), 0, 0); touchC(L.c); L.state = 'ok'; }
        else { L.state = 'bad'; bad.push(L.name); }
      }
      bar((i + 1) / ls.length); if (i % 4 === 3) await tick();
    }
  } catch (e) { console.error(e); for (const a of tx.pix) g2(a.c).putImageData(a.before, a.x, a.y), touchC(a.c); restore(tx.before); changed(); hideBusy(); return status('Patching failed: ' + e.message); }
  hideBusy();
  if (!found) { restore(tx.before); changed(); return status(`No ${hex(T.color)} marked areas found. Cut some parts first, or pick the colour you marked with.`); }
  commit(tx, 'Patch', 'patch');
  status(`${found - bad.length} of ${found} marked layers patched.` + (bad.length ? ' Could not patch (nothing left on the layer to take colour from): ' + bad.join(', ') + '. Their marker was left; paint a colour dot inside and turn on colour dots, then patch again.' : ' Compare with Before / After, then download.'));
}
$('patch').onclick = patch;
$('ba').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const s = lastPatch(); if (b.dataset.v === 'before' && s === 'after') undo(); if (b.dataset.v === 'after' && s === 'before') redo(); });

// ---------- canvas size ----------
let anchor = [0.5, 0.5];
$('anc').innerHTML = [0, 0.5, 1].flatMap(y => [0, 0.5, 1].map(x => `<button type="button" data-a="${x},${y}" title="Anchor"></button>`)).join('');
const showAnc = () => $('anc').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.a === anchor.join(',')));
$('anc').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { anchor = b.dataset.a.split(',').map(Number); showAnc(); } });
$('csize').onclick = () => { if (!D) return; $('cw').value = D.w; $('ch').value = D.h; showAnc(); $('dsize').showModal(); };
$('cw').addEventListener('input', () => { if ($('cratio').checked && +$('cw').value > 0) $('ch').value = Math.max(1, Math.round($('cw').value * D.h / D.w)); });
$('ch').addEventListener('input', () => { if ($('cratio').checked && +$('ch').value > 0) $('cw').value = Math.max(1, Math.round($('ch').value * D.w / D.h)); });
$('dsize').addEventListener('close', () => {
  if ($('dsize').returnValue !== 'ok' || !D) return;
  const nw = Math.round(+$('cw').value), nh = Math.round(+$('ch').value);
  if (!(nw >= 1 && nh >= 1 && nw <= 30000 && nh <= 30000)) return status('Canvas size must be between 1 and 30000 px.');
  if (nw === D.w && nh === D.h) return;
  const dx = Math.round((nw - D.w) * anchor[0]), dy = Math.round((nh - D.h) * anchor[1]);
  edit('Canvas size', () => { walk(n => { if (!n.kids) { n.x += dx; n.y += dy; } }); D.w = nw; D.h = nh; D.sel = []; });
  fit(); status(`Canvas is now ${nw} × ${nh} px.`);
});

// ---------- heavy jobs in Web Workers ----------
// Snapping a part to the lines, cutting + patching a part and filling a marked area run in background workers (made
// from the page's own source, so offline works too), up to 2 at once; pixel buffers are transferred, not copied. If
// workers are not available, the same code runs in the page. makeArgs() is called only when a worker is free, so big
// crops are not all made at once (memory on iPad).
const Work = (() => {
  const want = Math.max(1, Math.min(2, (navigator.hardwareConcurrency || 2) - 1));
  let ws = null, off = false; const queue = [];
  const uniq = a => [...new Set((a || []).filter(Boolean))];
  function make() {
    if (ws || off) return ws;
    try {
      const src = $('wsrc') && $('wsrc').textContent; if (!src || src.indexOf('AutoMarks') < 0 || typeof Worker === 'undefined') throw new Error('no worker source');
      const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
      ws = Array.from({ length: want }, () => { const w = new Worker(url); w.job = null;
        w.onmessage = e => { const it = w.job; w.job = null; if (it) e.data.err ? it.rej(new Error(e.data.err)) : it.res(e.data.res); pump(); };
        w.onerror = ev => { ev.preventDefault && ev.preventDefault(); const it = w.job; w.job = null; off = true; if (it) it.rej(new Error('worker failed: ' + (ev.message || ''))); };
        return w; });
    } catch (e) { console.warn('Web Workers not used:', e.message); off = true; ws = null; }
    return ws;
  }
  function pump() { if (!ws) return; for (const w of ws) { if (w.job || !queue.length) continue; const it = queue.shift(); w.job = it;
    try { const { a, tr } = it.makeArgs(); w.postMessage({ op: it.op, a }, uniq(tr)); } catch (e) { w.job = null; it.rej(e); } } }
  function run(op, makeArgs) {
    if (!make() || off) return new Promise((res, rej) => setTimeout(() => { try { res(AutoMarks.job(op, makeArgs().a).res); } catch (e) { rej(e); } }, 0));
    return new Promise((res, rej) => { queue.push({ op, makeArgs, res, rej }); pump(); });
  }
  return { run, get usable() { return !!make() && !off; }, get count() { return ws ? ws.length : 0; } };
})();

// ---------- keep the work in this browser (he asked: stop suddenly, continue later, also offline) ----------
// After every change (5 s after the last one) and when the page is hidden (switching app on the iPad), the document is
// written as a PSD into the browser's own storage (IndexedDB). On the next visit the start screen offers to continue.
// Only the current state is kept (not the undo steps). A service worker keeps the page itself for offline use.
const KEEP = { db: null, timer: 0, busy: false, dirty: false };
function idb() { return KEEP.db || (KEEP.db = new Promise((res, rej) => { const r = indexedDB.open('part-cutter', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); })); }
async function kv(op, k, v) { const db = await idb(); return new Promise((res, rej) => { const t = db.transaction('kv', op === 'get' ? 'readonly' : 'readwrite'), st = t.objectStore('kv'), r = op === 'get' ? st.get(k) : op === 'del' ? st.delete(k) : st.put(v, k); t.oncomplete = () => res(r.result); t.onerror = () => rej(t.error); }); }
async function keepNow() {
  if (!D || KEEP.busy || !KEEP.dirty) return;
  if ($('busy').style.display !== 'none' && $('busy').style.display !== '') { keepLater(); return; } // a long job is running: try again later
  KEEP.busy = true;
  try { const chunks = buildPSD(false), blob = new Blob(chunks, { type: 'image/vnd.adobe.photoshop' });
    await kv('put', 'session', { name: D.name, time: Date.now(), w: D.w, h: D.h, blob }); KEEP.dirty = false;
    const t = new Date(); $('saved').textContent = 'Kept in this browser ' + t.toTimeString().slice(0, 5); }
  catch (e) { console.warn('keep failed', e); $('saved').textContent = 'Could not keep the work in this browser (storage full?)'; }
  finally { KEEP.busy = false; }
}
function keepLater() { if (!D) return; KEEP.dirty = true; clearTimeout(KEEP.timer); KEEP.timer = setTimeout(keepNow, 5000); }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') keepNow(); });
addEventListener('pagehide', () => keepNow());
(async () => { // start screen: offer the kept work
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}
  let s = null; try { s = await kv('get', 'session'); } catch (e) { return; }
  if (!s || !s.blob || D) return;
  const mb = (s.blob.size / 1048576).toFixed(0);
  $('resn').textContent = `"${s.name}" (${s.w} × ${s.h}, ${mb} MB), kept ${new Date(s.time).toLocaleString()}.`; $('resume').hidden = false;
  $('resgo').onclick = async () => { $('resume').hidden = true; await open(new File([s.blob], s.name + '.psd')); status('Continued "' + s.name + '" from this browser. Undo starts fresh from here.'); };
  $('resdel').onclick = async () => { $('resume').hidden = true; try { await kv('del', 'session'); } catch (e) {} status('The kept work was removed from this browser.'); };
})();
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(e => console.warn('offline cache not available', e));

// ---------- open / add / download ----------
async function readImage(f) { const bmp = await createImageBitmap(f); const c = cpu(bmp.width, bmp.height); g2(c).drawImage(bmp, 0, 0); bmp.close && bmp.close(); return c; }
function startDoc(w, h, name, root) {
  D = { w, h, name, root, sel: [], ver: 0 }; H.list = []; H.i = 0; H.saved = 0; compT = null; det = null; detKey = ''; TS = tsOf();
  act = layers()[0] || D.root[0] || null; picked = new Set(act ? [act] : []);
  $('intro').hidden = true; fit(); changed();
}
async function open(f) {
  if (!f) return; cancelTool();
  if (D && H.list.length && !confirm('Open "' + f.name + '"? Changes to the current file that were not downloaded will be lost.')) return;
  const name = f.name.replace(/\.[^.]+$/, '');
  showBusy('Reading ' + f.name + '…');
  try {
    if (/\.psd$/i.test(f.name)) {
      const psd = await C.readPSD(await f.arrayBuffer(), p => { bar(p * 0.6); return tick(); });
      const root = [], gmap = new Map();
      for (let i = 0; i < psd.layers.length; i++) {
        const l = psd.layers[i]; let arr = root;
        for (const g of l.path) { let gn = gmap.get(g.id); if (!gn) { gn = newGroup(g.name, [], { hidden: g.hidden, opacity: g.opacity ?? 255, blend: g.blend || 'pass', open: g.open !== false }); gmap.set(g.id, gn); arr.push(gn); } arr = gn.kids; }
        let c = null; if (l.rgba && l.w > 0 && l.h > 0) { c = cpu(l.w, l.h); g2(c).putImageData(new ImageData(l.rgba, l.w, l.h), 0, 0); l.rgba = null; }
        arr.push(newLayer(l.name, c, l.left, l.top, { hidden: l.hidden, opacity: l.opacity, blend: l.blend, clip: l.clip }));
        if (i % 8 === 0) { bar(0.6 + 0.4 * i / psd.layers.length); await tick(); }
      }
      startDoc(psd.width, psd.height, name, root);
      status(`Opened ${f.name}: ${psd.width} × ${psd.height} px, ${layers().length} layers.`);
    } else if (/^image\//.test(f.type) || /\.(png|jpe?g|webp)$/i.test(f.name)) {
      const c = await readImage(f);
      startDoc(c.width, c.height, name, [newLayer(name, c, 0, 0)]);
      status(`Opened ${f.name}: ${c.width} × ${c.height} px.`);
    } else status('Please choose a PSD, PNG or JPG file.');
  } catch (e) { console.error(e); status('Could not open the file: ' + e.message); }
  finally { hideBusy(); }
}
async function addImages(files) {
  files = [...files].filter(f => /^image\//.test(f.type) || /\.(png|jpe?g|webp)$/i.test(f.name)); if (!files.length) return;
  if (!D) return open(files[0]);
  showBusy('Adding…');
  try {
    const made = []; for (const f of files) { const c = await readImage(f); made.push(newLayer(f.name.replace(/\.[^.]+$/, ''), c, Math.round((D.w - c.width) / 2), Math.round((D.h - c.height) / 2))); }
    edit('Add image', () => { const w = act ? where(act) : null; if (w) w.arr.splice(w.i, 0, ...made); else D.root.unshift(...made); act = made[0]; picked = new Set(made); });
    status('Added ' + made.map(m => '"' + m.name + '"').join(', ') + ' as new layer' + (made.length > 1 ? 's.' : '.'));
  } catch (e) { console.error(e); status('Could not add the image: ' + e.message); }
  finally { hideBusy(); }
}
$('file').addEventListener('change', e => { open(e.target.files[0]); e.target.value = ''; });
$('addf').addEventListener('change', e => { addImages(e.target.files); e.target.value = ''; });
['dragover', 'drop'].forEach(ev => document.addEventListener(ev, e => {
  if (dragNs) return; e.preventDefault(); if (ev !== 'drop') return;
  const fs = [...e.dataTransfer.files]; if (!fs.length) return;
  if (D && !/\.psd$/i.test(fs[0].name)) addImages(fs); else open(fs[0]);
}));
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function zipStore(name, chunks) {
  let crc = 0xFFFFFFFF, size = 0; for (const c of chunks) { for (let i = 0; i < c.length; i++) crc = CRC[(crc ^ c[i]) & 255] ^ (crc >>> 8); size += c.length; } crc = (crc ^ 0xFFFFFFFF) >>> 0;
  const nb = new TextEncoder().encode(name), lh = new DataView(new ArrayBuffer(30)), cd = new DataView(new ArrayBuffer(46)), end = new DataView(new ArrayBuffer(22));
  lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint32(14, crc, true); lh.setUint32(18, size, true); lh.setUint32(22, size, true); lh.setUint16(26, nb.length, true);
  cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true); cd.setUint16(8, 0x0800, true); cd.setUint32(16, crc, true); cd.setUint32(20, size, true); cd.setUint32(24, size, true); cd.setUint16(28, nb.length, true);
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, 1, true); end.setUint16(10, 1, true); end.setUint32(12, 46 + nb.length, true); end.setUint32(16, 30 + nb.length + size, true);
  return new Blob([lh, nb, ...chunks, cd, nb, end], { type: 'application/zip' });
}
function buildPSD(withComposite = true) {
  const out = []; let gid = 0;
  const rec = (arr, path) => { for (const n of arr) {
    if (n.kids) { rec(n.kids, [...path, { id: ++gid, name: n.name, hidden: n.hidden, open: n.open, opacity: n.opacity, blend: n.blend }]); continue; }
    out.push({ name: n.name, x: n.x, y: n.y, w: n.c ? n.c.width : 0, h: n.c ? n.c.height : 0, rgba: n.c ? g2(n.c).getImageData(0, 0, n.c.width, n.c.height).data : null, hidden: n.hidden, opacity: n.opacity, blend: n.blend, clip: n.clip, path });
  } };
  rec(D.root, []);
  let composite = null;
  if (withComposite) try { const full = cpu(D.w, D.h); renderNodes(g2(full), D.root, { s: 1, ox: 0, oy: 0, mode: 'full', vis: visN }); composite = g2(full).getImageData(0, 0, D.w, D.h).data; } catch (e) { console.warn('composite skipped', e); }
  return C.writePSD({ width: D.w, height: D.h, layers: out, composite });
}
$('dl').onclick = async () => {
  if (!D) return; cancelTool(); showBusy('Building the PSD…'); await tick(); await tick();
  try {
    const chunks = buildPSD(), fname = D.name + '_cut.psd';
    if (dlNs) {
      try { await dlNs.save({ filename: D.name + '_cut.zip', data: zipStore(fname, chunks) }); status('Saved as ' + D.name + '_cut.zip. Unzip it, then open the PSD in your art app.'); }
      catch (e) { status(e.code === 'declined' ? 'Download cancelled.' : 'Download failed (' + e.code + ').'); }
    } else {
      const url = URL.createObjectURL(new Blob(chunks)), a = document.createElement('a'); a.href = url; a.download = fname; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
      status('Saved: ' + fname + '. Layer names, order, folders, opacity, blend modes and clipping are kept.');
    }
    H.saved = H.i;
  } catch (e) { console.error(e); status('Could not build the PSD: ' + e.message); }
  finally { hideBusy(); }
};
window.addEventListener('beforeunload', e => { if (D && H.list.length && H.saved !== H.i) { e.preventDefault(); e.returnValue = ''; } });

// ---------- buttons, keys ----------
function ui() { if (D && !D.sel.length) requestDraw('sel'); if (D && viewOnly) requestDraw('base'); // the active mark's outline
  const has = !!D;
  $('undo').disabled = !has || !H.i; $('redo').disabled = !has || H.i >= H.list.length;
  $('undo').title = 'Undo' + (has && H.i ? ': ' + H.list[H.i - 1].label : '') + ' (Ctrl+Z)'; $('redo').title = 'Redo' + (has && H.i < H.list.length ? ': ' + H.list[H.i].label : '') + ' (Ctrl+Shift+Z)';
  ['csize', 'dl', 'patch', 'eyed'].forEach(id => $(id).disabled = !has);
  $('cut').disabled = $('mark').disabled = !has || !D.sel.length || !act || !!act.kids;
  $('markb').disabled = $('slay').disabled = !has || !act || !!act.kids;
  $('automk').disabled = !has; $('mkadd').disabled = $('mkshadow').disabled = !has;
  const lp = has && lastPatch(); $('ba').hidden = !lp;
  [...$('ba').children].forEach(b => b.classList.toggle('on', b.dataset.v === lp));
  $('patch').textContent = lp === 'after' ? 'Patch again with these settings' : 'Patch marked areas';
  const layerAct = has && act && !act.kids; $('lprops').hidden = !(has && act);
  if (has && act) { $('lop').value = Math.round(act.opacity / 2.55); $('lopv').textContent = $('lop').value; $('lclip').checked = !!act.clip; $('lclip').disabled = !layerAct; }
  ['lmerge', 'lfolder', 'ldup', 'lup', 'ldown', 'ldel', 'lren'].forEach(id => $(id).disabled = !has || !act);
  $('lungroup').disabled = !has || !pickedTop().some(n => n.kids);
}
$('undo').onclick = undo; $('redo').onclick = redo; $('cut').onclick = cut;
$('zin').onclick = () => { const [x, y] = centre(); zoomAt(view.s * 1.25, x, y); };
$('zout').onclick = () => { const [x, y] = centre(); zoomAt(view.s / 1.25, x, y); };
$('zfit').onclick = fit; $('zrot').onclick = resetRot; $('z100').onclick = () => { const [x, y] = centre(); zoomAt(1, x, y); };
const KEYS = { h: 'hand', l: 'lasso', p: 'poly', m: 'rect', s: 'selpen', b: 'brush', e: 'eraser', r: 'lefto' };
// Alt is a tool modifier here (subtract, zoom out). On Windows, pressing and releasing Alt alone makes the browser
// jump to its own menu, so the next keys go there. Swallow the bare Alt key on this page.
['keydown', 'keyup'].forEach(type => window.addEventListener(type, e => { if (e.key === 'Alt' || e.key === 'AltGraph') e.preventDefault(); }, true));
document.addEventListener('keydown', e => {
  const t = e.target; if ((t.tagName === 'INPUT' && !['range', 'checkbox', 'color', 'button'].includes(t.type)) || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || $('dsize').open) return;
  const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
  if (modShift !== e.shiftKey || modCtrl !== mod) { modShift = e.shiftKey; modCtrl = mod; stageCls(); }
  if (k === ' ') { if (!spaceDown) { spaceDown = true; stageCls(); requestDraw('tool'); } e.preventDefault(); return; }
  if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (mod && k === 'y') { e.preventDefault(); redo(); return; }
  if (!D) return;
  if (mod && k === 'd') { e.preventDefault(); deselect(); return; }
  if (mod && k === 'a') { e.preventDefault(); selectAll(); return; }
  if (mod && e.shiftKey && k === 'i') { e.preventDefault(); invertSel(); return; }
  if (mod && k === 'x') { e.preventDefault(); cut(); return; }
  if (mod) return;
  if (k === 'enter' && poly) { e.preventDefault(); closePoly(); return; }
  if (k === 'escape') { if (picking) { picking = false; $('eyed').classList.remove('on'); stageCls(); } cancelTool(); return; }
  if (k === 'backspace' && poly) { e.preventDefault(); poly.pts.pop(); if (!poly.pts.length) poly = null; requestDraw('tool'); return; }
  if (KEYS[k]) { setTool(KEYS[k]); return; }
  if ((k === '[' || k === ']') && hasSize(T.tool)) { const v = clamp(Math.round(T.size[T.tool] * (k === '[' ? 0.85 : 1.18) + (k === ']' ? 1 : -1)), 1, 400); T.size[T.tool] = v; $('size').value = v; $('sizev').textContent = v; saveSet(); requestDraw('tool'); }
});
document.addEventListener('keyup', e => { modShift = e.shiftKey; modCtrl = e.ctrlKey || e.metaKey; if (e.key === ' ') spaceDown = false; stageCls(); requestDraw('tool'); });
window.addEventListener('blur', () => { spaceDown = false; modShift = modCtrl = false; stageCls(); });
// ⋯ menu, cut tabs, pencil only, theme, patch panel
const pop = $('morepop');
$('more').onclick = e => { e.stopPropagation(); pop.hidden = !pop.hidden; $('more').classList.toggle('on', !pop.hidden); $('more').setAttribute('aria-expanded', !pop.hidden); };
document.addEventListener('pointerdown', e => { if (!pop.hidden && !pop.contains(e.target) && e.target !== $('more')) { pop.hidden = true; $('more').classList.remove('on'); $('more').setAttribute('aria-expanded', 'false'); } });
$('ctabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (!b) return; [...$('ctabs').children].forEach(x => x.classList.toggle('on', x === b)); $('tab-cut').hidden = b.dataset.tab !== 'cut'; $('tab-mark').hidden = b.dataset.tab !== 'mark'; $('tab-auto').hidden = b.dataset.tab !== 'auto'; });
$('penonly').checked = T.penOnly;
$('penonly').addEventListener('change', e => { T.penOnly = e.target.checked; saveSet(); status(T.penOnly ? 'Pencil only: the Apple Pencil draws, fingers move, zoom and rotate the view.' : 'Fingers draw too.'); });
const setTheme = t => { document.documentElement.dataset.theme = t; $('theme').textContent = t === 'dark' ? '☀' : '☾'; $('theme').title = t === 'dark' ? 'Light mode' : 'Dark mode'; try { localStorage.setItem('pc-theme', t); } catch (e) {} };
setTheme((() => { try { return localStorage.getItem('pc-theme') || 'dark'; } catch (e) { return 'dark'; } })());
$('theme').onclick = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
try { if (localStorage.getItem('pc-patch-open') === '0') $('patchbox').open = false; } catch (e) {}
$('patchbox').addEventListener('toggle', () => { try { localStorage.setItem('pc-patch-open', $('patchbox').open ? '1' : '0'); } catch (e) {} });
setTool('lasso'); ui();
window.__PC = { Work, leftoverErase, ui, list, get I() { return I; }, get D() { return D; }, get act() { return act; }, set act(n) { act = n; picked = new Set([n]); list(); ui(); }, picked: () => picked, T, H, open, cut, patch, mergeNodes, undo, redo, addSel, buildPSD, layers, setTool, get view() { return view; }, renderNodes, newFolder, moveNodes, where, setPicked: ns => { picked = new Set(ns); act = ns[0]; list(); ui(); } };
}
