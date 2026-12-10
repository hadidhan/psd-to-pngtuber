{
const $ = id => document.getElementById(id), C = Core;
const S = { psd: null, name: 'result', ps: 1, show: 'after', hide: new Set(), solo: null, color: [255, 0, 255], tol: 40, eyedrop: false, fillMode: 'stretch', dots: false };
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, w); c.height = Math.max(1, h); return c; };
const tick = () => new Promise(r => setTimeout(r, 16));
const status = t => $('status').textContent = t;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hex = c => '#' + c.map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase();
let dlNs = null;
(async () => { if (window.claude && claude.use) { try { dlNs = await claude.use('downloads'); } catch (e) { dlNs = null; } } })();

// ---------- marker colour ----------
try { const saved = JSON.parse(localStorage.getItem('mp-colour') || 'null'); if (saved && saved.c && saved.c.length === 3) { S.color = saved.c; S.tol = saved.t || 40; } } catch (e) {}
function setColor(c, fromUser) {
  S.color = c; $('hex').value = hex(c); $('col').value = hex(c).toLowerCase(); $('tol').value = S.tol; $('tolv').textContent = S.tol;
  document.querySelectorAll('.swb[data-c]').forEach(b => b.classList.toggle('on', b.dataset.c.toUpperCase() === hex(c)));
  document.querySelectorAll('.sw').forEach(e => e.style.background = hex(c));
  document.querySelectorAll('#intro code').forEach(e => e.textContent = hex(c));
  try { localStorage.setItem('mp-colour', JSON.stringify({ c, t: S.tol })); } catch (e) {}
  if (fromUser && S.psd) status('Marker colour ' + hex(c) + '. Click "Patch again with this colour" to apply it.');
}
const parseHex = v => { const m = /^#?([0-9a-f]{6})$/i.exec(v.trim()); return m ? [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)) : null; };
$('sws').addEventListener('click', e => { const b = e.target.closest('.swb[data-c]'); if (b) setColor(parseHex(b.dataset.c), true); });
$('col').addEventListener('input', e => setColor(parseHex(e.target.value), true));
$('hex').addEventListener('change', e => { const c = parseHex(e.target.value); if (c) setColor(c, true); else $('hex').value = hex(S.color); });
$('tol').addEventListener('input', e => { S.tol = +e.target.value; $('tolv').textContent = S.tol; try { localStorage.setItem('mp-colour', JSON.stringify({ c: S.color, t: S.tol })); } catch (er) {} });
$('eyed').addEventListener('click', () => { S.eyedrop = !S.eyedrop; $('eyed').classList.toggle('on', S.eyedrop); $('stage').classList.toggle('eyedrop', S.eyedrop);
  if (S.eyedrop) { S.show = 'before'; seg(); draw(); status('Click on a marked area in the preview to take its colour.'); } });
$('rerun').addEventListener('click', () => patchAll());
$('dots').addEventListener('change', e => { S.dots = e.target.checked; if (S.psd) status('Colour dots ' + (S.dots ? 'on' : 'off') + '. Click "Patch again with this colour" to apply it.'); });
$('fmode').addEventListener('change', e => { S.fillMode = e.target.value; if (S.psd) status('Fill style changed. Click "Patch again with this colour" to apply it.'); });
setColor(S.color);

function isMark(r, g, b, a) { if (a === 0) return false; const [R, G, B] = S.color; const d = (r - R) ** 2 + (g - G) ** 2 + (b - B) ** 2; return d <= S.tol * S.tol * 3; }

// ---------- open + patch ----------
async function open(f) {
  if (!f) return; if (!/\.psd$/i.test(f.name)) return status('Please choose a .psd file.');
  S.name = f.name.replace(/\.[^.]+$/, '');
  showBusy('Reading ' + f.name + '…');
  try {
    const psd = await C.readPSD(await f.arrayBuffer(), p => { bar(p * 0.4); return tick(); });
    psd.layers.forEach(l => { l.orig = l.rgba; });
    S.psd = psd; S.hide.clear(); S.solo = null;
    S.ps = Math.min(1, 2600 / Math.max(psd.width, psd.height));
    psd.layers.forEach(l => { l.cOrig = cache(l, l.orig); });
    $('intro').hidden = true; $('dl').disabled = false; $('rerun').disabled = false; $('eyed').disabled = false;
    fit();
    await patchAll(true);
  } catch (e) { console.error(e); status('Could not open the file: ' + e.message); hideBusy(); }
}
async function patchAll(fresh) {
  if (!S.psd) return; const psd = S.psd;
  if (!fresh) showBusy('Patching…');
  try {
    const todo = [];
    for (const l of psd.layers) {
      l.rgba = l.orig; l.state = null; l.cAfter = l.cOrig;
      if (!l.orig) continue;
      const n = l.w * l.h, fill = new Uint8Array(n), src = new Uint8Array(n); let m = 0;
      for (let k = 0; k < n; k++) { const j = k * 4; if (isMark(l.orig[j], l.orig[j + 1], l.orig[j + 2], l.orig[j + 3])) { fill[k] = 1; m++; } else if (l.orig[j + 3] > 127) src[k] = 1; }
      if (m >= 16) todo.push({ l, fill, src, m }); // ignore a few stray pixels that happen to match
    }
    $('busyt').textContent = todo.length ? 'Patching ' + todo.length + ' layers…' : 'No marked areas found';
    for (let i = 0; i < todo.length; i++) {
      const { l, fill, src, m } = todo[i];
      const r = C.autofill(l.orig, src, fill, l.w, l.h, { clean: 2, mode: S.fillMode === 'main' ? null : S.fillMode, dots: S.dots });
      l.marked = m;
      if (r.ok) { l.rgba = r.rgba; l.state = 'ok'; l.cAfter = cache(l, l.rgba); } else l.state = 'bad';
      bar(0.4 + 0.6 * (i + 1) / todo.length); await tick();
    }
    $('ba').hidden = !todo.length; list(); draw();
    const bad = psd.layers.filter(l => l.state === 'bad').map(l => l.name);
    status(todo.length ? `${todo.length - bad.length} of ${todo.length} layers patched with marker ${hex(S.color)}.` + (bad.length ? ' Could not patch (the layer has no colour left to sample): ' + bad.join(', ') + '. Their marker was left in place.' : ' Check the result, then download.')
      : `No ${hex(S.color)} areas found in ${psd.layers.length} layers. If you marked with another colour, pick it on the right (or use "Pick the colour from the preview") and patch again.`);
  } catch (e) { console.error(e); status('Patching failed: ' + e.message); }
  finally { hideBusy(); }
}
function cache(l, rgba) {
  if (!rgba) return null;
  const f = mk(l.w, l.h); f.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, l.w * l.h * 4), l.w, l.h), 0, 0);
  const c = mk(Math.ceil(l.w * S.ps), Math.ceil(l.h * S.ps)), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(f, 0, 0, c.width, c.height); return c;
}
function showBusy(t) { $('busyt').textContent = t; $('busy').style.display = 'grid'; bar(0); }
function hideBusy() { $('busy').style.display = 'none'; }
function bar(p) { $('bar').firstChild.style.width = Math.round(p * 100) + '%'; }

