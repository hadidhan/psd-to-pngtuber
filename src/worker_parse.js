// ===== Web Worker: reads the PSD off the main thread (parser.js is put in front of this file) =====
// The page sends {file}; the worker answers with progress messages and then the layer tree.
// Layer pixels go back as transferred ArrayBuffers (moved, not copied).
self.onmessage=async e=>{
  try{
    let last=0;
    const doc=await parsePSD(e.data.file,(i,n)=>{const t=Date.now();if(t-last>100||i===n){last=t;self.postMessage({type:'progress',i,n})}});
    const bufs=[];const walk=g=>{for(const c of g.children){if(c.type==='group')walk(c);else if(c.px)bufs.push(c.px.buf.buffer)}};walk(doc.root);
    self.postMessage({type:'done',doc},bufs);
  }catch(err){
    self.postMessage({type:'error',message:err&&err.message||String(err),memory:err instanceof RangeError});
  }
};
