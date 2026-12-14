// ===== Web Worker for the heavy jobs (snap a part to the lines, cut + patch a part, fill a marked area) =====
// The page builds this worker from its own source (Core + AutoMarks + this file), so it also works offline.
// Messages: { id, op, a } -> { id, res } or { id, err }. Big pixel buffers are transferred, not copied.
self.onmessage = e => {
  const { id, op, a } = e.data;
  try { const { res, tr } = AutoMarks.job(op, a); self.postMessage({ id, res }, tr); }
  catch (err) { self.postMessage({ id, err: String(err && err.stack || err) }); }
};