// ---------- layer list (all layers, with folders) ----------
function list() {
  const L = S.psd.layers; let prev = [], html = '';
  L.forEach((l, i) => {
    const P = l.path; let k = 0; while (k < prev.length && k < P.length && prev[k].id === P[k].id) k++;
    for (let j = k; j < P.length; j++) html += `<div class="lrow grp" style="padding-left:${6 + j * 14}px"><span></span><span class="n">▾ ${esc(P[j].name)}${P[j].hidden ? ' (hidden in file)' : ''}</span><span></span></div>`;
    prev = P;
    const tag = l.state === 'ok' ? '<span class="tag ok">patched</span>' : l.state === 'bad' ? '<span class="tag bad">failed</span>' : '';
    const fileHidden = l.hidden || P.some(g => g.hidden);
    html += `<div class="lrow${S.solo === l ? ' sel' : ''}${fileHidden ? ' dim' : ''}" style="padding-left:${6 + P.length * 14}px"><input type="checkbox" data-eye="${i}" ${visible(l) ? 'checked' : ''} title="Show in preview"><span class="n" data-solo="${i}" title="View this layer on its own">${l.clip ? '<span class="cl">↳</span>' : ''}${esc(l.name)}</span>${tag}</div>`;
  });
  $('list').innerHTML = html;
  const nOk = L.filter(l => l.state === 'ok').length, nBad = L.filter(l => l.state === 'bad').length;
  $('lh').textContent = `Layers (${L.length})` + (nOk + nBad ? ` · ${nOk} patched` + (nBad ? `, ${nBad} failed` : '') : '');
  $('solo').hidden = !S.solo;
  if (S.solo) $('solo').innerHTML = `<span>Viewing only <b>${esc(S.solo.name)}</b></span><button id="soloX">Show all</button>`;
}
const fileHiddenOf = l => l.hidden || l.path.some(g => g.hidden);
const visible = l => S.hide.has(l) ? false : (S.hide.has('show:' + S.psd.layers.indexOf(l)) ? true : !fileHiddenOf(l));
$('list').addEventListener('click', e => {
  const eye = e.target.dataset.eye, so = e.target.closest('[data-solo]');
  if (eye !== undefined) { const l = S.psd.layers[+eye], key = 'show:' + eye; S.hide.delete(l); S.hide.delete(key); if (e.target.checked !== !fileHiddenOf(l)) S.hide.add(e.target.checked ? key : l); draw(); return; }
  if (so) { const l = S.psd.layers[+so.dataset.solo]; S.solo = S.solo === l ? null : l; list(); fit(); draw(); }
});
$('solo').addEventListener('click', e => { if (e.target.id === 'soloX') { S.solo = null; list(); fit(); draw(); } });
function seg() { [...$('ba').children].forEach(x => x.classList.toggle('on', x.dataset.v === S.show)); }
$('ba').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; S.show = b.dataset.v; seg(); draw(); });

