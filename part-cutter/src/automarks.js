// ===== Auto cut from rough marks (MARKS folder) =====
// The artist paints one rough mark per part (the whole part, also the bit hidden behind others), ordered front -> back.
// analyze(): decides which part owns every visible pixel. The rough marks decide, except where a strong colour edge
// runs close to the rough border: there the border snaps to the edge (watershed). Thin dark lines on a front/back
// border are copied to the front part (its outline) and painted over on the back part.
const AutoMarks = (() => {
  // seeded watershed with a bucket queue on typed arrays (a pixel gets its label when first reached)
  function watershed(grad, w, h, markers, mask) {
    const n = w * h, lab = new Int16Array(n).fill(-1), head = new Int32Array(256).fill(-1), tail = new Int32Array(256).fill(-1), next = new Int32Array(n).fill(-1);
    const push = (k, g) => { if (tail[g] < 0) head[g] = k; else next[tail[g]] = k; tail[g] = k; next[k] = -1; };
    for (let k = 0; k < n; k++) if (markers[k] >= 0 && mask[k]) { lab[k] = markers[k]; push(k, 0); }
    let lvl = 0;
    while (lvl < 256) {
      const k = head[lvl]; if (k < 0) { lvl++; continue; }
      head[lvl] = next[k]; if (head[lvl] < 0) tail[lvl] = -1;
      const x = k % w, l = lab[k];
      if (k >= w) vis(k - w); if (k < n - w) vis(k + w); if (x > 0) vis(k - 1); if (x < w - 1) vis(k + 1);
      function vis(q) { if (lab[q] < 0 && mask[q]) { lab[q] = l; push(q, Math.max(grad[q], lvl)); } }
    }
    return lab;
  }
  function boxSum(src, w, h, r) {
    const I = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) { let s = 0; for (let x = 0; x < w; x++) { s += src[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + s; } }
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) { const a = Math.max(0, y - r), b = Math.min(h, y + r + 1); for (let x = 0; x < w; x++) { const c = Math.max(0, x - r), e = Math.min(w, x + r + 1); out[y * w + x] = I[b * (w + 1) + e] - I[a * (w + 1) + e] - I[b * (w + 1) + c] + I[a * (w + 1) + c]; } }
    return out;
  }
  // art: rgba (w x h); R: rough owner per pixel (front wins, -1 none). Returns lab (REST = nM for unmarked art) and lineTo.
  // marks (optional): [{ x, y, w, h, m }] each part's own mark at analysis size, used to give a part swallowed by a
  // rough mark in front of it a seed of its own, so a real colour edge can still win it back
  function analyze(art, w, h, R, nM, { band = 16, edgeGate = 40, minIsland = 80, lineDark = 22, lineReach = 6, marks = null } = {}) {
    const N = w * h, REST = nM, A = new Uint8Array(N); for (let k = 0; k < N; k++) A[k] = art[k * 4 + 3] > 20 ? 1 : 0;
    const Rl = k => R[k] >= 0 ? R[k] : REST;
    // seeds: at least `band` px inside the rough marks, or half-way in for thin parts
    const notB = new Uint8Array(N).fill(1);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const k = y * w + x, r = R[k]; if ((x < w - 1 && R[k + 1] !== r) || (y < h - 1 && R[k + w] !== r)) { notB[k] = 0; if (x < w - 1) notB[k + 1] = 0; if (y < h - 1) notB[k + w] = 0; } }
    const D = Core.distIn(notB, w, h), maxD = new Float32Array(nM + 1);
    for (let k = 0; k < N; k++) if (A[k] && D[k] > maxD[Rl(k)]) maxD[Rl(k)] = D[k];
    const mk = new Int16Array(N).fill(-1);
    for (let k = 0; k < N; k++) if (A[k]) { const r = Rl(k); if (D[k] >= Math.min(band, Math.max(1, maxD[r] * 0.5))) mk[k] = r; }
    if (marks) {
      const sc = new Int32Array(nM + 1); for (let k = 0; k < N; k++) if (mk[k] >= 0) sc[mk[k]]++;
      for (let i = nM - 1; i >= 0; i--) { // back -> front: a nearer part's seed wins
        const M = marks[i]; if (!M || sc[i] >= 20) continue;
        const di = Core.distIn(M.m, M.w, M.h); let md = 0; for (let k = 0; k < di.length; k++) if (di[k] > md) md = di[k];
        const need = Math.max(1, Math.min(band, md * 0.5));
        for (let y = 0; y < M.h; y++) for (let x = 0; x < M.w; x++) { const X = M.x + x, Y = M.y + y; if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
          const k = Y * w + X; if (M.m[y * M.w + x] && di[y * M.w + x] >= need && A[k]) mk[k] = i; }
      }
    }
    const grad = Core.gradient(art, w, h), lab = watershed(grad, w, h, mk, A);
    // trust the watershed only where its new border runs along a strong colour edge; elsewhere the rough mark wins
    const comp = new Int32Array(N).fill(-1), st = [];
    for (let s0 = 0; s0 < N; s0++) {
      if (!A[s0] || lab[s0] < 0 || lab[s0] === Rl(s0) || comp[s0] >= 0) continue;
      const a = Rl(s0), b = lab[s0], px = []; comp[s0] = 1; st.push(s0);
      while (st.length) { const k = st.pop(); px.push(k); const x = k % w;
        for (const q of [k - w, k + w, x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1]) if (q >= 0 && q < N && comp[q] < 0 && A[q] && lab[q] === b && Rl(q) === a) { comp[q] = 1; st.push(q); } }
      let gs = 0, gn = 0;
      for (const k of px) { const x = k % w; for (const q of [k - w, k + w, x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1]) if (q >= 0 && q < N && A[q] && lab[q] === a) { gs += Math.max(grad[k], grad[q]); gn++; } }
      if (!(gn > 0 && gs / gn >= edgeGate)) for (const k of px) lab[k] = a;
    }
    // crumbs: small pieces cut off from the rest of their part go to the part around them
    if (minIsland > 0) {
      const seen = new Uint8Array(N), big = new Int32Array(nM + 2), pieces = [], c = [];
      for (let s0 = 0; s0 < N; s0++) { if (seen[s0] || lab[s0] < 0) continue; const l = lab[s0]; c.length = 0; seen[s0] = 1; st.push(s0);
        while (st.length) { const k = st.pop(); c.push(k); const x = k % w; for (const q of [k - w, k + w, x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1]) if (q >= 0 && q < N && !seen[q] && lab[q] === l) { seen[q] = 1; st.push(q); } }
        if (c.length > big[l]) big[l] = c.length; if (c.length < minIsland) pieces.push(c.slice()); }
      for (const px of pieces) { const l = lab[px[0]]; if (px.length >= big[l]) continue; const votes = new Map();
        for (const k of px) { const x = k % w; for (const q of [k - w, k + w, x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1]) if (q >= 0 && q < N && lab[q] >= 0 && lab[q] !== l) votes.set(lab[q], (votes.get(lab[q]) || 0) + 1); }
        let best = -1, bv = 0; for (const [q, v] of votes) if (v > bv) { bv = v; best = q; } if (best >= 0) for (const k of px) lab[k] = best; }
    }
    // dark lines on a border with a part in front: the front part keeps a copy, the back part paints them over
    const lum = new Float32Array(N); for (let k = 0; k < N; k++) lum[k] = (art[k * 4] * 0.3 + art[k * 4 + 1] * 0.59 + art[k * 4 + 2] * 0.11) * (art[k * 4 + 3] / 255);
    const ls = boxSum(lum, w, h, 5), cnt = boxSum(Float32Array.from(A), w, h, 5), lineTo = new Int16Array(N).fill(-1);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const k = y * w + x, l = lab[k]; if (l < 0 || l >= nM) continue;
      if (lum[k] > (cnt[k] > 0 ? ls[k] / cnt[k] : 0) - lineDark) continue;
      let best = l;
      for (let dy = -lineReach; dy <= lineReach; dy++) { const yy = y + dy; if (yy < 0 || yy >= h) continue; for (let dx = -lineReach; dx <= lineReach; dx++) { const xx = x + dx; if (xx < 0 || xx >= w) continue; const q = lab[yy * w + xx]; if (q >= 0 && q < best) best = q; } }
      if (best < l) lineTo[k] = best;
    }
    return { lab, lineTo, REST };
  }
  // upscale a label map (w x h) to the full size W x H, only for the crop X0,Y0,CW,CH; each pixel takes the label
  // with the most bilinear weight among its 4 nearest, so borders come out smooth instead of blocky
  function upCrop(lab, w, h, W, H, X0, Y0, CW, CH) {
    const out = new Int16Array(CW * CH), sx = w / W, sy = h / H;
    for (let Y = 0; Y < CH; Y++) { const fy = Math.max(0, Math.min(h - 1, (Y + Y0 + 0.5) * sy - 0.5)), y0 = Math.floor(fy), y1 = Math.min(h - 1, y0 + 1), ty = fy - y0;
      for (let X = 0; X < CW; X++) { const fx = Math.max(0, Math.min(w - 1, (X + X0 + 0.5) * sx - 0.5)), x0 = Math.floor(fx), x1 = Math.min(w - 1, x0 + 1), tx = fx - x0;
        const a = lab[y0 * w + x0], b = lab[y0 * w + x1], c = lab[y1 * w + x0], d = lab[y1 * w + x1];
        if (a === b && a === c && a === d) { out[Y * CW + X] = a; continue; }
        const wa = (1 - tx) * (1 - ty), wb = tx * (1 - ty), wc = (1 - tx) * ty, wd = tx * ty;
        let best = a, bw = -1; for (const l of [a, b, c, d]) { const s = (a === l ? wa : 0) + (b === l ? wb : 0) + (c === l ? wc : 0) + (d === l ? wd : 0); if (s > bw) { bw = s; best = l; } }
        out[Y * CW + X] = best; } }
    return out;
  }
  // One part, on a crop: art (rgba), lab/lineTo for the crop, mark = this part's own rough mark (0/1).
  // Visible = art pixels it owns + border lines copied from the part behind; hidden = its mark where a part in front covers it.
  // Returns { rgba, ok, hidden } (rgba is a new buffer, alpha 0 outside the part).
  function buildPart(art, lab, lineTo, mark, w, h, i, { mode = 'stretch', outline = true } = {}) {
    const n = w * h, rgba = new Uint8ClampedArray(n * 4), src = new Uint8Array(n), fill = new Uint8Array(n); let hid = 0;
    for (let k = 0; k < n; k++) {
      const l = lab[k], a = art[k * 4 + 3]; if (!a && !mark[k]) continue;
      const own = l === i && a, copy = lineTo[k] === i && a, behind = l === i && lineTo[k] >= 0 && lineTo[k] < i;
      const covered = mark[k] && l >= 0 && l < i;
      if ((own && !behind) || copy) { const j = k * 4; rgba[j] = art[j]; rgba[j + 1] = art[j + 1]; rgba[j + 2] = art[j + 2]; rgba[j + 3] = a; if (a > 127) src[k] = 1; }
      else if (behind || covered) { fill[k] = 1; hid++; }
    }
    if (!hid) return { rgba, ok: true, hidden: 0 };
    // rough marks are wobbly: smooth the hidden shape a little, never into pixels the part shows
    const P = new Uint8Array(n); for (let k = 0; k < n; k++) P[k] = fill[k] || rgba[k * 4 + 3] > 0 ? 1 : 0;
    const sm = smoothMask(P, w, h, 2);
    for (let k = 0; k < n; k++) if (fill[k] || sm[k]) fill[k] = sm[k] && !(rgba[k * 4 + 3] > 0) && (mark[k] || fill[k]) ? 1 : 0;
    const r = Core.autofill(rgba, src, fill, w, h, { clean: 1, mode });
    if (!r.ok) { // nothing to take colour from: keep the hidden area in the marker colour so it is easy to find
      return { rgba, ok: false, hidden: hid, fill };
    }
    const out = new Uint8ClampedArray(r.rgba.buffer, r.rgba.byteOffset, n * 4);
    if (outline) continueOutline(out, rgba, fill, w, h);
    return { rgba: out, ok: true, hidden: hid };
  }
  function smoothMask(m, w, h, r) { const b = boxSum(Float32Array.from(m), w, h, r), a = (2 * r + 1) ** 2; return Uint8Array.from(b, v => v / a >= 0.5 ? 1 : 0); }
  // if the part's visible silhouette has an outline, draw the same outline along the silhouette of its hidden area
  function continueOutline(out, vis, fill, w, h) {
    const n = w * h, P = new Uint8Array(n); for (let k = 0; k < n; k++) P[k] = vis[k * 4 + 3] > 127 || fill[k] ? 1 : 0;
    const d = Core.distIn(P, w, h), lum = k => vis[k * 4] * 0.3 + vis[k * 4 + 1] * 0.59 + vis[k * 4 + 2] * 0.11;
    let ring = 0; const cs = [];
    for (let k = 0; k < n; k++) { if (fill[k] || !(vis[k * 4 + 3] > 127) || d[k] > 2.5) continue; ring++;
      const x = k % w, y = (k / w) | 0; let inner = 0, c = 0;
      for (let dy = -5; dy <= 5; dy += 5) for (let dx = -5; dx <= 5; dx += 5) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; const q = yy * w + xx; if (d[q] > 5 && !fill[q] && vis[q * 4 + 3] > 127) { inner += lum(q); c++; } }
      if (c && lum(k) < inner / c - 35) cs.push(k); }
    if (ring < 40 || cs.length / ring < 0.45) return false;
    const med = ch => { const a = cs.map(k => vis[k * 4 + ch]).sort((p, q) => p - q); return a[a.length >> 1]; }, col = [med(0), med(1), med(2)];
    let deep = 0; for (const k of cs) deep += d[k]; const width = Math.max(1, Math.min(6, (deep / cs.length) * 2));
    for (let k = 0; k < n; k++) { if (!fill[k]) continue; const a = Math.max(0, Math.min(1, width + 0.5 - d[k])); if (!a) continue;
      for (let c = 0; c < 3; c++) out[k * 4 + c] = out[k * 4 + c] * (1 - a) + col[c] * a; }
    return true;
  }
  return { analyze, upCrop, buildPart, watershed };
})();
if (typeof module !== 'undefined') module.exports = AutoMarks;
