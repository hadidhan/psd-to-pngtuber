// ===== Core: PSD read/write, masks, auto-fill (no DOM) =====
const Core = (() => {
  // ---------- small helpers ----------
  const td = new TextDecoder('latin1');

  async function inflate(bytes) {
    const ds = new DecompressionStream('deflate');
    const stream = new Blob([bytes]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  function unpackBits(src, start, len, outLen) {
    const out = new Uint8Array(outLen);
    let i = start, o = 0; const end = start + len;
    while (o < outLen && i < end) {
      const h = src[i++];
      if (h < 128) { const n = h + 1; out.set(src.subarray(i, i + n), o); i += n; o += n; }
      else if (h > 128) { const n = 257 - h; out.fill(src[i++], o, o + n); o += n; }
    }
    return out;
  }
  function packBits(row) { // returns Uint8Array
    const n = row.length, out = new Uint8Array(n + Math.ceil(n / 128) + 2); let o = 0, i = 0;
    while (i < n) {
      let j = i; while (j + 1 < n && row[j + 1] === row[i] && j - i < 127) j++;
      if (j > i) { out[o++] = 257 - (j - i + 1); out[o++] = row[i]; i = j + 1; continue; }
      let k = i; // literal run
      while (k < n && k - i < 128 && !(k + 2 < n && row[k] === row[k + 1] && row[k] === row[k + 2])) k++;
      if (k === i) k = i + 1;
      out[o++] = k - i - 1; out.set(row.subarray(i, k), o); o += k - i; i = k;
    }
    return out.subarray(0, o);
  }

  // ---------- PSD read ----------
  async function readPSD(buf, progress = () => {}) {
    const u8 = new Uint8Array(buf), dv = new DataView(buf); let p = 0;
    const r8 = () => u8[p++], r16 = () => { const v = dv.getUint16(p); p += 2; return v; };
    const s16 = () => { const v = dv.getInt16(p); p += 2; return v; };
    const r32 = () => { const v = dv.getUint32(p); p += 4; return v; };
    const s32 = () => { const v = dv.getInt32(p); p += 4; return v; };
    const str = n => { const s = td.decode(u8.subarray(p, p + n)); p += n; return s; };
    if (str(4) !== '8BPS') throw new Error('This is not a PSD file.');
    const ver = r16(); if (ver !== 1) throw new Error('Large PSB files are not supported yet. Save as a normal PSD.');
    p += 6; const nch = r16(), H = r32(), W = r32(), depth = r16(), mode = r16();
    if (depth !== 8) throw new Error('The PSD must be 8 bits per channel (this one is ' + depth + '-bit).');
    if (mode !== 3) throw new Error('The PSD must be in RGB colour mode.');
    { const a = r32(); p += a; } { const b = r32(); p += b; }
    const lmLen = r32(), lmEnd = p + lmLen;
    const layers = [];
    if (lmLen > 0) {
      const liLen = r32(), liEnd = p + liLen;
      if (liLen > 0) {
        const count = Math.abs(s16()); const recs = [];
        for (let i = 0; i < count; i++) {
          const top = s32(), left = s32(), bottom = s32(), right = s32(), nc = r16();
          const chans = []; for (let c = 0; c < nc; c++) chans.push({ id: s16(), len: r32() });
          p += 4; const blend = str(4), opacity = r8(), clip = r8(), flags = r8(); p += 1;
          const extra = r32(), es = p;
          { const a = r32(); p += a; } { const b = r32(); p += b; }
          const nl = r8(); let name = str(nl); p += (4 - ((nl + 1) % 4)) % 4;
          let divider = 0;
          while (p + 12 <= es + extra) {
            p += 4; const key = str(4), len = r32(), ds = p;
            if (key === 'luni') { const n = r32(); let s = ''; for (let k = 0; k < n; k++) s += String.fromCharCode(dv.getUint16(p + k * 2)); name = s.replace(/\0+$/, ''); }
            if (key === 'lsct' || key === 'lsdk') divider = dv.getUint32(ds);
            p = ds + len;
          }
          p = es + extra;
          recs.push({ name, top, left, w: right - left, h: bottom - top, chans, blend, opacity, clip: !!clip, hidden: !!(flags & 2), divider });
        }
        for (let i = 0; i < recs.length; i++) {
          const R = recs[i], { w, h } = R; const ch = {};
          for (const c of R.chans) {
            const st = p, comp = r16();
            if (c.id >= -1 && w > 0 && h > 0) {
              if (comp === 0) ch[c.id] = u8.slice(p, p + w * h);
              else if (comp === 1) {
                const counts = []; for (let y = 0; y < h; y++) counts.push(r16());
                const out = new Uint8Array(w * h); let q = p;
                for (let y = 0; y < h; y++) { out.set(unpackBits(u8, q, counts[y], w), y * w); q += counts[y]; }
                ch[c.id] = out;
              } else {
                let d = await inflate(u8.subarray(p, st + c.len));
                if (comp === 3) for (let y = 0; y < h; y++) for (let x = 1; x < w; x++) d[y * w + x] = (d[y * w + x] + d[y * w + x - 1]) & 255;
                ch[c.id] = d;
              }
            }
            p = st + c.len;
          }
          if (w > 0 && h > 0 && ch[0]) {
            const rgba = new Uint8ClampedArray(w * h * 4), a = ch[-1];
            for (let k = 0, j = 0; k < w * h; k++, j += 4) { rgba[j] = ch[0][k]; rgba[j + 1] = (ch[1] || ch[0])[k]; rgba[j + 2] = (ch[2] || ch[0])[k]; rgba[j + 3] = a ? a[k] : 255; }
            R.rgba = rgba;
          }
          delete R.chans;
          if (i % 10 === 0) await progress(i / recs.length);
        }
        // group structure (records are bottom -> top)
        const stack = []; let gid = 0;
        for (const R of recs) {
          if (R.divider === 3) { stack.push([]); continue; }
          if (R.divider === 1 || R.divider === 2) {
            const g = { id: ++gid, name: R.name, hidden: R.hidden, open: R.divider === 1, opacity: R.opacity, blend: R.blend };
            const kids = stack.pop() || [];
            for (const L of kids) L.path.unshift(g);
            if (stack.length) stack[stack.length - 1].push(...kids);
            continue;
          }
          R.path = []; layers.push(R);
          if (stack.length) stack[stack.length - 1].push(R);
        }
        layers.reverse(); // top -> bottom
      }
    }
    p = lmEnd;
    if (!layers.length) { // flat PSD: read composite image
      const comp = r16(), n = W * H, chs = [];
      if (comp === 1) {
        const counts = []; for (let i = 0; i < nch * H; i++) counts.push(r16());
        let ci = 0; for (let c = 0; c < nch; c++) { const out = new Uint8Array(n); for (let y = 0; y < H; y++) { out.set(unpackBits(u8, p, counts[ci], W), y * W); p += counts[ci++]; } chs.push(out); }
      } else if (comp === 0) { for (let c = 0; c < nch; c++) { chs.push(u8.slice(p, p + n)); p += n; } }
      else throw new Error('The merged-image compression of this PSD is not supported.');
      const rgba = new Uint8ClampedArray(n * 4);
      for (let k = 0, j = 0; k < n; k++, j += 4) { rgba[j] = chs[0][k]; rgba[j + 1] = chs[1][k]; rgba[j + 2] = chs[2][k]; rgba[j + 3] = nch > 3 ? chs[3][k] : 255; }
      layers.push({ name: 'Image', top: 0, left: 0, w: W, h: H, rgba, blend: 'norm', opacity: 255, clip: false, hidden: false, path: [] });
    }
    return { width: W, height: H, layers };
  }

  // ---------- PSD write ----------
  // layers: top->bottom [{name,x,y,w,h,rgba,hidden,opacity,blend,clip,path:[{id,name,hidden,open}]}]
  function writePSD({ width, height, layers, composite }) {
    const chunks = []; let size = 0;
    const B = n => { const b = new Uint8Array(n); chunks.push(b); size += n; return new DataView(b.buffer); };
    const put = b => { chunks.push(b); size += b.length; };
    const ascii = s => Uint8Array.from(s, c => c.charCodeAt(0) & 255);
    let d = B(26); put; d.setUint32(0, 0x38425053); d.setUint16(4, 1); d.setUint16(12, 4); d.setUint32(14, height); d.setUint32(18, width); d.setUint16(22, 8); d.setUint16(24, 3);
    B(4); B(4); // color mode, resources
    // build records bottom->top with group dividers
    const recs = []; let open = [];
    const closeTo = k => { while (open.length > k) { const g = open.pop(); recs.push({ group: g, divider: g.open === false ? 2 : 1 }); } };
    for (let i = layers.length - 1; i >= 0; i--) {
      const L = layers[i], P = L.path || [];
      let k = 0; while (k < open.length && k < P.length && open[k].id === P[k].id) k++;
      closeTo(k);
      for (let j = k; j < P.length; j++) { recs.push({ divider: 3 }); open.push(P[j]); }
      recs.push({ layer: L });
    }
    closeTo(0);
    // encode channel data
    const enc = recs.map(r => {
      const L = r.layer;
      if (!L || !L.rgba || !L.w || !L.h) return [[-1, Uint8Array.of(0, 0)], [0, Uint8Array.of(0, 0)], [1, Uint8Array.of(0, 0)], [2, Uint8Array.of(0, 0)]];
      const { w, h, rgba } = L, row = new Uint8Array(w), res = [];
      for (const [id, off] of [[-1, 3], [0, 0], [1, 1], [2, 2]]) {
        const packed = []; let tot = 0;
        for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) row[x] = rgba[(y * w + x) * 4 + off]; const pk = packBits(row); packed.push(pk.slice()); tot += pk.length; }
        const out = new Uint8Array(2 + 2 * h + tot), dv = new DataView(out.buffer); dv.setUint16(0, 1);
        let q = 2 + 2 * h; packed.forEach((pk, y) => { dv.setUint16(2 + 2 * y, pk.length); out.set(pk, q); q += pk.length; });
        res.push([id, out]);
      }
      return res;
    });
    const recBytes = recs.map((r, i) => {
      const L = r.layer || {}, g = r.group;
      const name = g ? g.name : r.divider === 3 ? '</Layer group>' : (L.name || 'Layer');
      const parts = [];
      const hdr = new Uint8Array(16 + 2 + 6 * 4 + 16), dv = new DataView(hdr.buffer);
      const x = L.x || 0, y = L.y || 0, w = L.rgba ? L.w : 0, h = L.rgba ? L.h : 0;
      dv.setInt32(0, y); dv.setInt32(4, x); dv.setInt32(8, y + h); dv.setInt32(12, x + w); dv.setUint16(16, 4);
      enc[i].forEach(([id, data], k) => { dv.setInt16(18 + k * 6, id); dv.setUint32(20 + k * 6, data.length); });
      let o = 42; hdr.set(ascii('8BIM'), o); hdr.set(ascii(g ? 'pass' : (L.blend || 'norm')), o + 4);
      hdr[o + 8] = g ? (g.opacity ?? 255) : (L.opacity ?? 255); hdr[o + 9] = (!g && L.clip) ? 1 : 0;
      const hidden = g ? g.hidden : r.divider === 3 ? false : L.hidden;
      hdr[o + 10] = (hidden ? 2 : 0) | 8 | (r.divider ? 16 : 0); hdr[o + 11] = 0;
      // extra
      const an = ascii(name.replace(/[^\x20-\x7e]/g, '_').slice(0, 255)); const pl = 1 + an.length, pad = (4 - pl % 4) % 4;
      const pas = new Uint8Array(pl + pad); pas[0] = an.length; pas.set(an, 1);
      const nm = [...name]; const luni = new Uint8Array(12 + 4 + nm.length * 2 + ((nm.length * 2) % 4 ? 2 : 0)), lv = new DataView(luni.buffer);
      luni.set(ascii('8BIMluni')); lv.setUint32(8, luni.length - 12); lv.setUint32(12, nm.length); nm.forEach((c, k) => lv.setUint16(16 + k * 2, c.charCodeAt(0)));
      let lsct = new Uint8Array(0);
      if (r.divider) { lsct = new Uint8Array(12 + (r.divider === 3 ? 4 : 12)); const sv = new DataView(lsct.buffer); lsct.set(ascii('8BIMlsct')); sv.setUint32(8, lsct.length - 12); sv.setUint32(12, r.divider); if (r.divider !== 3) { lsct.set(ascii('8BIMpass'), 16); } }
      const extraLen = 8 + pas.length + luni.length + lsct.length;
      const ex = new Uint8Array(4); new DataView(ex.buffer).setUint32(0, extraLen);
      parts.push(hdr.subarray(0, 54), ex, new Uint8Array(8), pas, luni, lsct);
      return parts;
    });
    let liLen = 2; recBytes.forEach(ps => ps.forEach(b => liLen += b.length)); enc.forEach(cs => cs.forEach(([, b]) => liLen += b.length));
    const liPad = liLen % 2; liLen += liPad;
    d = B(4); d.setUint32(0, liLen + 4 + 4);
    d = B(4); d.setUint32(0, liLen);
    d = B(2); d.setInt16(0, -recs.length);
    recBytes.forEach(ps => ps.forEach(put));
    enc.forEach(cs => cs.forEach(([, b]) => put(b)));
    if (liPad) B(1);
    B(4); // global mask info
    // composite (RLE)
    d = B(2); d.setUint16(0, 1);
    const comp = composite || new Uint8ClampedArray(width * height * 4);
    const counts = new Uint8Array(4 * height * 2), cdv = new DataView(counts.buffer); put(counts);
    const row = new Uint8Array(width); let ci = 0;
    for (const off of [0, 1, 2, 3]) for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) row[x] = comp[(y * width + x) * 4 + off];
      const pk = packBits(row).slice(); cdv.setUint16(2 * ci++, pk.length); put(pk);
    }
    return chunks;
  }

  // ---------- masks ----------
  // binary dilate (r>0) / erode on Uint8 mask using separable running sums (square window)
  function morph(m, w, h, r, erode) {
    if (r <= 0) return m.slice();
    const tmp = new Uint16Array(w * h), out = new Uint8Array(w * h), win = 2 * r + 1;
    for (let y = 0; y < h; y++) {
      let s = 0; const o = y * w;
      for (let x = 0; x < Math.min(r, w); x++) s += m[o + x] ? 1 : 0;
      for (let x = 0; x < w; x++) {
        if (x + r < w) s += m[o + x + r] ? 1 : 0;
        if (x - r - 1 >= 0) s -= m[o + x - r - 1] ? 1 : 0;
        tmp[o + x] = s;
      }
    }
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let y = 0; y < Math.min(r, h); y++) s += tmp[y * w + x];
      for (let y = 0; y < h; y++) {
        if (y + r < h) s += tmp[(y + r) * w + x];
        if (y - r - 1 >= 0) s -= tmp[(y - r - 1) * w + x];
        out[y * w + x] = erode ? (s >= win * win ? 1 : 0) : (s > 0 ? 1 : 0);
      }
    }
    return out;
  }
  const dilate = (m, w, h, r) => morph(m, w, h, r, false);
  const erode = (m, w, h, r) => morph(m, w, h, r, true);
  function bbox(m, w, h) {
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) { const o = y * w; let any = false; for (let x = 0; x < w; x++) if (m[o + x]) { any = true; if (x < x0) x0 = x; break; } if (!any) continue; for (let x = w - 1; x >= 0; x--) if (m[o + x]) { if (x > x1) x1 = x; break; } if (y < y0) y0 = y; y1 = y; }
    return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }
  // integral-image box mean helper
  function boxSum(src, w, h, r) { // Float32 single channel -> Float32 window sums
    const I = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) { let s = 0; for (let x = 0; x < w; x++) { s += src[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + s; } }
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) { const a = Math.max(0, y - r), b = Math.min(h, y + r + 1); for (let x = 0; x < w; x++) { const c = Math.max(0, x - r), e = Math.min(w, x + r + 1); out[y * w + x] = I[b * (w + 1) + e] - I[a * (w + 1) + e] - I[b * (w + 1) + c] + I[a * (w + 1) + c]; } }
    return out;
  }
  // snap mask edge to colour boundary inside a band; img rgba same size as mask
  function refineEdge(mask, img, w, h, band) {
    const inner = erode(mask, w, h, band), outer = dilate(mask, w, h, band), n = w * h, R = band * 3;
    const fi = new Float32Array(n), bo = new Float32Array(n);
    for (let k = 0; k < n; k++) { fi[k] = inner[k]; bo[k] = (!outer[k] && img[k * 4 + 3] > 0) ? 1 : 0; }
    const fc = boxSum(fi, w, h, R), bc = boxSum(bo, w, h, R), out = mask.slice();
    const F = [], Bk = [];
    for (let c = 0; c < 3; c++) { const a = new Float32Array(n), b = new Float32Array(n); for (let k = 0; k < n; k++) { a[k] = img[k * 4 + c] * fi[k]; b[k] = img[k * 4 + c] * bo[k]; } F.push(boxSum(a, w, h, R)); Bk.push(boxSum(b, w, h, R)); }
    for (let k = 0; k < n; k++) {
      if (!outer[k] || inner[k]) continue;
      if (img[k * 4 + 3] < 20) { out[k] = 0; continue; }
      if (fc[k] < 1) continue; if (bc[k] < 1) { out[k] = mask[k]; continue; }
      let df = 0, db = 0;
      for (let c = 0; c < 3; c++) { const v = img[k * 4 + c], mf = F[c][k] / fc[k], mb = Bk[c][k] / bc[k]; df += (v - mf) ** 2; db += (v - mb) ** 2; }
      out[k] = df <= db ? 1 : 0;
    }
    // keep only parts connected to the inner core (drop islands), then fill small pinholes
    return cleanup(out, inner, w, h);
  }
  function cleanup(m, seed, w, h) {
    const keep = new Uint8Array(w * h), st = []; for (let k = 0; k < w * h; k++) if (seed[k] && m[k]) { keep[k] = 1; st.push(k); }
    if (!st.length) return m;
    while (st.length) { const k = st.pop(), x = k % w; for (const q of [k - w, k + w, x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1]) if (q >= 0 && q < w * h && m[q] && !keep[q]) { keep[q] = 1; st.push(q); } }
    return keep;
  }
  // flood select by colour
  function magicWand(img, w, h, sx, sy, tol, contiguous = true) {
    const n = w * h, out = new Uint8Array(n), k0 = sy * w + sx;
    const r0 = img[k0 * 4], g0 = img[k0 * 4 + 1], b0 = img[k0 * 4 + 2], a0 = img[k0 * 4 + 3], t2 = tol * tol * 3;
    const ok = k => { const j = k * 4; if ((a0 < 20) !== (img[j + 3] < 20)) return false; if (a0 < 20) return true; const dr = img[j] - r0, dg = img[j + 1] - g0, db = img[j + 2] - b0; return dr * dr + dg * dg + db * db <= t2; };
    if (!contiguous) { for (let k = 0; k < n; k++) if (ok(k)) out[k] = 1; return out; }
    const st = [k0]; out[k0] = 1;
    while (st.length) { const k = st.pop(), x = k % w; for (const q of [k - w, k + w, x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1]) if (q >= 0 && q < n && !out[q] && ok(q)) { out[q] = 1; st.push(q); } }
    return out;
  }
  const isMarker = (r, g, b, a) => a > 0 && r > 140 && b > 140 && g < 0.6 * Math.min(r, b) && Math.abs(r - b) < 110;

  // ---------- fill ----------
  function pushPull(col, wt, w, h) { // col: Float32 n*3 (straight colour), wt: Float32 n -> Float32 n*3
    const levels = [{ w, h, c: new Float32Array(w * h * 3), a: wt }];
    for (let k = 0; k < w * h; k++) for (let c = 0; c < 3; c++) levels[0].c[k * 3 + c] = col[k * 3 + c] * wt[k];
    while (levels[levels.length - 1].w > 2 || levels[levels.length - 1].h > 2) {
      const L = levels[levels.length - 1], W2 = Math.ceil(L.w / 2), H2 = Math.ceil(L.h / 2);
      const c2 = new Float32Array(W2 * H2 * 3), a2 = new Float32Array(W2 * H2);
      for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) { const k = y * L.w + x, q = (y >> 1) * W2 + (x >> 1); a2[q] += L.a[k] / 4; c2[q * 3] += L.c[k * 3] / 4; c2[q * 3 + 1] += L.c[k * 3 + 1] / 4; c2[q * 3 + 2] += L.c[k * 3 + 2] / 4; }
      levels.push({ w: W2, h: H2, c: c2, a: a2 });
    }
    let T = levels[levels.length - 1], sa = 0; const mean = [0, 0, 0];
    for (let k = 0; k < T.w * T.h; k++) { sa += T.a[k]; for (let c = 0; c < 3; c++) mean[c] += T.c[k * 3 + c]; }
    let cur = new Float32Array(T.w * T.h * 3);
    for (let k = 0; k < T.w * T.h; k++) for (let c = 0; c < 3; c++) cur[k * 3 + c] = T.a[k] > 1e-6 ? T.c[k * 3 + c] / T.a[k] : mean[c] / Math.max(sa, 1e-6);
    let cw = T.w, ch = T.h;
    for (let li = levels.length - 2; li >= 0; li--) {
      const L = levels[li], nxt = new Float32Array(L.w * L.h * 3);
      for (let y = 0; y < L.h; y++) {
        const fy = Math.min(Math.max((y + 0.5) / 2 - 0.5, 0), ch - 1), y0 = Math.floor(fy), y1 = Math.min(y0 + 1, ch - 1), ty = fy - y0;
        for (let x = 0; x < L.w; x++) {
          const fx = Math.min(Math.max((x + 0.5) / 2 - 0.5, 0), cw - 1), x0 = Math.floor(fx), x1 = Math.min(x0 + 1, cw - 1), tx = fx - x0;
          const k = y * L.w + x, a = L.a[k], an = Math.min(a * 4, 1);
          for (let c = 0; c < 3; c++) {
            const up = (cur[(y0 * cw + x0) * 3 + c] * (1 - tx) + cur[(y0 * cw + x1) * 3 + c] * tx) * (1 - ty) + (cur[(y1 * cw + x0) * 3 + c] * (1 - tx) + cur[(y1 * cw + x1) * 3 + c] * tx) * ty;
            nxt[k * 3 + c] = a > 1e-6 ? (L.c[k * 3 + c] / a) * an + up * (1 - an) : up;
          }
        }
      }
      cur = nxt; cw = L.w; ch = L.h;
    }
    return cur;
  }
  function lab(r, g, b) { // fast approx Lab
    const f = v => { v /= 255; return v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92; };
    const R = f(r), G = f(g), B = f(b);
    let X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.9505, Y = 0.2126 * R + 0.7152 * G + 0.0722 * B, Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.089;
    const g3 = t => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116; X = g3(X); Y = g3(Y); Z = g3(Z);
    return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)];
  }
  // which source pixels to spread: the largest colour family (so accessories/shadows don't bleed)
  function dominantWeight(rgba, src, w, h, k = 3, ring = null, pick = null) {
    const idx = []; for (let i = 0; i < w * h; i++) if (src[i]) idx.push(i);
    const wt = new Float32Array(w * h); if (!idx.length) return wt;
    const step = Math.max(1, Math.floor(idx.length / 15000)), S = [];
    for (let i = 0; i < idx.length; i += step) { const j = idx[i] * 4; S.push(lab(rgba[j], rgba[j + 1], rgba[j + 2])); }
    const K = Math.min(k, S.length); let C = []; C.push(S[0]);
    while (C.length < K) { let best = 0, bi = 0; S.forEach((s, i) => { const d = Math.min(...C.map(c => (s[0] - c[0]) ** 2 + (s[1] - c[1]) ** 2 + (s[2] - c[2]) ** 2)); if (d > best) { best = d; bi = i; } }); C.push(S[bi]); }
    let lbl = new Int32Array(S.length);
    for (let it = 0; it < 12; it++) {
      S.forEach((s, i) => { let bd = 1e18; C.forEach((c, j) => { const d = (s[0] - c[0]) ** 2 + (s[1] - c[1]) ** 2 + (s[2] - c[2]) ** 2; if (d < bd) { bd = d; lbl[i] = j; } }); });
      C = C.map((c, j) => { const m = [0, 0, 0]; let n = 0; S.forEach((s, i) => { if (lbl[i] === j) { m[0] += s[0]; m[1] += s[1]; m[2] += s[2]; n++; } }); return n ? m.map(v => v / n) : c; });
    }
    const near = (l) => { let bj = 0, bd = 1e18; C.forEach((c, j) => { const d = (l[0] - c[0]) ** 2 + (l[1] - c[1]) ** 2 + (l[2] - c[2]) ** 2; if (d < bd) { bd = d; bj = j; } }); return bj; };
    let cnt = C.map((_, j) => lbl.reduce((a, l) => a + (l === j), 0));
    if (ring) { // prefer the colour family that touches the area to fill
      const rc = C.map(() => 0); let any = 0;
      for (let i = 0; i < w * h; i += 3) if (ring[i] && src[i]) { const j = i * 4; rc[near(lab(rgba[j], rgba[j + 1], rgba[j + 2]))]++; any++; }
      if (any > 30) cnt = rc;
    }
    let big = cnt.indexOf(Math.max(...cnt));
    if (pick) big = near(lab(pick[0], pick[1], pick[2]));
    const cb = C[big];
    const ds = S.filter((_, i) => lbl[i] === big).map(s => Math.hypot(s[0] - cb[0], s[1] - cb[1], s[2] - cb[2])).sort((a, b) => a - b);
    const tol = Math.max(25, ds[Math.floor(ds.length * 0.9)] || 25);
    let n = 0;
    for (const i of idx) { const j = i * 4, l = lab(rgba[j], rgba[j + 1], rgba[j + 2]); if (Math.hypot(l[0] - cb[0], l[1] - cb[1], l[2] - cb[2]) < tol) { wt[i] = 1; n++; } }
    if (n < 50) for (const i of idx) wt[i] = 1;
    return wt;
  }
  // rgba: part pixels (w*h*4). src: Uint8 trusted pixels. fill: Uint8 region to fill (alpha 255 there).
  // clean: also repaint src pixels within `clean` px of the fill region (dirty cut edge). Returns new rgba.
  // islands of colour completely surrounded by the marked area (the artist's colour dots)
  function enclosedIslands(rgba, fill, w, h) {
    const n = w * h, out = new Uint8Array(n), seen = new Uint8Array(n), st = [];
    const push = k => { if (!seen[k] && !fill[k]) { seen[k] = 1; st.push(k); } };
    for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
    for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
    while (st.length) { const k = st.pop(), x = k % w; if (k >= w) push(k - w); if (k < n - w) push(k + w); if (x > 0) push(k - 1); if (x < w - 1) push(k + 1); }
    let c = 0; for (let k = 0; k < n; k++) if (!fill[k] && !seen[k] && rgba[k * 4 + 3] > 0) { out[k] = 1; c++; }
    return { mask: out, count: c };
  }
  // 'Stretch from the edges': every pixel of the mark takes the colour of the closest clean pixel on its edge, so colours
  // run straight in from each side and meet in the middle between the sides (not at the middle of the shape's box).
  // A light blur inside the mark then softens the line where two sides meet.
  function stretchFill(rgba, wt, fill, src, nearClean, w, h, sample) {
    const b = bbox(fill, w, h), f = new Float32Array(w * h * 3);
    for (let k = 0; k < w * h; k++) { f[k * 3] = rgba[k * 4]; f[k * 3 + 1] = rgba[k * 4 + 1]; f[k * 3 + 2] = rgba[k * 4 + 2]; }
    if (!b) return f;
    const pad = Math.ceil(Math.max(b.w, b.h) / 2) + sample + 8, x0 = Math.max(0, b.x - pad), y0 = Math.max(0, b.y - pad), x1 = Math.min(w, b.x + b.w + pad), y1 = Math.min(h, b.y + b.h + pad), cw = x1 - x0, ch = y1 - y0, n = cw * ch;
    const seed = new Uint8Array(n), tgt = new Uint8Array(n);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const g = (y + y0) * w + x + x0, k = y * cw + x; if (wt[g] > 0) seed[k] = 1; if (fill[g] || (src[g] && nearClean[g])) tgt[k] = 1; }
    const I = nearestIndex(seed, cw, ch), c = [new Float32Array(n), new Float32Array(n), new Float32Array(n)], m = new Float32Array(n);
    for (let k = 0; k < n; k++) { const o = tgt[k] ? I[k] : (seed[k] ? k : -1); if (o < 0) continue; const ox = o % cw, oy = (o / cw) | 0, g = (oy + y0) * w + ox + x0; m[k] = 1; for (let q = 0; q < 3; q++) c[q][k] = rgba[g * 4 + q]; }
    // distance of each mark pixel to the edge it takes its colour from; the seams sit where this is largest
    const dist = new Float32Array(n); let dmax = 1;
    for (let k = 0; k < n; k++) if (tgt[k] && I[k] >= 0) { const dx = (k % cw) - (I[k] % cw), dy = ((k / cw) | 0) - ((I[k] / cw) | 0); dist[k] = Math.sqrt(dx * dx + dy * dy); if (dist[k] > dmax) dmax = dist[k]; }
    const blur = (arr, r) => { let cs = arr.map(a => a.map((v, k) => v * m[k])); for (let pass = 0; pass < 2; pass++) { const ms = boxSum(m, cw, ch, r), nx = cs.map(a => boxSum(a, cw, ch, r)); cs = nx.map(a => a.map((v, k) => ms[k] > 0 ? v / ms[k] * m[k] : 0)); } return cs; };
    // Every mark pixel already holds the colour of its nearest edge pixel (c). To hide the seams where the nearest edge
    // changes, each pixel is blurred with a radius that grows with its distance from the edge, and the blur only mixes
    // those nearest-edge colours (the mark's own pixels), never the rest of the part. So the patch keeps the colours
    // right at the cut (a dark rim stays dark) instead of drifting to the part's most common colour. Near the edge
    // the radius is small, so strands continue crisply; striped surroundings (hair) grow the radius more slowly.
    const dif = [];
    for (let k = 0; k < n; k++) { if (!seed[k] || k % cw === cw - 1) continue; const x = k % cw, y = (k / cw) | 0, g = (y + y0) * w + x + x0; let border = false;
      for (const q of [k - 1, k + 1, k - cw, k + cw]) if (q >= 0 && q < n && tgt[q] && !seed[q]) border = true; if (!border) continue;
      for (const q of [k + 1, k + cw]) { if (q >= n || !seed[q]) continue; const qq = (((q / cw) | 0) + y0) * w + (q % cw) + x0; dif.push(Math.abs(rgba[g * 4] - rgba[qq * 4]) + Math.abs(rgba[g * 4 + 1] - rgba[qq * 4 + 1]) + Math.abs(rgba[g * 4 + 2] - rgba[qq * 4 + 2])); } }
    dif.sort((a, b) => a - b); const striped = dif.length && dif[Math.floor(dif.length * 0.75)] > 12, grow = striped ? 0.25 : 0.55;
    for (let k = 0; k < n; k++) m[k] = tgt[k] && m[k] ? 1 : 0; // blur only among mark pixels
    const levels = [0]; for (let r = 2; r <= Math.max(2, dmax * grow * 2); r *= 2) levels.push(r);
    // big radii are blurred on a smaller copy (same result, much faster), then read back with bilinear sampling
    const coarse = r => { const ds = Math.max(1, r / 4), sw = Math.ceil(cw / ds), sh = Math.ceil(ch / ds), sm = new Float32Array(sw * sh), sc = [0, 1, 2].map(() => new Float32Array(sw * sh));
      for (let k = 0; k < n; k++) { if (!m[k]) continue; const j = Math.floor(((k / cw) | 0) / ds) * sw + Math.floor((k % cw) / ds); sm[j]++; for (let q = 0; q < 3; q++) sc[q][j] += c[q][k]; }
      let bs = sc, bm = sm; for (let pass = 0; pass < 2; pass++) { const ms = boxSum(bm, sw, sh, 4), nx = bs.map(a => boxSum(a, sw, sh, 4)); bs = nx; bm = ms; }
      const out = [0, 1, 2].map(() => new Float32Array(n));
      for (let k = 0; k < n; k++) { if (!m[k]) continue; const fx = Math.min(sw - 1, Math.max(0, (k % cw) / ds - 0.5)), fy = Math.min(sh - 1, Math.max(0, ((k / cw) | 0) / ds - 0.5)), xa = Math.floor(fx), ya = Math.floor(fy), xb = Math.min(sw - 1, xa + 1), yb = Math.min(sh - 1, ya + 1), tx = fx - xa, ty = fy - ya;
        let ws = 0; const acc = [0, 0, 0]; for (const [xx, yy, ww] of [[xa, ya, (1 - tx) * (1 - ty)], [xb, ya, tx * (1 - ty)], [xa, yb, (1 - tx) * ty], [xb, yb, tx * ty]]) { const j = yy * sw + xx; if (bm[j] <= 0) continue; ws += ww; for (let q = 0; q < 3; q++) acc[q] += ww * bs[q][j] / bm[j]; }
        if (ws > 0) for (let q = 0; q < 3; q++) out[q][k] = acc[q] / ws; else for (let q = 0; q < 3; q++) out[q][k] = c[q][k]; }
      return out; };
    const lv = levels.map(r => !r ? c : r < 8 ? blur(c, r) : coarse(r));
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const k = y * cw + x; if (!tgt[k] || !m[k]) continue; const g = (y + y0) * w + x + x0;
      const want = Math.max(0, dist[k] * grow - 0.5); let j = 0; while (j < levels.length - 1 && levels[j + 1] <= want) j++;
      const lo = levels[j], hi = levels[Math.min(levels.length - 1, j + 1)], t = hi > lo ? (want - lo) / (hi - lo) : 0, tt = Math.max(0, Math.min(1, t));
      const A = lv[j], B = lv[Math.min(levels.length - 1, j + 1)];
      for (let q = 0; q < 3; q++) f[g * 3 + q] = A[q][k] * (1 - tt) + B[q][k] * tt; }
    return f;
  }
  function autofill(rgba, src, fill, w, h, { clean = 2, sample = 6, dominant = true, pick = null, mode = null, dots = false } = {}) {
    if (mode === 'blend' || mode === 'stretch') dominant = false;
    let dotCore = null;
    if (dots) { const isl = enclosedIslands(rgba, fill, w, h); if (isl.count) { dotCore = erode(isl.mask, w, h, 1); let any = 0; for (let k = 0; k < w * h; k++) any += dotCore[k]; if (!any) dotCore = isl.mask; fill = Uint8Array.from(fill, (v, k) => v || isl.mask[k] ? 1 : 0); } }
    const n = w * h, out = new Uint8ClampedArray(rgba);
    let anyFill = false; for (let k = 0; k < n; k++) if (fill[k]) { anyFill = true; break; }
    if (!anyFill) return { rgba: out, ok: true, filled: 0 };
    const near = dilate(fill, w, h, Math.max(clean, sample));
    const nearClean = clean > 0 ? dilate(fill, w, h, clean) : fill;
    const nearSample = dilate(fill, w, h, sample);
    let s = new Uint8Array(n), cnt = 0; for (let k = 0; k < n; k++) if (src[k] && !nearSample[k] && !fill[k]) { s[k] = 1; cnt++; }
    if (cnt < 50) { cnt = 0; for (let k = 0; k < n; k++) { s[k] = src[k] && !fill[k] ? 1 : 0; cnt += s[k]; } }
    if (cnt < 20 && !dotCore) return { rgba: out, ok: false, filled: 0 };
    const ring = dilate(fill, w, h, sample + 16);
    let wt;
    if (dominant) wt = dominantWeight(rgba, s, w, h, 3, ring, pick);
    else { // blend every surrounding colour, but leave out lines and hard edges so they don't smear in
      const g = gradient(rgba, w, h), gs = [];
      for (let k = 0; k < n; k++) if (s[k]) gs.push(g[k]);
      gs.sort((a, b) => a - b);
      const T = Math.max(18, gs[Math.floor(gs.length * 0.8)] || 18);
      const flat = new Uint8Array(n); let c2 = 0;
      for (let k = 0; k < n; k++) if (s[k] && g[k] < T) { flat[k] = 1; c2++; }
      const edge = dilate(Uint8Array.from(g, (v, k) => s[k] && v >= T ? 1 : 0), w, h, 1); // also skip pixels right next to a line
      wt = new Float32Array(n); let c3 = 0;
      for (let k = 0; k < n; k++) if (flat[k] && !edge[k]) { wt[k] = 1; c3++; }
      if (c3 < 50) { wt = Float32Array.from(s); }
    }
    if (dotCore) for (let k = 0; k < n; k++) if (dotCore[k]) wt[k] = 3; // the artist's dots lead the colour inside the mark
    const col = new Float32Array(n * 3); for (let k = 0; k < n; k++) { col[k * 3] = rgba[k * 4]; col[k * 3 + 1] = rgba[k * 4 + 1]; col[k * 3 + 2] = rgba[k * 4 + 2]; }
    let f, filled = 0;
    if (mode === 'stretch') f = stretchFill(rgba, wt, fill, src, nearClean, w, h, sample);
    else f = pushPull(col, wt, w, h);
    if (dotCore) { // spread the dots' colours into broad, soft regions instead of small spots
      let area = 0; for (let k = 0; k < n; k++) area += fill[k];
      const R = Math.max(6, Math.round(Math.sqrt(area) / 5)), m = new Float32Array(n);
      for (let k = 0; k < n; k++) m[k] = fill[k] || src[k] ? 1 : 0;
      for (let pass = 0; pass < 2; pass++) {
        const ms = boxSum(m, w, h, R), nf = new Float32Array(n * 3);
        for (let c = 0; c < 3; c++) { const ch = new Float32Array(n); for (let k = 0; k < n; k++) ch[k] = m[k] ? (fill[k] ? f[k * 3 + c] : rgba[k * 4 + c]) : 0;
          const cs = boxSum(ch, w, h, R); for (let k = 0; k < n; k++) nf[k * 3 + c] = fill[k] && ms[k] > 0 ? cs[k] / ms[k] : f[k * 3 + c]; }
        f = nf;
      }
    }
    for (let k = 0; k < n; k++) {
      const target = fill[k] || (src[k] && nearClean[k]);
      if (!target) continue;
      out[k * 4] = f[k * 3]; out[k * 4 + 1] = f[k * 3 + 1]; out[k * 4 + 2] = f[k * 3 + 2];
      if (fill[k]) out[k * 4 + 3] = 255;
      filled++;
    }
    void near;
    return { rgba: out, ok: true, filled };
  }

  // ---------- automatic split ----------
  // colour-edge strength (0..255) of an rgba image
  function gradient(rgba, w, h) {
    const n = w * h, L = new Float32Array(n * 3), g = new Uint8Array(n);
    for (let k = 0; k < n; k++) { const a = rgba[k * 4 + 3] / 255; L[k * 3] = rgba[k * 4] * a; L[k * 3 + 1] = rgba[k * 4 + 1] * a; L[k * 3 + 2] = rgba[k * 4 + 2] * a; }
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      let m = 0;
      for (let c = 0; c < 3; c++) {
        const p = (yy, xx) => L[(yy * w + xx) * 3 + c];
        const gx = p(y - 1, x + 1) + 2 * p(y, x + 1) + p(y + 1, x + 1) - p(y - 1, x - 1) - 2 * p(y, x - 1) - p(y + 1, x - 1);
        const gy = p(y + 1, x - 1) + 2 * p(y + 1, x) + p(y + 1, x + 1) - p(y - 1, x - 1) - 2 * p(y - 1, x) - p(y - 1, x + 1);
        m += Math.abs(gx) + Math.abs(gy);
      }
      g[y * w + x] = Math.min(255, m / 12);
    }
    for (let x = 0; x < w; x++) { g[x] = g[Math.min(h - 1, 1) * w + x]; g[(h - 1) * w + x] = g[Math.max(0, h - 2) * w + x]; }
    for (let y = 0; y < h; y++) { g[y * w] = g[y * w + Math.min(w - 1, 1)]; g[y * w + w - 1] = g[y * w + Math.max(0, w - 2)]; }
    return g;
  }
  // seeded watershed (priority flood). markers: Int16 (-1 = none). mask: Uint8 (1 = paint here)
  function watershed(grad, w, h, markers, mask) {
    const n = w * h, lab = new Int16Array(n).fill(-1), qd = Array.from({ length: 256 }, () => []), ql = Array.from({ length: 256 }, () => []);
    const push = (k, l) => { const g = grad[k]; qd[g].push(k); ql[g].push(l); };
    const nb = (k, f) => { const x = k % w; if (k >= w) f(k - w); if (k < n - w) f(k + w); if (x > 0) f(k - 1); if (x < w - 1) f(k + 1); };
    for (let k = 0; k < n; k++) if (markers[k] >= 0 && mask[k]) lab[k] = markers[k];
    for (let k = 0; k < n; k++) if (lab[k] >= 0) nb(k, q => { if (lab[q] < 0 && mask[q]) push(q, lab[k]); });
    let lvl = 0;
    while (lvl < 256) {
      const D = qd[lvl], Lb = ql[lvl];
      if (!D.length) { lvl++; continue; }
      const k = D.pop(), l = Lb.pop();
      if (lab[k] >= 0) continue;
      lab[k] = l;
      nb(k, q => { if (lab[q] < 0 && mask[q]) { const g = grad[q]; qd[g].push(q); ql[g].push(l); if (g < lvl) lvl = g; } });
    }
    return lab;
  }
  function convexClosing(m, w, h, r) { return erode(dilate(m, w, h, r), w, h, r); }

  // ---------- rough selection -> clean part mask ----------
  // chamfer distance to the outside of mask
  function distIn(m, w, h) {
    const d = new Float32Array(w * h), INF = 1e9;
    for (let k = 0; k < w * h; k++) d[k] = m[k] ? INF : 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const k = y * w + x; if (!d[k]) continue; let v = d[k];
      if (x > 0) v = Math.min(v, d[k - 1] + 1); if (y > 0) { v = Math.min(v, d[k - w] + 1); if (x > 0) v = Math.min(v, d[k - w - 1] + 1.414); if (x < w - 1) v = Math.min(v, d[k - w + 1] + 1.414); } d[k] = v; }
    for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const k = y * w + x; if (!d[k]) continue; let v = d[k];
      if (x < w - 1) v = Math.min(v, d[k + 1] + 1); if (y < h - 1) { v = Math.min(v, d[k + w] + 1); if (x < w - 1) v = Math.min(v, d[k + w + 1] + 1.414); if (x > 0) v = Math.min(v, d[k + w - 1] + 1.414); } d[k] = v; }
    return d;
  }
  // mode 'shape': rough outline drawn close to the part (band px). mode 'around': loose ring/circle around the part.
  function refineRough(rough, rgba, w, h, { mode = 'shape', band = 12 } = {}) {
    const n = w * h, mk = new Int16Array(n).fill(-1), mask = new Uint8Array(n).fill(1);
    let inner, outer;
    if (mode === 'around') {
      const d = distIn(rough, w, h); let mx = 0; for (let k = 0; k < n; k++) if (d[k] > mx) mx = d[k];
      inner = new Uint8Array(n); for (let k = 0; k < n; k++) inner[k] = d[k] >= mx * 0.5 ? 1 : 0;
      outer = rough;
    } else { inner = erode(rough, w, h, band); outer = dilate(rough, w, h, band); }
    for (let k = 0; k < n; k++) {
      const a = rgba[k * 4 + 3];
      if (a < 10) { mk[k] = 1; continue; }
      if (inner[k]) mk[k] = 0; else if (!outer[k]) mk[k] = 1;
    }
    const lab = watershed(gradient(rgba, w, h), w, h, mk, mask);
    let out = new Uint8Array(n); for (let k = 0; k < n; k++) out[k] = lab[k] === 0 && outer[k] && rgba[k * 4 + 3] >= 10 ? 1 : 0;
    out = cleanup(out, inner, w, h);
    const closed = erode(dilate(out, w, h, 2), w, h, 2); // close pinholes
    for (let k = 0; k < n; k++) if (closed[k] && outer[k] && rgba[k * 4 + 3] >= 10) out[k] = 1;
    return out;
  }
  // exact Euclidean nearest-source index (Felzenszwalb-Huttenlocher), sources where seed[k]
  function nearestIndex(seed, w, h) {
    const INF = 1e20, n = w * h, f = new Float64Array(Math.max(w, h)), d = new Float64Array(Math.max(w, h)), v = new Int32Array(Math.max(w, h)), z = new Float64Array(Math.max(w, h) + 1), arg = new Int32Array(Math.max(w, h));
    const dt1 = (len, idxIn, idxOut) => { // 1D lower envelope; idxIn: source index per cell (-1 none)
      let k = 0; v[0] = -1;
      for (let q = 0; q < len; q++) { if (f[q] >= INF) continue; if (v[0] === -1) { v[0] = q; z[0] = -INF; z[1] = INF; k = 0; continue; }
        let s; while (true) { const p = v[k]; s = ((f[q] + q * q) - (f[p] + p * p)) / (2 * q - 2 * p); if (s <= z[k]) { k--; if (k < 0) { k = 0; break; } } else break; }
        if (k === 0 && v[0] !== -1 && (((f[q] + q * q) - (f[v[0]] + v[0] * v[0])) / (2 * q - 2 * v[0])) <= z[0]) { v[0] = q; z[0] = -INF; z[1] = INF; continue; }
        k++; v[k] = q; z[k] = s; z[k + 1] = INF; }
      if (v[0] === -1) { for (let q = 0; q < len; q++) { d[q] = INF; idxOut[q] = -1; } return; }
      k = 0; for (let q = 0; q < len; q++) { while (z[k + 1] < q) k++; const p = v[k]; d[q] = (q - p) * (q - p) + f[p]; idxOut[q] = idxIn[p]; }
    };
    const D = new Float64Array(n), I = new Int32Array(n).fill(-1);
    const colIn = new Int32Array(h), colOut = new Int32Array(h);
    for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) { const k = y * w + x; f[y] = seed[k] ? 0 : INF; colIn[y] = seed[k] ? k : -1; } dt1(h, colIn, colOut); for (let y = 0; y < h; y++) { D[y * w + x] = d[y]; I[y * w + x] = colOut[y]; } }
    const rowIn = new Int32Array(w), rowOut = new Int32Array(w);
    for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) { f[x] = D[y * w + x]; rowIn[x] = I[y * w + x]; } dt1(w, rowIn, rowOut); for (let x = 0; x < w; x++) I[y * w + x] = rowOut[x]; }
    return I;
  }
  // fill `fill` area with the colour of the nearest trusted pixel (true distance), then soften inside the area
  function fillNearest(rgba, src, fill, w, h, { trim = 2, soft = 8 } = {}) {
    const n = w * h, out = new Uint8ClampedArray(rgba), near = trim ? dilate(fill, w, h, trim) : fill;
    let seed = new Uint8Array(n), cnt = 0; for (let k = 0; k < n; k++) if (src[k] && !near[k]) { seed[k] = 1; cnt++; }
    if (cnt < 20) { cnt = 0; for (let k = 0; k < n; k++) { seed[k] = src[k] && !fill[k] ? 1 : 0; cnt += seed[k]; } }
    if (cnt < 1) return { rgba: out, ok: false };
    const I = nearestIndex(seed, w, h);
    const tgt = new Uint8Array(n); for (let k = 0; k < n; k++) tgt[k] = fill[k] || (near[k] && src[k]) ? 1 : 0;
    const col = [new Float32Array(n), new Float32Array(n), new Float32Array(n)], wt = new Float32Array(n);
    for (let k = 0; k < n; k++) { const o = tgt[k] ? I[k] : (seed[k] ? k : -1); if (o < 0) continue; wt[k] = 1; for (let c = 0; c < 3; c++) col[c][k] = rgba[o * 4 + c]; }
    let filled = 0;
    if (soft > 0) {
      let cs = col, ws = wt;
      for (let pass = 0; pass < 2; pass++) { const nw = boxSum(ws, w, h, soft); cs = cs.map(c => { const s = boxSum(c, w, h, soft); for (let k = 0; k < n; k++) s[k] = nw[k] > 0 ? s[k] / nw[k] : 0; return s; }); ws = new Float32Array(n).fill(0); for (let k = 0; k < n; k++) ws[k] = nw[k] > 0 ? 1 : 0; for (const c of cs) for (let k = 0; k < n; k++) c[k] *= 1; }
      for (let k = 0; k < n; k++) if (tgt[k]) { for (let c = 0; c < 3; c++) out[k * 4 + c] = cs[c][k]; filled++; }
    } else for (let k = 0; k < n; k++) if (tgt[k] && I[k] >= 0) { for (let c = 0; c < 3; c++) out[k * 4 + c] = col[c][k]; filled++; }
    for (let k = 0; k < n; k++) if (fill[k]) out[k * 4 + 3] = 255;
    return { rgba: out, ok: true, filled };
  }
  return { enclosedIslands, nearestIndex, refineRough, fillNearest, distIn, gradient, watershed, convexClosing, readPSD, writePSD, dilate, erode, bbox, refineEdge, magicWand, isMarker, autofill, pushPull, packBits, unpackBits };
})();
if (typeof module !== 'undefined') module.exports = Core;