// ---------- preview ----------
const BL = { 'mul ': 'multiply', 'scrn': 'screen', 'over': 'overlay', 'dark': 'darken', 'lite': 'lighten', 'lddg': 'lighter', 'sLit': 'soft-light', 'hLit': 'hard-light', 'diff': 'difference', 'div ': 'color-dodge', 'idiv': 'color-burn', 'hue ': 'hue', 'sat ': 'saturation', 'colr': 'color', 'lum ': 'luminosity' };
function compose(scale, pick, isHidden) {
  const W = Math.ceil(S.psd.width * scale), H = Math.ceil(S.psd.height * scale), out = mk(W, H), x = out.getContext('2d');
  const put = (g, l, c) => { g.globalAlpha = l.opacity / 255; g.globalCompositeOperation = BL[l.blend] || 'source-over'; g.drawImage(c, l.left * scale, l.top * scale, l.w * scale, l.h * scale); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; };
  let run = null;
  const flush = () => { if (!run) return; const [b, ...cl] = run; run = null; const bc = pick(b); if (!bc || isHidden(b)) return;
    if (!cl.length) return put(x, b, bc);
    const t = mk(W, H), tx = t.getContext('2d'); tx.drawImage(bc, b.left * scale, b.top * scale, b.w * scale, b.h * scale);
    for (const c of cl) { const cc = pick(c); if (cc && !isHidden(c)) put(tx, c, cc); }
    tx.globalCompositeOperation = 'destination-in'; tx.drawImage(bc, b.left * scale, b.top * scale, b.w * scale, b.h * scale);
    x.globalAlpha = b.opacity / 255; x.globalCompositeOperation = BL[b.blend] || 'source-over'; x.drawImage(t, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; };
  for (const l of S.psd.layers.slice().reverse()) { if (l.clip && run) run.push(l); else { flush(); run = [l]; } }
  flush(); return out;
}
const cv = $('cv'), ctx = cv.getContext('2d'); let view = { s: 1, ox: 0, oy: 0 }, comp = null;
function fit() { const r = $('stage').getBoundingClientRect(); if (!S.psd) return;
  const b = S.solo && S.solo.orig ? { x: S.solo.left, y: S.solo.top, w: S.solo.w, h: S.solo.h } : { x: 0, y: 0, w: S.psd.width, h: S.psd.height };
  const s = Math.min(r.width / b.w, r.height / b.h) * 0.92; view = { s, ox: (r.width - b.w * s) / 2 - b.x * s, oy: (r.height - b.h * s) / 2 - b.y * s }; }
function draw(keep) {
  const r = $('stage').getBoundingClientRect(), d = devicePixelRatio || 1; cv.width = r.width * d; cv.height = r.height * d;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height); if (!S.psd) return;
  const pick = l => S.show === 'before' ? l.cOrig : l.cAfter;
  if (!keep || !comp) comp = S.solo ? compose(S.ps, l => l === S.solo ? pick(l) : null, l => l !== S.solo) : compose(S.ps, pick, l => !visible(l));
  const k = view.s / S.ps; ctx.setTransform(k * d, 0, 0, k * d, view.ox * d, view.oy * d);
  if (!S.solo) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, comp.width, comp.height); }
  else { ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.lineWidth = 1 / k; ctx.strokeRect(0, 0, comp.width, comp.height); }
  ctx.drawImage(comp, 0, 0);
}
new ResizeObserver(() => { fit(); draw(true); }).observe($('stage'));
let drag = null;
cv.addEventListener('pointerdown', e => {
  if (S.eyedrop && comp) {
    const r = cv.getBoundingClientRect(), x = Math.floor(((e.clientX - r.left) - view.ox) / view.s * S.ps), y = Math.floor(((e.clientY - r.top) - view.oy) / view.s * S.ps);
    if (x >= 0 && y >= 0 && x < comp.width && y < comp.height) { const p = comp.getContext('2d').getImageData(x, y, 1, 1).data;
      if (p[3] > 0) { setColor([p[0], p[1], p[2]]); status('Took ' + hex(S.color) + '. Click "Patch again with this colour" to apply it.'); } }
    S.eyedrop = false; $('eyed').classList.remove('on'); $('stage').classList.remove('eyedrop'); return;
  }
  drag = { x: e.clientX, y: e.clientY, ox: view.ox, oy: view.oy }; cv.setPointerCapture(e.pointerId); });
