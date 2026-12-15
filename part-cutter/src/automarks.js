// ===== Auto cut from rough marks (MARKS folder) =====
// The artist paints one rough mark per part (the whole part, also the bit hidden behind others), ordered front -> back.
// analyze() decides which part owns every visible pixel. It works like a fill tool that "refers to" the lineart:
// the art is split into areas closed by lines, and each area goes to a part. The rough marks only say which parts
// are candidates for an area; when several marks cover it, the area's colours decide (compared with the colours deep
// inside each part's own mark). Lines then go to the frontmost part they touch, so a part keeps its outline.
const AutoMarks = (() => {
  const N4 = (k, w, n) => [k - w, k + w, k % w ? k - 1 : -1, (k + 1) % w ? k + 1 : -1].filter(q => q >= 0 && q < n);
  function boxSum(src, w, h, r) {
    const I = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) { let s = 0; for (let x = 0; x < w; x++) { s += src[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + s; } }
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) { const a = Math.max(0, y - r), b = Math.min(h, y + r + 1); for (let x = 0; x < w; x++) { const c = Math.max(0, x - r), e = Math.min(w, x + r + 1); out[y * w + x] = I[b * (w + 1) + e] - I[a * (w + 1) + e] - I[b * (w + 1) + c] + I[a * (w + 1) + c]; } }
    return out;
  }
  // running max / min over a window of 2r+1 along rows, then columns: a square dilation / erosion
  function run1(src, dst, len, stride, count, cstride, r, isMax) {
    const buf = new Float32Array(len);
    for (let c = 0; c < count; c++) {
      const o = c * cstride;
      for (let i = 0; i < len; i++) buf[i] = src[o + i * stride];
      for (let i = 0; i < len; i++) { let v = isMax ? -1e9 : 1e9; const a = Math.max(0, i - r), b = Math.min(len - 1, i + r);
        for (let j = a; j <= b; j++) { const t = buf[j]; if (isMax ? t > v : t < v) v = t; } // windows are a line width, small
        dst[o + i * stride] = v; }
    }
  }
  function morph(src, w, h, r, isMax) { const t = new Float32Array(w * h), o = new Float32Array(w * h); run1(src, t, w, 1, h, w, r, isMax); run1(t, o, h, w, w, 1, r, isMax); return o; }

  // art: rgba (w x h). R: rough owner per pixel (front wins, -1 none). marks: [{ x, y, w, h, m }] per part at this size.
  // Returns { lab (Int16: -1 transparent, nM = art no mark covers), line (Uint8), REST }.
  function analyze(art, w, h, R, marks, nM, { shade = null, lineW = 4, lineDark = 28, edge = 70, band = 10, minArea = 12 } = {}) {
    const N = w * h, REST = nM, A = new Uint8Array(N), lum = new Float32Array(N), st = [];
    for (let k = 0; k < N; k++) { A[k] = art[k * 4 + 3] > 20 ? 1 : 0; lum[k] = A[k] ? art[k * 4] * 0.3 + art[k * 4 + 1] * 0.59 + art[k * 4 + 2] * 0.11 : 255; }
    // 1. lines: thin dark strokes = pixels much darker than a closing (dilate, then erode) of the brightness
    const r = Math.max(2, Math.round(lineW)), clo = morph(morph(lum, w, h, r, true), w, h, r, false), line = new Uint8Array(N);
    for (let k = 0; k < N; k++) if (A[k] && clo[k] - lum[k] > lineDark) line[k] = 1;
    // areas are also closed by strong colour edges (two flat colours meeting without a line between them)
    const grad = Core.gradient(art, w, h), bar = new Uint8Array(N);
    for (let k = 0; k < N; k++) if (line[k] || grad[k] >= edge) bar[k] = 1;
    // 2. areas closed by lines (4-connected); tiny ones are treated like line pixels
    const reg = new Int32Array(N).fill(-1), size = [];
    for (let s0 = 0; s0 < N; s0++) { if (!A[s0] || bar[s0] || reg[s0] >= 0) continue; const id = size.length; let c = 0; reg[s0] = id; st.push(s0);
      while (st.length) { const k = st.pop(); c++; const x = k % w; for (const q of [k - w, k + w, x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1]) if (q >= 0 && q < N && reg[q] < 0 && A[q] && !bar[q]) { reg[q] = id; st.push(q); } }
      size.push(c); }
    const nR = size.length;
    // 3. how much of each area every mark covers
    const cov = new Array(nR), tmp = new Int32Array(nR), touched = [], mArea = new Float64Array(nM);
    for (let i = 0; i < nM; i++) { const M = marks[i]; if (!M) continue;
      for (let y = 0; y < M.h; y++) { const Y = M.y + y; if (Y < 0 || Y >= h) continue; for (let x = 0; x < M.w; x++) { const X = M.x + x; if (X < 0 || X >= w || !M.m[y * M.w + x]) continue; const k = Y * w + X; if (!A[k]) continue; mArea[i]++; const g = reg[k]; if (g < 0) continue; if (!tmp[g]++) touched.push(g); } }
      for (const g of touched) { (cov[g] || (cov[g] = [])).push(i, tmp[g]); tmp[g] = 0; } touched.length = 0; }
    // 4. colours of each part = histogram (4 bits per channel) of its rough area, well away from other marks
    const notB = new Uint8Array(N).fill(1);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const k = y * w + x, q = R[k]; if ((x < w - 1 && R[k + 1] !== q) || (y < h - 1 && R[k + w] !== q)) { notB[k] = 0; if (x < w - 1) notB[k + 1] = 0; if (y < h - 1) notB[k + w] = 0; } }
    const D = Core.distIn(notB, w, h), maxD = new Float32Array(nM + 1);
    for (let k = 0; k < N; k++) if (R[k] >= 0 && A[k] && D[k] > maxD[R[k]]) maxD[R[k]] = D[k];
    const bin = k => ((art[k * 4] >> 4) << 8) | ((art[k * 4 + 1] >> 4) << 4) | (art[k * 4 + 2] >> 4);
    const NP = nM + 1, hist = new Float32Array(NP * 4096), hn = new Float64Array(NP); // NP: parts + "unmarked"
    const addH = (i, k) => { hist[i * 4096 + bin(k)]++; hn[i]++; };
    for (let k = 0; k < N; k++) { const i = R[k]; if (!A[k] || line[k]) continue; if (i < 0) { addH(REST, k); continue; } if (D[k] >= Math.min(band, Math.max(1, maxD[i] * 0.5))) addH(i, k); }
    const useRest = hn[REST] >= 500; // art nobody marked can sit in front of a part's hidden bit (hair over the scalp)
    for (let i = 0; i < nM; i++) if (hn[i] < 30) { const M = marks[i]; if (!M) continue; // nothing of its own in front: use its whole mark
      for (let y = 0; y < M.h; y++) for (let x = 0; x < M.w; x++) { const X = M.x + x, Y = M.y + y; if (X < 0 || Y < 0 || X >= w || Y >= h || !M.m[y * M.w + x]) continue; const k = Y * w + X; if (A[k] && !line[k]) addH(i, k); } }
    // colours just outside a part's mark are what it sits on (skin around eyes, mouth or nose): take them out of the
    // part's colours, so only what is special to the part is left (a closed mouth drawn on skin keeps no skin at all)
    const ring = new Float32Array(nM * 4096), rn = new Float64Array(nM), rw = band * 2;
    for (let i = 0; i < nM; i++) { const M = marks[i]; if (!M) continue;
      const pw = M.w + 2 * rw, ph = M.h + 2 * rw, pm = new Uint8Array(pw * ph);
      for (let y = 0; y < M.h; y++) for (let x = 0; x < M.w; x++) pm[(y + rw) * pw + x + rw] = M.m[y * M.w + x] ? 0 : 1;
      for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) if (y < rw || x < rw || y >= rw + M.h || x >= rw + M.w) pm[y * pw + x] = 1;
      const dd = Core.distIn(pm, pw, ph); // distance from the mark, outside it
      for (let y = 0; y < ph; y++) { const Y = M.y - rw + y; if (Y < 0 || Y >= h) continue; for (let x = 0; x < pw; x++) { const X = M.x - rw + x; if (X < 0 || X >= w) continue;
        const v = dd[y * pw + x]; if (!pm[y * pw + x] || v > rw) continue; const k = Y * w + X; if (!A[k] || line[k]) continue; ring[i * 4096 + bin(k)]++; rn[i]++; } } }
    // spread each histogram a little over neighbouring colour bins so close shades still count
    const P = new Float32Array(NP * 4096), special = new Float32Array(NP).fill(1); // special: share of a part's colours not found around it
    for (let i = 0; i < NP; i++) { if (!hn[i]) continue; const o = i * 4096;
      for (let b = 0; b < 4096; b++) { const v = hist[o + b]; if (!v) continue; const r0 = b >> 8, g0 = (b >> 4) & 15, b0 = b & 15;
        for (let dr = -1; dr <= 1; dr++) for (let dg = -1; dg <= 1; dg++) for (let db = -1; db <= 1; db++) { const rr = r0 + dr, gg = g0 + dg, bb = b0 + db; if (rr < 0 || gg < 0 || bb < 0 || rr > 15 || gg > 15 || bb > 15) continue; P[o + (rr << 8 | gg << 4 | bb)] += v * (dr || dg || db ? 0.25 : 1); } }
      let s = 0; for (let b = 0; b < 4096; b++) s += P[o + b]; for (let b = 0; b < 4096; b++) P[o + b] /= s;
      if (i < nM && rn[i] > 50) { // minus the colours around it (spread the same way)
        const Q = new Float32Array(4096);
        for (let b = 0; b < 4096; b++) { const v = ring[o + b]; if (!v) continue; const r0 = b >> 8, g0 = (b >> 4) & 15, b0 = b & 15;
          for (let dr = -1; dr <= 1; dr++) for (let dg = -1; dg <= 1; dg++) for (let db = -1; db <= 1; db++) { const rr = r0 + dr, gg = g0 + dg, bb = b0 + db; if (rr < 0 || gg < 0 || bb < 0 || rr > 15 || gg > 15 || bb > 15) continue; Q[rr << 8 | gg << 4 | bb] += v * (dr || dg || db ? 0.25 : 1); } }
        let q = 0; for (let b = 0; b < 4096; b++) q += Q[b];
        let left = 0; for (let b = 0; b < 4096; b++) { P[o + b] = Math.max(0, P[o + b] - Q[b] / q); left += P[o + b]; }
        special[i] = left; } }
    const inMark = (i, k) => { const M = marks[i]; if (!M) return false; const x = k % w - M.x, y = ((k / w) | 0) - M.y; return x >= 0 && y >= 0 && x < M.w && y < M.h && !!M.m[y * M.w + x]; };
    // 5. decide every area: one candidate mark -> that part; several -> the part whose colours match best;
    // a close call is decided pixel by pixel. own: part index, -2 per pixel, -3 tiny (handled like a line)
    const lab = new Int16Array(N).fill(-1), own = new Int16Array(nR).fill(-3), multi = [];
    let nA = 0; for (let k = 0; k < N; k++) nA += A[k]; const big = nA * 0.03;
    let shadeN = null; if (shade) { shadeN = new Int32Array(nR); for (let k = 0; k < N; k++) if (shade[k] && reg[k] >= 0) shadeN[reg[k]]++; }
    const shadeCov = g => shadeN[g] > size[g] * 0.05;
    for (let g = 0; g < nR; g++) {
      if (size[g] < minArea) continue;
      const c = cov[g] || [], cand = [];
      for (let j = 0; j < c.length; j += 2) if (c[j + 1] >= size[g] * 0.25) cand.push(c[j]);
      let tot = 0; for (let j = 0; j < c.length; j += 2) tot = Math.max(tot, c[j + 1]);
      if (!cand.length) { let best = -1, bv = 0; for (let j = 0; j < c.length; j += 2) if (c[j + 1] > bv) { bv = c[j + 1]; best = c[j]; } own[g] = bv >= size[g] * 0.1 ? best : REST; continue; }
      if (useRest && !cand.includes(REST)) cand.push(REST);
      if (cand.length === 1) { own[g] = cand[0]; continue; }
      cand.sort((a, b) => a - b); cov[g] = cand; own[g] = -2; multi.push(g); // candidates front first
      if (size[g] > big || (shade && shadeCov(g))) { own[g] = -4; multi.pop(); } // a big area that leaks through gaps: always pixel by pixel
    }
    const rMaj = new Map();
    if (multi.length) { const sum = new Map();
      for (let k = 0; k < N; k++) { const g = reg[k]; if (g < 0 || own[g] !== -2) continue; const c = cov[g]; let s = sum.get(g); if (!s) sum.set(g, s = new Float64Array(c.length)); const b = bin(k); for (let j = 0; j < c.length; j++) s[j] += P[c[j] * 4096 + b];
        const ro = R[k] >= 0 ? R[k] : REST; let m = rMaj.get(g); if (!m) rMaj.set(g, m = new Map()); m.set(ro, (m.get(ro) || 0) + 1); }
      for (const g of multi) { const s = sum.get(g), c = cov[g]; let bi = 0; for (let j = 1; j < c.length; j++) if (s[j] > s[bi] * 1.0001) bi = j;
        let second = 0; for (let j = 0; j < c.length; j++) if (j !== bi && s[j] > second) second = s[j];
        if (s[bi] >= second * 1.6) own[g] = c[bi];
        else { const rc = rMaj.get(g); if (rc) { let bo = -1, bn = 0; for (const [l, n2] of rc) if (n2 > bn) { bn = n2; bo = l; } if (bo >= 0 && c.includes(bo)) own[g] = bo; } } } } // colours too close: the marks' order (front wins) decides the whole area
    // per pixel: among the marks covering the pixel (and "unmarked"), the best colour match; front wins a near tie
    const cover = [];
    for (let k = 0; k < N; k++) { const g = reg[k]; if (g < 0) continue; const o = own[g]; if (o >= 0) { lab[k] = o; continue; } if (o !== -2 && o !== -4) continue;
      cover.length = 0; if (o === -2) { for (const i of cov[g]) if (i === REST || inMark(i, k)) cover.push(i); } else { for (let i = 0; i < nM; i++) if (inMark(i, k)) cover.push(i); if (useRest) cover.push(REST); }
      if (!cover.length) { lab[k] = R[k] >= 0 ? R[k] : REST; continue; }
      const b = bin(k); let best = -1, bv = -1; for (const i of cover) { const v = P[i * 4096 + b]; if (v > bv * 1.15) { bv = v; best = i; } }
      // the colour has to clearly beat the rough owner (front-wins marks) to take the pixel from it
      const ro = R[k] >= 0 ? R[k] : REST; if (best !== ro && cover.includes(ro) && bv < P[ro * 4096 + b] * 1.6) { best = ro; bv = P[ro * 4096 + b]; }
      // inside a cast-shadow mark the shadow lies on the part behind: take the backmost part that still fits a bit
      if (shade && shade[k] && best >= 0) for (const i of cover) if (i > best && i !== REST && P[i * 4096 + b] >= bv * 0.3) best = i;
      lab[k] = best; }
    cleanCrumbs(lab, w, h, nM, Math.max(minArea, 4 * band * band)); // specks left by per-pixel decisions
    // 6. lines (and tiny areas) go to the frontmost part they touch within about a line width
    const rest = [], lmax = new Int16Array(N).fill(-1);
    for (let k = 0; k < N; k++) if (A[k] && lab[k] < 0) rest.push(k);
    for (let it = 0; it < r + 2; it++) {
      const upd = [];
      for (const k of rest) { const x = k % w; let mn = lab[k] < 0 ? 32767 : lab[k], mx = lmax[k];
        for (const q of [k - w, k + w, x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1]) { if (q < 0 || q >= N) continue; const l = lab[q]; if (l < 0) continue; if (l < mn) mn = l; const m2 = lmax[q] >= 0 ? lmax[q] : l; if (m2 > mx) mx = m2; }
        upd.push(k, mn, mx); }
      for (let j = 0; j < upd.length; j += 3) { if (upd[j + 1] < 32767) lab[upd[j]] = upd[j + 1]; lmax[upd[j]] = upd[j + 2]; }
    }
    let open = rest.filter(k => lab[k] < 0); // thick dark areas far from any area: nearest label
    while (open.length) { const nxt = [], upd = [];
      for (const k of open) { const x = k % w; let mn = 32767; for (const q of [k - w, k + w, x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1]) if (q >= 0 && q < N && lab[q] >= 0 && lab[q] < mn) mn = lab[q]; if (mn < 32767) upd.push(k, mn); else nxt.push(k); }
      if (!upd.length) { for (const k of nxt) lab[k] = REST; break; }
      for (let j = 0; j < upd.length; j += 2) { lab[upd[j]] = upd[j + 1]; lmax[upd[j]] = upd[j + 1]; } open = nxt; }
    // 7. a line piece inside one part P (both sides P), like a nose or a lash line drawn on skin, goes to a part in
    // front of P whose mark covers most of it and that has only lines of its own or areas right next to it.
    // If several fit, the smallest mark (the most specific one) wins.
    const owned = new Float64Array(nM + 1); for (let k = 0; k < N; k++) if (reg[k] >= 0 && lab[k] >= 0) owned[lab[k]]++;
    const lineOnly = i => owned[i] < mArea[i] * 0.15, seen = new Uint8Array(N), d = r * 4;
    for (const s0 of rest) {
      if (seen[s0] || lab[s0] < 0 || lab[s0] !== lmax[s0] || lab[s0] === REST) continue;
      const P0 = lab[s0], comp = []; seen[s0] = 1; st.push(s0);
      while (st.length) { const k = st.pop(); comp.push(k); const x = k % w; for (const q of [k - w, k + w, x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1]) if (q >= 0 && q < N && !seen[q] && reg[q] < 0 && A[q] && lab[q] === P0 && lmax[q] === P0) { seen[q] = 1; st.push(q); } }
      if (!P0) continue;
      const cnt = new Map(); for (const k of comp) for (let i = 0; i < P0; i++) if (inMark(i, k)) cnt.set(i, (cnt.get(i) || 0) + 1);
      let x0 = w, y0 = h, x1 = 0, y1 = 0; for (const k of comp) { const x = k % w, y = (k / w) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      let best = -1, ba = Infinity;
      for (const [i, c] of cnt) { if (c < comp.length * 0.6 || mArea[i] >= ba) continue;
        let near = lineOnly(i);
        if (!near) { const X0 = Math.max(0, x0 - d), X1 = Math.min(w - 1, x1 + d), Y0 = Math.max(0, y0 - d), Y1 = Math.min(h - 1, y1 + d);
          outer: for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) { const k = y * w + x; if (reg[k] >= 0 && lab[k] === i) { near = true; break outer; } } }
        if (near) { best = i; ba = mArea[i]; } }
      if (best >= 0) for (const k of comp) lab[k] = best;
    }
    // 7b. thin stray pieces of a part (a crack of hair colour inside a horn, a sliver along a line) that are not the
    // part's main piece join the label around them
    { const Bd = new Uint8Array(N); for (let k = 0; k < N; k++) { const l = lab[k]; if (l < 0) continue; const x = k % w;
        Bd[k] = (x > 0 && lab[k - 1] !== l) || (x < w - 1 && lab[k + 1] !== l) || (k >= w && lab[k - w] !== l) || (k < N - w && lab[k + w] !== l) ? 0 : 1; }
      const th = Core.distIn(Bd, w, h), seen3 = new Uint8Array(N), big3 = new Int32Array(nM + 2), pcs = [];
      for (let s0 = 0; s0 < N; s0++) { if (seen3[s0] || lab[s0] < 0) continue; const l = lab[s0], comp = []; let md = 0; seen3[s0] = 1; st.push(s0);
        while (st.length) { const k = st.pop(); comp.push(k); if (th[k] > md) md = th[k]; const x = k % w; for (const q of [k - w, k + w, x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1]) if (q >= 0 && q < N && !seen3[q] && lab[q] === l) { seen3[q] = 1; st.push(q); } }
        if (comp.length > big3[l]) big3[l] = comp.length; if (md <= r * 1.5) pcs.push(comp); }
      for (const comp of pcs) { const l = lab[comp[0]]; if (comp.length >= big3[l]) continue; const votes = new Map();
        for (const k of comp) { const x = k % w; for (const q of [k - w, k + w, x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1]) if (q >= 0 && q < N && lab[q] >= 0 && lab[q] !== l) votes.set(lab[q], (votes.get(lab[q]) || 0) + 1); }
        let best = -1, bv = 0; for (const [q, v] of votes) if (v > bv) { bv = v; best = q; } if (best >= 0 && bv >= comp.length * 0.3) for (const k of comp) lab[k] = best; } }
    // 8. leftovers nobody marked that are thin (an outline just outside a mark) or small (a tip the mark missed)
    // join the part they touch most. Only big, thick unmarked pieces stay "unmarked".
    { const seen2 = new Uint8Array(N), small = nA * 0.005, thin = r * 3;
      const inR = new Uint8Array(N); for (let k = 0; k < N; k++) if (lab[k] === REST) inR[k] = 1;
      const dR = Core.distIn(inR, w, h);
      for (let s0 = 0; s0 < N; s0++) { if (lab[s0] !== REST || seen2[s0]) continue; const comp = []; let md = 0; seen2[s0] = 1; st.push(s0);
        while (st.length) { const k = st.pop(); comp.push(k); if (dR[k] > md) md = dR[k]; const x = k % w; for (const q of [k - w, k + w, x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1]) if (q >= 0 && q < N && !seen2[q] && lab[q] === REST) { seen2[q] = 1; st.push(q); } }
        if (comp.length >= small && md > thin) continue;
        const votes = new Map(); for (const k of comp) { const x = k % w; for (const q of [k - w, k + w, x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1]) if (q >= 0 && q < N && lab[q] >= 0 && lab[q] !== REST) votes.set(lab[q], (votes.get(lab[q]) || 0) + 1); }
        let best = -1, bv = 0; for (const [q, v] of votes) if (v > bv) { bv = v; best = q; } if (best >= 0) for (const k of comp) lab[k] = best; } }
    return { lab, line, REST };
  }
  // small disconnected pieces of a label join the label they touch most
  function cleanCrumbs(lab, w, h, nM, minIsland) {
    const N = w * h, seen = new Uint8Array(N), big = new Int32Array(nM + 2), pieces = [], c = [], st = [];
    for (let s0 = 0; s0 < N; s0++) { if (seen[s0] || lab[s0] < 0) continue; const l = lab[s0]; c.length = 0; seen[s0] = 1; st.push(s0);
      while (st.length) { const k = st.pop(); c.push(k); const x = k % w; for (const q of [k - w, k + w, x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1]) if (q >= 0 && q < N && !seen[q] && lab[q] === l) { seen[q] = 1; st.push(q); } }
      if (c.length > big[l]) big[l] = c.length; if (c.length < minIsland) pieces.push(c.slice()); }
    for (const px of pieces) { const l = lab[px[0]]; if (px.length >= big[l]) continue; const votes = new Map();
      for (const k of px) { const x = k % w; for (const q of [k - w, k + w, x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1]) if (q >= 0 && q < N && lab[q] >= 0 && lab[q] !== l) votes.set(lab[q], (votes.get(lab[q]) || 0) + 1); }
      let best = -1, bv = 0; for (const [q, v] of votes) if (v > bv) { bv = v; best = q; } if (best >= 0) for (const k of px) lab[k] = best; }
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
  // One part, on a full-size crop: art (rgba), lab (labels for the crop), mark = this part's own rough mark (0/1),
  // shadow = cast-shadow marks (0/1) or null. Visible = art pixels it owns; where it meets a part behind it, the edge
  // pixels take the part's own line colour with alpha from how dark they are (smooth edge, no halo of the colour
  // behind). Hidden = its mark where a part in front covers it, patched. Shadowed pixels of the part are patched too.
  // Returns { rgba, ok, hidden, fill, shadowPx } (shadowPx: rgba of the removed shadow, or null).

  // ---- contrast snap (Dec 2026, his idea): the mark says what to cut; near its edge the cut moves to the nearest
  // contrast line (and keeps that outline), and where there is no line the mark is only shrunk a little, its shape kept.
  // Lines are found on perceptual lightness (L*) with the contrast stretched locally, so light or coloured lines count
  // too. Grey alone misses borders between two colours of the same brightness (blue hair beside green hair), so a
  // hue/chroma edge (Lab a*, b*) also stops the cut.
  const LUT = new Float32Array(256); for (let i = 0; i < 256; i++) { const c = i / 255; LUT[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }
  const fL = t => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
  function toLab(rgba, n) { // L*, a*, b* (D65)
    const L = new Float32Array(n), A = new Float32Array(n), B = new Float32Array(n);
    for (let k = 0; k < n; k++) { const r = LUT[rgba[k * 4]], g = LUT[rgba[k * 4 + 1]], b = LUT[rgba[k * 4 + 2]];
      const x = fL((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), y = fL(0.2126 * r + 0.7152 * g + 0.0722 * b), z = fL((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
      L[k] = 116 * y - 16; A[k] = 500 * (x - y); B[k] = 200 * (y - z); }
    return { L, A, B };
  }
  // barriers for one crop: 1 = contrast line, 2 = colour edge (no line). art: rgba, w x h, lineW: stroke width in px.
  // shade (optional, 0/1): cast-shadow marks; the edge of a cast shadow is not a part border, so colour edges are
  // ignored there (lines still count), and the shadowed skin stays with the face it falls on
  function barriers(art, w, h, lineW, shade = null) {
    const n = w * h, { L, A, B } = toLab(art, n), lum = new Float32Array(n), al = new Uint8Array(n);
    for (let k = 0; k < n; k++) { al[k] = art[k * 4 + 3] > 40 ? 1 : 0; lum[k] = al[k] ? L[k] : 100; }
    const r = Math.max(2, Math.round(lineW)), R = r * 2;
    const clo = morph(morph(lum, w, h, r, true), w, h, r, false), hi = morph(lum, w, h, R, true), lo = morph(lum, w, h, R, false), bar = new Uint8Array(n);
    for (let k = 0; k < n; k++) { if (!al[k]) continue; const bh = clo[k] - lum[k], range = hi[k] - lo[k];
      if (shade && shade[k]) { if (bh > Math.max(20, range * 0.6) && lum[k] < 50) bar[k] = 1; continue; } // under a shadow mark only real (dark) lines count: the shadow's own dark band is not an outline
      if (bh > Math.max(7, range * 0.35) && lum[k] < hi[k] - 8) bar[k] = 1; } // darker than its surroundings, by a good share of the local contrast
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const k = y * w + x; if (!al[k] || bar[k]) continue;
      if (shade && shade[k]) continue;
      for (const q of [x < w - 2 ? k + 2 : -1, y < h - 2 ? k + 2 * w : -1, x < w - 2 && y < h - 2 ? k + 2 * w + 2 : -1, x > 1 && y < h - 2 ? k + 2 * w - 2 : -1]) { if (q < 0 || !al[q]) continue; // 2 px apart, so soft antialiased edges count too
        const dl = (L[k] - L[q]) * 0.3, da = A[k] - A[q], db = B[k] - B[q]; if (dl * dl + da * da + db * db > 400) { bar[k] = 2; break; } } } // hue/chroma change > 20
    return bar;
  }
  // One part's shape on a crop (w x h): mark m (0/1), art rgba, bar from barriers(). Returns Uint8Array shape (0/1),
  // the part as the artist meant it (visible + hidden). reach: how far (px) the cut may move from the mark edge;
  // shrink: px taken off the mark where no line is found; edge: px kept past the line's outer edge.
  function snapShape(art, m, bar, w, h, { reach = 30, shrink = 3, edge = 1, lineW = 6, gap = 0, dbg = null } = {}) {
    const n = w * h, al = new Uint8Array(n); for (let k = 0; k < n; k++) al[k] = art[k * 4 + 3] > 40 ? 1 : 0;
    const notM = new Uint8Array(n); for (let k = 0; k < n; k++) notM[k] = m[k] ? 0 : 1;
    const dIn = Core.distIn(m, w, h), dOut = Core.distIn(notM, w, h); let md = 0; for (let k = 0; k < n; k++) if (dIn[k] > md) md = dIn[k];
    const bin = Math.max(1, Math.min(reach, md * 0.45)), bout = reach;
    // A thin part (a strap, a string, a brow, a closed mouth) is often itself one dark stroke, so it shows up as a
    // "line": then the part is the strokes that lie mostly inside its mark, plus the small gaps they enclose.
    if (md <= Math.max(lineW * 3, reach * 0.8)) {
      const seen = new Uint8Array(n), S = new Uint8Array(n), st = []; let got = 0;
      for (let s0 = 0; s0 < n; s0++) { if (seen[s0] || bar[s0] !== 1 || dOut[s0] > bout) continue; const c = []; let inside = 0; seen[s0] = 1; st.push(s0);
        while (st.length) { const k = st.pop(); c.push(k); if (m[k]) inside++; const x = k % w, y = (k / w) | 0;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; const p = yy * w + xx; if (!seen[p] && bar[p] === 1 && dOut[p] <= bout) { seen[p] = 1; st.push(p); } } }
        if (inside >= c.length * 0.4 && inside >= lineW * 2) { for (const k of c) if (dOut[k] <= lineW) S[k] = 1; got += inside; } } // only the stroke near the mark, not a crossing line far out
      let mA = 0; for (let k = 0; k < n; k++) if (m[k] && al[k]) mA++;
      if (got >= mA * 0.25) { // the strokes explain the mark: use them (and the colour between them)
        { const rr = Math.max(2, Math.round(lineW * 0.75)), f = Float32Array.from(S), cl = morph(morph(f, w, h, rr, true), w, h, rr, false); // close the gaps between the strokes
          for (let k = 0; k < n; k++) if (cl[k] > 0.5 && al[k] && (m[k] || dOut[k] <= lineW)) S[k] = 1; }
        for (let e = 0; e < edge; e++) { const add = []; for (let k = 0; k < n; k++) { if (S[k] || !al[k]) continue; const x = k % w; for (const p of [k - w, k + w, x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1]) if (p >= 0 && p < n && S[p]) { add.push(k); break; } } for (const k of add) S[k] = 1; }
        for (let k = 0; k < n; k++) if (!al[k] && m[k]) S[k] = 1; // hidden shape over empty canvas: as marked (does not matter)
        return tidy(S, w, h, Math.max(64, (lineW * 4) ** 2)); }
    }
    const FI = new Uint8Array(n), FO = new Uint8Array(n), q = [];
    const flood = (F, seed, blockCore) => { q.length = 0; for (let k = 0; k < n; k++) if (seed(k)) { F[k] = 1; q.push(k); }
      for (let j = 0; j < q.length; j++) { const k = q[j], x = k % w; for (const p of [k - w, k + w, x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1]) {
        if (p < 0 || p >= n || F[p] || !al[p] || bar[p] || dOut[p] > bout || (NW && NW[p])) continue; if (blockCore && m[p] && dIn[p] > bin) continue; F[p] = 1; q.push(p); } } };
    const NW = narrowMask(bar, w, h, gap);
    flood(FI, k => m[k] && dIn[k] > bin && al[k] && !bar[k] && !(NW && NW[k]), false);
    flood(FO, k => !m[k] && dOut[k] > bout && dOut[k] <= bout + 2 && al[k] && !bar[k] && !(NW && NW[k]), true);
    if (NW) { // grow back into the narrow pixels, up to gap/2 px, from both sides at once (first come wins)
      const Z = new Uint8Array(n), DP = new Uint16Array(n); q.length = 0; const lim = Math.ceil(gap / 2) + 1;
      for (let k = 0; k < n; k++) if (FI[k] !== FO[k]) { Z[k] = FI[k] ? 1 : 2; q.push(k); }
      for (let j = 0; j < q.length; j++) { const k = q[j], x = k % w; if (DP[k] >= lim) continue; for (const p of [k - w, k + w, x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1]) {
        if (p < 0 || p >= n || Z[p] || !NW[p] || !al[p] || bar[p] || dOut[p] > bout) continue; Z[p] = Z[k]; DP[p] = DP[k] + 1; q.push(p); } }
      for (let k = 0; k < n; k++) if (NW[k] && Z[k] && !FI[k] && !FO[k]) { if (Z[k] === 1) FI[k] = 1; else FO[k] = 1; } }
    // pockets neither flood reached (closed off by colour edges, not lines) go to whichever side reaches them first
    // when colour edges may be crossed (lines still stop it)
    { const Z = new Uint8Array(n); q.length = 0;
      for (let k = 0; k < n; k++) if ((FI[k] || FO[k]) && !(FI[k] && FO[k])) { Z[k] = FI[k] ? 1 : 2; q.push(k); }
      for (let j = 0; j < q.length; j++) { const k = q[j], x = k % w; for (const p of [k - w, k + w, x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1]) {
        if (p < 0 || p >= n || Z[p] || FI[p] || FO[p] || !al[p] || bar[p] === 1 || dOut[p] > bout) continue; Z[p] = Z[k]; q.push(p); } }
      for (let k = 0; k < n; k++) if (!FI[k] && !FO[k] && Z[k]) { if (Z[k] === 1) FI[k] = 1; else FO[k] = 1; } }
    // pockets closed off by lines on every side: inside if their colours look like the part's, outside if they look
    // like what is around it (a strip of skin beside a strap is not the strap)
    { const bin4 = k => ((art[k * 4] >> 4) << 8) | ((art[k * 4 + 1] >> 4) << 4) | (art[k * 4 + 2] >> 4);
      const Pi = new Float32Array(4096), Po = new Float32Array(4096); let ni = 0, no = 0;
      for (let k = 0; k < n; k++) { if (!al[k] || bar[k]) continue; if (FI[k] && !FO[k]) { Pi[bin4(k)]++; ni++; } else if (FO[k] && !FI[k]) { Po[bin4(k)]++; no++; } }
      if (ni && no) { const seen = new Uint8Array(n), st = [];
        for (let s0 = 0; s0 < n; s0++) { if (seen[s0] || !al[s0] || bar[s0] || FI[s0] || FO[s0] || dOut[s0] > bout || (m[s0] && dIn[s0] > bin)) continue;
          const c = []; let si = 0, so = 0; seen[s0] = 1; st.push(s0);
          while (st.length) { const k = st.pop(); c.push(k); const b = bin4(k); si += Pi[b] / ni; so += Po[b] / no; const x = k % w;
            for (const p of [k - w, k + w, x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1]) if (p >= 0 && p < n && !seen[p] && al[p] && !bar[p] && !FI[p] && !FO[p] && dOut[p] <= bout && !(m[p] && dIn[p] > bin)) { seen[p] = 1; st.push(p); } }
          const F = si > so ? FI : FO; for (const k of c) F[k] = 1; } } } // a tie (colours found on neither side, e.g. a cast shadow) counts as outside
    if (dbg) { dbg.FI = FI.slice(); dbg.FO = FO.slice(); dbg.bin = bin; }
    const S = new Uint8Array(n);
    for (let k = 0; k < n; k++) {
      if (m[k] && dIn[k] > bin) { S[k] = 1; continue; } // deep inside the mark: always the part
      if (dOut[k] > bout) continue;
      if (bar[k]) continue; // decided below
      const a = FI[k], b = FO[k];
      if (a && !b) S[k] = 1; else if (b && !a) S[k] = 0; else S[k] = m[k] && dIn[k] > shrink ? 1 : 0; // no line between inside and outside (or not reached): the mark, a little smaller
    }
    // lines: a stroke touching the inside (and not only the outside) is the part's outline and belongs to it
    const LD = new Int16Array(n).fill(-1); q.length = 0;
    for (let k = 0; k < n; k++) if (S[k] && !bar[k] && dOut[k] <= bout) { const x = k % w; for (const p of [k - w, k + w, x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1]) if (p >= 0 && p < n && bar[p] && LD[p] < 0) { LD[p] = 0; q.push(p); } }
    const depth = Math.max(4, Math.round(lineW * 2));
    for (let j = 0; j < q.length; j++) { const k = q[j], x = k % w; if (LD[k] >= depth) continue; for (const p of [k - w, k + w, x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1]) if (p >= 0 && p < n && (bar[p] === 1 || (bar[p] === 2 && m[p])) && LD[p] < 0) { LD[p] = LD[k] + 1; q.push(p); } }
    for (let k = 0; k < n; k++) if (LD[k] >= 0 && (bar[k] === 1 || m[k])) S[k] = 1;
    for (let k = 0; k < n; k++) if (bar[k] && LD[k] < 0 && m[k] && dIn[k] > shrink && !FO[k]) S[k] = 1; // lines with no side decided: by the mark
    // keep `edge` px past the outer edge of the outline (its soft antialiased rim)
    for (let e = 0; e < edge; e++) { const add = []; for (let k = 0; k < n; k++) { if (S[k] || !al[k] || dOut[k] > bout) continue; const x = k % w; let t = false; for (const p of [k - w, k + w, x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1]) if (p >= 0 && p < n && S[p] && LD[p] >= 0) { t = true; break; } if (t) add.push(k); } for (const k of add) { S[k] = 1; LD[k] = 0; } }
    // tiny specks of the shape cut off from the rest are dropped, small holes inside it are filled
    return tidy(S, w, h, Math.max(16, lineW * lineW));
  }
  function tidy(S, w, h, minA) {
    const n = w * h, seen = new Uint8Array(n), st = [];
    for (const v of [1, 0]) { const comps = []; seen.fill(0);
      for (let s0 = 0; s0 < n; s0++) { if (seen[s0] || S[s0] !== v) continue; const c = []; let edge = false; seen[s0] = 1; st.push(s0);
        while (st.length) { const k = st.pop(); c.push(k); const x = k % w, y = (k / w) | 0; if (x === 0 || y === 0 || x === w - 1 || y === h - 1) edge = true; for (const p of [k - w, k + w, x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1]) if (p >= 0 && p < n && !seen[p] && S[p] === v) { seen[p] = 1; st.push(p); } }
        comps.push({ c, edge }); }
      if (v === 1) { let big = 0; for (const o of comps) big = Math.max(big, o.c.length); for (const o of comps) if (o.c.length < minA && o.c.length < big) for (const k of o.c) S[k] = 0; }
      else for (const o of comps) if (!o.edge && o.c.length < minA) for (const k of o.c) S[k] = 1; }
    return S;
  }


  // Exact Euclidean distance (Felzenszwalb & Huttenlocher) from each pixel of m to the nearest pixel outside it.
  // Pixels outside the crop count as inside, so a mark cut off by the canvas edge is not shrunk there.
  function edt(m, w, h) {
    const INF = 1e20, f = new Float64Array(Math.max(w, h)), d1 = new Float64Array(Math.max(w, h)), v = new Int32Array(Math.max(w, h)), z = new Float64Array(Math.max(w, h) + 1), g = new Float64Array(w * h);
    const pass = (n) => { let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
      for (let q = 1; q < n; q++) { let s; do { const p = v[k]; s = ((f[q] + q * q) - (f[p] + p * p)) / (2 * q - 2 * p); if (s <= z[k]) k--; else break; } while (k >= 0); k++; v[k] = q; z[k] = s; z[k + 1] = INF; }
      k = 0; for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; const p = v[k]; d1[q] = (q - p) * (q - p) + f[p]; } };
    for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) f[y] = m[y * w + x] ? INF : 0; pass(h); for (let y = 0; y < h; y++) g[y * w + x] = d1[y]; }
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) f[x] = g[y * w + x]; pass(w); for (let x = 0; x < w; x++) out[y * w + x] = Math.sqrt(d1[x]); }
    return out;
  }
  // The mark made `px` smaller, following its outline: curves stay curves and pointed tips stay pointed. A plain
  // inset would pull a sharp tip far back (a 10 degree tip moves back ~6x the shrink), so where the mark is thin the
  // shrink is limited to a share of its local thickness: tips get slimmer but keep their length and their point.
  function shrinkMark(m, w, h, px) {
    if (!(px > 0)) return m;
    const d = edt(m, w, h), loc = morph(d, w, h, Math.ceil(px * 2 + 2), true), o = new Uint8Array(w * h);
    for (let k = 0; k < o.length; k++) o[k] = m[k] && d[k] > Math.min(px, loc[k] * 0.4) ? 1 : 0;
    return o;
  }


  // ---- close gap (like Clip Studio's "Close gap" for fills): a flood may not pass through an opening in the lineart
  // narrower than `gap` px. Pixels closer than gap/2 to a line are "narrow": the floods first spread only through
  // wide space, then each grows back up to gap/2 px into the narrow pixels next to what it reached (first come wins),
  // so a break in a line up to `gap` px wide stops the flood, but corners and thin spaces are still filled.
  function narrowMask(bar, w, h, gap) {
    const r = gap / 2; if (!(r >= 0.5)) return null;
    const n = w * h, notLine = new Uint8Array(n); for (let k = 0; k < n; k++) notLine[k] = bar[k] === 1 ? 0 : 1;
    const d = edt(notLine, w, h), nm = new Uint8Array(n); for (let k = 0; k < n; k++) if (bar[k] !== 1 && d[k] <= r) nm[k] = 1;
    return nm;
  }
  // ---- offset after the cut: grow (+px) or shrink (-px) a finished part shape. Growing lets the part reach under the
  // lineart of the part next to it; shrinking keeps the shape (curves stay curved, tips stay pointed).
  function offsetShape(S, w, h, px, art) {
    if (!px) return S;
    if (px < 0) return shrinkMark(S, w, h, -px);
    const n = w * h, notS = new Uint8Array(n); for (let k = 0; k < n; k++) notS[k] = S[k] ? 0 : 1;
    const d = edt(notS, w, h), o = new Uint8Array(n); for (let k = 0; k < n; k++) o[k] = S[k] || (d[k] <= px && (!art || art[k * 4 + 3] > 20)) ? 1 : 0;
    return o;
  }
  // ---- tile masks (light on iPad memory): a mask the size of the canvas cut into 256 px tiles. A tile that is all
  // empty or all full is stored as the number 0 or 255; only tiles along an edge keep their pixels.
  class TileMask {
    constructor(W, H, ts = 256) { this.W = W; this.H = H; this.ts = ts; this.tw = Math.ceil(W / ts); this.th = Math.ceil(H / ts); this.t = new Array(this.tw * this.th).fill(0); }
    // write a dense 0/1 crop (r = {x, y, w, h}) into the mask; op 'set' replaces, 'or' adds
    put(r, m, op = 'set') {
      const ts = this.ts, tx0 = Math.max(0, Math.floor(r.x / ts)), ty0 = Math.max(0, Math.floor(r.y / ts)), tx1 = Math.min(this.tw - 1, Math.floor((r.x + r.w - 1) / ts)), ty1 = Math.min(this.th - 1, Math.floor((r.y + r.h - 1) / ts));
      for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
        const ti = ty * this.tw + tx, X0 = tx * ts, Y0 = ty * ts, tw = Math.min(ts, this.W - X0), th = Math.min(ts, this.H - Y0);
        let cur = this.t[ti]; const full = cur === 255, arr = cur instanceof Uint8Array ? cur : new Uint8Array(ts * ts).fill(full ? 1 : 0);
        for (let y = 0; y < th; y++) { const Y = Y0 + y - r.y; if (Y < 0 || Y >= r.h) continue; for (let x = 0; x < tw; x++) { const X = X0 + x - r.x; if (X < 0 || X >= r.w) continue; const v = m[Y * r.w + X]; if (op === 'or') { if (v) arr[y * ts + x] = 1; } else arr[y * ts + x] = v ? 1 : 0; } }
        this.t[ti] = TileMask.pack(arr, tw, th, ts);
      }
      return this;
    }
    static pack(arr, tw, th, ts) { let ones = 0; for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) ones += arr[y * ts + x]; return ones === 0 ? 0 : ones === tw * th ? 255 : arr; }
    get(x, y) { if (x < 0 || y < 0 || x >= this.W || y >= this.H) return 0; const ts = this.ts, v = this.t[Math.floor(y / ts) * this.tw + Math.floor(x / ts)]; return v === 0 ? 0 : v === 255 ? 1 : v[(y % ts) * ts + (x % ts)]; }
    // a dense 0/1 crop of the mask
    crop(r) { const o = new Uint8Array(r.w * r.h), ts = this.ts;
      for (let y = 0; y < r.h; y++) { const Y = r.y + y; if (Y < 0 || Y >= this.H) continue; const row = Math.floor(Y / ts) * this.tw, yy = (Y % ts) * ts;
        for (let x = 0; x < r.w; x++) { const X = r.x + x; if (X < 0 || X >= this.W) continue; const v = this.t[row + Math.floor(X / ts)]; o[y * r.w + x] = v === 0 ? 0 : v === 255 ? 1 : v[yy + (X % ts)]; } }
      return o; }
    any(r) { const ts = this.ts; for (let ty = Math.max(0, Math.floor(r.y / ts)); ty <= Math.min(this.th - 1, Math.floor((r.y + r.h - 1) / ts)); ty++) for (let tx = Math.max(0, Math.floor(r.x / ts)); tx <= Math.min(this.tw - 1, Math.floor((r.x + r.w - 1) / ts)); tx++) if (this.t[ty * this.tw + tx] !== 0) return true; return false; }
    bytes() { let b = this.t.length * 8; for (const v of this.t) if (v instanceof Uint8Array) b += v.length; return b; }
  }


  // ---- one entry point for the heavy jobs, used the same way in the page and in the Web Worker ----
  // Returns { res, tr }: the result and the list of buffers to hand over (transfer) instead of copying.
  function job(op, a) {
    const uniq = arr => [...new Set(arr.filter(Boolean))];
    if (op === 'snap') { // one part's shape from its mark (Snap to lines or Exactly my marks), then the offset
      let S = a.m;
      if (a.exact) S = shrinkMark(a.m, a.w, a.h, a.o.shrink);
      else S = snapShape(a.art, a.m, barriers(a.art, a.w, a.h, a.o.lineW, a.shade), a.w, a.h, a.o);
      S = offsetShape(S, a.w, a.h, a.o.offset || 0, null);
      return { res: { S }, tr: [S.buffer] };
    }
    if (op === 'build') { // one part: its pixels, its hidden bit patched, its cast shadow taken out
      const r = buildPart(a.art, a.lab, a.mark, a.w, a.h, a.i, a.o);
      const res = { rgba: r.rgba, ok: r.ok, hidden: r.hidden, fill: r.fill, shadowPx: r.shadowPx };
      return { res, tr: uniq([r.rgba && r.rgba.buffer, r.fill && r.fill.buffer, r.shadowPx && r.shadowPx.buffer]) };
    }
    if (op === 'fill') { // the Patch button: fill the marked area of one layer
      const r = Core.autofill(a.rgba, a.src, a.fill, a.w, a.h, a.o);
      return { res: { ok: r.ok, rgba: r.rgba }, tr: uniq([r.rgba && r.rgba.buffer]) };
    }
    throw new Error('unknown job ' + op);
  }

  function buildPart(art, lab, mark, w, h, i, { mode = 'stretch', outline = true, shadow = null, rest = 1e9, tight = 50 } = {}) {
    const n = w * h, rgba = new Uint8ClampedArray(n * 4), src = new Uint8Array(n), fill = new Uint8Array(n); let hid = 0, sh = null;
    const lum = k => art[k * 4] * 0.3 + art[k * 4 + 1] * 0.59 + art[k * 4 + 2] * 0.11;
    const notVis = new Uint8Array(n);
    for (let k = 0; k < n; k++) { const a = art[k * 4 + 3]; if (lab[k] === i && a) { const j = k * 4; rgba[j] = art[j]; rgba[j + 1] = art[j + 1]; rgba[j + 2] = art[j + 2]; rgba[j + 3] = a; } else notVis[k] = 1; }
    // The mark is trusted as the whole part: everything in it that a part in front covers is the hidden bit.
    // (An earlier version shrank the hidden area when a mark looked loose; on fully marked models that left the
    // parts at the back full of holes, because most of them is hidden.)
    const dv = null, limit = Infinity;
    // Art nobody marked has no known depth. Deep inside this part's mark it is taken to lie in front (hair over a
    // forehead); near the mark's edge it is taken as the mark spilling over something behind, and left alone.
    const dm = Core.distIn(mark, w, h);
    // Art nobody marked, deep inside this mark, is taken to lie in front (hair over a forehead) and is patched under.
    // Art of a part ordered BEHIND this one is never painted over (that would change the picture); app.js fixes the
    // order first when the art clearly shows a part in front of one listed above it.
    const conflicts = new Map();
    for (let k = 0; k < n; k++) { if (!mark[k] || !notVis[k] || !art[k * 4 + 3] || lab[k] === i || lab[k] < 0) continue;
      const l = lab[k]; if (l < i) { fill[k] = 1; hid++; continue; }
      if (l === rest) { if (dm[k] > tight * 2) { fill[k] = 1; hid++; } continue; }
      if (dm[k] > tight) conflicts.set(l, (conflicts.get(l) || 0) + 1); } // a part behind shows here: not painted over, so the picture stays the same
    // smooth edge where the part meets art behind it that it does not cover with its own patch: line colour + alpha by darkness
    const R2 = 3;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const k = y * w + x; if (lab[k] !== i || !rgba[k * 4 + 3]) continue;
      let edge = false; for (const q of N4(k, w, n)) if (lab[q] > i && art[q * 4 + 3] && !fill[q]) { edge = true; break; } if (!edge) continue;
      let lb = 0, nb = 0, lc = 256, kc = -1;
      for (let dy = -R2; dy <= R2; dy++) { const yy = y + dy; if (yy < 0 || yy >= h) continue; for (let dx = -R2; dx <= R2; dx++) { const xx = x + dx; if (xx < 0 || xx >= w) continue; const q = yy * w + xx; if (!art[q * 4 + 3]) continue;
        if (lab[q] > i) { lb += lum(q); nb++; } else if (lab[q] === i) { const v = lum(q); if (v < lc) { lc = v; kc = q; } } } }
      if (!nb || kc < 0) continue; lb /= nb; if (lb - lc < 40) continue;
      const t = Math.max(0, Math.min(1, (lb - lum(k)) / (lb - lc) * 1.15)), j = k * 4;
      rgba[j] = art[kc * 4]; rgba[j + 1] = art[kc * 4 + 1]; rgba[j + 2] = art[kc * 4 + 2]; rgba[j + 3] = Math.round(rgba[j + 3] * t);
    }
    for (let k = 0; k < n; k++) if (rgba[k * 4 + 3] > 127) src[k] = 1;
    // Cast shadow: a shadow mark can lie over several parts (the face it falls on, the hair that casts it, hair
    // around). Only pixels that really are darker than the same part just outside the shadow mark are a shadow on
    // this part: each one is compared with the nearest pixel of this part outside the mark (a ring a few px wide).
    if (shadow) { const inS = []; for (let k = 0; k < n; k++) if (shadow[k] && lab[k] === i && src[k]) inS.push(k);
      if (inS.length) {
        const notS = new Uint8Array(n); for (let k = 0; k < n; k++) notS[k] = shadow[k] ? 0 : 1;
        const dOut = Core.distIn(notS, w, h); let nr = 0;
        const L = k => { const r = art[k * 4] / 255, g = art[k * 4 + 1] / 255, b = art[k * 4 + 2] / 255; return 116 * Math.cbrt(0.2126 * r * r + 0.7152 * g * g + 0.0722 * b * b) - 16; }; // rough L*
        // each separate blob of the shadow mark is compared with this part's clean pixels around it (a ring 6-30 px
        // outside the blob, so the soft edge of the shadow itself is not the reference)
        const comp = new Int32Array(n).fill(-1), blobs = [], st = [];
        for (let s0 = 0; s0 < n; s0++) { if (!shadow[s0] || comp[s0] >= 0) continue; const id = blobs.length, px = []; comp[s0] = id; st.push(s0);
          while (st.length) { const k = st.pop(); px.push(k); const x = k % w; for (const p of [k - w, k + w, x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1]) if (p >= 0 && p < n && comp[p] < 0 && shadow[p]) { comp[p] = id; st.push(p); } }
          blobs.push({ px, ring: [] }); }
        // ring pixels: nearest blob by a short search outward (blobs are found through the nearest shadow pixel)
        const nearS = Core.nearestIndex(shadow, w, h);
        for (let k = 0; k < n; k++) { if (shadow[k] || lab[k] !== i || !src[k] || dOut[k] > 30) continue; const q = nearS[k]; if (q < 0 || comp[q] < 0) continue;
          if (dOut[k] <= 14) blobs[comp[q]].px.push(k); // the soft edge of the shadow often goes past the painted mark: checked too
          if (dOut[k] > 14) { blobs[comp[q]].ring.push(L(k)); nr++; } }
        sh = new Uint8ClampedArray(n * 4); let ns = 0;
        // Each pixel is compared with the nearest pixel of this part outside the shadow and its soft edge (same spot on
        // the picture, so an eye or a line next to skin is compared with eye or line, not with the skin). A shadow only
        // darkens what is under it, so a pixel far darker than that (lineart, pupils next to skin) is never taken.
        const refM = new Uint8Array(n); for (let k = 0; k < n; k++) if (!shadow[k] && lab[k] === i && src[k] && dOut[k] > 14) refM[k] = 1;
        const nearR = Core.nearestIndex(refM, w, h);
        const refL = k => { const q = nearR[k]; if (q < 0) return -1; let s = 0, c = 0; const qx = q % w, qy = (q / w) | 0; // a small average there, so one stray pixel does not decide
          for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const x = qx + dx, y = qy + dy; if (x < 0 || y < 0 || x >= w || y >= h) continue; const p = y * w + x; if (refM[p]) { s += L(p); c++; } } return c ? s / c : -1; };
        for (const B of blobs) { if (B.ring.length < 20) continue;
          const mine = B.px.filter(k => lab[k] === i && src[k]); if (!mine.length) continue;
          const dark = mine.filter(k => { const ref = refL(k); if (ref < 0) return false; const v = L(k); return v < ref - 4 && v > Math.max(ref - 45, ref * 0.55); }); // a shadow darkens by a share of the colour, not to black
          for (const k of dark) { for (let ch = 0; ch < 4; ch++) sh[k * 4 + ch] = rgba[k * 4 + ch]; src[k] = 0; fill[k] = 1; hid++; ns++; } }
        { if (globalThis.__shadowStats) globalThis.__shadowStats.push({ i, under: inS.length, dark: ns, ring: nr });
          if (!ns) sh = null; } } }
    if (!hid) return { rgba, ok: true, hidden: 0, fill, shadowPx: sh, conflicts };
    // rough marks are wobbly: smooth the hidden shape a little, never into pixels the part shows
    const Pm = new Uint8Array(n); for (let k = 0; k < n; k++) Pm[k] = fill[k] || rgba[k * 4 + 3] > 0 ? 1 : 0;
    const sm = smoothMask(Pm, w, h, 2);
    for (let k = 0; k < n; k++) if (fill[k] || sm[k]) fill[k] = sm[k] && !src[k] && (mark[k] || fill[k]) ? 1 : 0;
    const r = Core.autofill(rgba, src, fill, w, h, { clean: 1, mode });
    if (!r.ok) return { rgba, ok: false, hidden: hid, fill, shadowPx: sh, conflicts };
    const out = new Uint8ClampedArray(r.rgba.buffer, r.rgba.byteOffset, n * 4);
    if (outline) continueOutline(out, rgba, fill, w, h);
    return { rgba: out, ok: true, hidden: hid, fill, shadowPx: sh, conflicts };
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
  return { analyze, upCrop, buildPart, cleanCrumbs, barriers, snapShape, toLab, edt, shrinkMark, narrowMask, offsetShape, TileMask, job };
})();
if (typeof module !== 'undefined') module.exports = AutoMarks;