cv.addEventListener('pointermove', e => { if (!drag) return; view.ox = drag.ox + e.clientX - drag.x; view.oy = drag.oy + e.clientY - drag.y; draw(true); });
cv.addEventListener('pointerup', () => drag = null);
cv.addEventListener('wheel', e => { if (!S.psd) return; e.preventDefault(); const r = cv.getBoundingClientRect(), cx = e.clientX - r.left, cy = e.clientY - r.top, ns = Math.min(16, Math.max(0.02, view.s * Math.exp(-e.deltaY * 0.0015))); view.ox = cx - (cx - view.ox) * ns / view.s; view.oy = cy - (cy - view.oy) * ns / view.s; view.s = ns; draw(true); }, { passive: false });

// ---------- export ----------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function zipStore(name, chunks) {
  let crc = 0xFFFFFFFF, size = 0; for (const c of chunks) { for (let i = 0; i < c.length; i++) crc = CRC[(crc ^ c[i]) & 255] ^ (crc >>> 8); size += c.length; } crc = (crc ^ 0xFFFFFFFF) >>> 0;
  const nb = new TextEncoder().encode(name), lh = new DataView(new ArrayBuffer(30)), cd = new DataView(new ArrayBuffer(46)), end = new DataView(new ArrayBuffer(22));
  lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint32(14, crc, true); lh.setUint32(18, size, true); lh.setUint32(22, size, true); lh.setUint16(26, nb.length, true);
  cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true); cd.setUint16(8, 0x0800, true); cd.setUint32(16, crc, true); cd.setUint32(20, size, true); cd.setUint32(24, size, true); cd.setUint16(28, nb.length, true);
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, 1, true); end.setUint16(10, 1, true); end.setUint32(12, 46 + nb.length, true); end.setUint32(16, 30 + nb.length + size, true);
  return new Blob([lh, nb, ...chunks, cd, nb, end], { type: 'application/zip' });
}
$('dl').onclick = async () => {
  if (!S.psd) return; showBusy('Building the PSD…'); await tick(); await tick();
  try {
    let composite = null;
    try { composite = compose(1, l => l.rgba ? (() => { const f = mk(l.w, l.h); f.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(l.rgba.buffer, l.rgba.byteOffset, l.w * l.h * 4), l.w, l.h), 0, 0); return f; })() : null, fileHiddenOf).getContext('2d').getImageData(0, 0, S.psd.width, S.psd.height).data; } catch (e) { console.warn('composite skipped', e); }
    const chunks = C.writePSD({ width: S.psd.width, height: S.psd.height, composite,
      layers: S.psd.layers.map(l => ({ name: l.name, x: l.left, y: l.top, w: l.w, h: l.h, rgba: l.rgba, hidden: l.hidden, opacity: l.opacity, blend: l.blend, clip: l.clip, path: l.path })) });
    const fname = S.name + '_patched.psd';
    if (dlNs) {
      try { await dlNs.save({ filename: S.name + '_patched.zip', data: zipStore(fname, chunks) }); status('Saved as ' + S.name + '_patched.zip. Unzip it, then open the PSD in your art app.'); }
      catch (e) { status(e.code === 'declined' ? 'Download cancelled.' : 'Download failed (' + e.code + ').'); }
    } else {
      const url = URL.createObjectURL(new Blob(chunks)), a = document.createElement('a'); a.href = url; a.download = fname; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
      status('Saved: ' + fname + '. Layer names, order, groups, blend modes and clipping are kept as they were.');
    }
  } catch (e) { console.error(e); status('Could not build the PSD: ' + e.message); }
  finally { hideBusy(); }
};
$('file').addEventListener('change', e => open(e.target.files[0]));
['dragover', 'drop'].forEach(ev => document.addEventListener(ev, e => { e.preventDefault(); if (ev === 'drop') open(e.dataTransfer.files[0]); }));
window.__TM = { S, open, patchAll, setColor };
}
