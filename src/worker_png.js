// ===== Web Worker: PNG encoding and layer-panel thumbnails =====
// Several of these run at once (one per CPU core, minus one), so PNGs are made in parallel, off the main thread.
// Messages {id, op, W, H, x, y, w, h, ...}; the answer is {id, png} (the PNG file bytes, transferred).
//   op 'bitmap': bmp = ImageBitmap of the picture, drawn at x,y on a transparent W*H canvas and encoded by the
//                browser's own PNG encoder (OffscreenCanvas.convertToBlob, the same encoder as canvas.toBlob).
//   op 'png':    buf = RGBA pixels (w*h*4) at x,y on a transparent W*H image, encoded here (filters + pako deflate).
//                Used when the browser has no OffscreenCanvas; ~10x slower than the native encoder.
//   op 'thumb':  like 'png', but the result is a small PNG (longest side 96 px) for the layer panel.
const CRCT=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0}return t})();
function crc(c,u){for(let i=0;i<u.length;i++)c=CRCT[(c^u[i])&255]^(c>>>8);return c}
function chunk(type,data){
  const out=new Uint8Array(12+data.length),dv=new DataView(out.buffer);
  dv.setUint32(0,data.length);for(let i=0;i<4;i++)out[4+i]=type.charCodeAt(i);out.set(data,8);
  dv.setUint32(8+data.length,(crc(0xFFFFFFFF,out.subarray(4,8+data.length))^0xFFFFFFFF)>>>0);return out}
// one row, filtered with the filter that gives the smallest sum (the usual PNG heuristic: None, Sub, Up, Paeth).
// Only bytes s..e can be non-zero (the rest of the row and of the row above is transparent).
// out[0] = filter type, out[1+i] = filtered byte i. F holds 4 scratch rows.
function filterRow(cur,prev,s,e,out,F){
  const f0=F[0],f1=F[1],f2=F[2],f4=F[3];let s0=0,s1=0,s2=0,s4=0;
  for(let i=s;i<e;i++){
    const x=cur[i],b=prev[i];let a=0,c=0;if(i>=4){a=cur[i-4];c=prev[i-4]}
    let v=x;f0[i]=v;s0+=v<128?v:256-v;
    v=(x-a)&255;f1[i]=v;s1+=v<128?v:256-v;
    v=(x-b)&255;f2[i]=v;s2+=v<128?v:256-v;
    const p=a+b-c;let pa=p-a,pb=p-b,pc=p-c;if(pa<0)pa=-pa;if(pb<0)pb=-pb;if(pc<0)pc=-pc;
    v=(x-(pa<=pb&&pa<=pc?a:pb<=pc?b:c))&255;f4[i]=v;s4+=v<128?v:256-v}
  let best=0,src=f0,m=s0;if(s1<m){m=s1;best=1;src=f1}if(s2<m){m=s2;best=2;src=f2}if(s4<m){best=4;src=f4}
  out[0]=best;out.set(src.subarray(s,e),s+1);
}
function encodePNG(W,H,px,x0,y0,w,h){
  const d=new pako.Deflate({level:1}),stride=W*4,rowLen=stride+1;
  const ihdr=new Uint8Array(13),hv=new DataView(ihdr.buffer);hv.setUint32(0,W);hv.setUint32(4,H);ihdr[8]=8;ihdr[9]=6;
  // rows go to the compressor in batches of ~1 MB; transparent rows are all zeros
  const batchRows=Math.max(1,Math.floor((1<<20)/rowLen));let batch=new Uint8Array(batchRows*rowLen),inBatch=0;
  const flush=last=>{if(inBatch)d.push(batch.subarray(0,inBatch*rowLen),false);inBatch=0;batch.fill(0);if(last)d.push(new Uint8Array(0),true)};
  const cur=new Uint8Array(stride),prev=new Uint8Array(stride),tmp=[0,1,2,3].map(()=>new Uint8Array(stride));
  const s=x0*4,e=Math.min(stride,(x0+w+1)*4),rowB=w*4;let prevUsed=false;
  for(let y=0;y<H;y++){
    const inside=w>0&&y>=y0&&y<y0+h;
    if(inside||prevUsed){
      if(inside){cur.fill(0,s,e);cur.set(px.subarray((y-y0)*rowB,(y-y0+1)*rowB),s)}else cur.fill(0,s,e);
      filterRow(cur,prev,s,e,batch.subarray(inBatch*rowLen,(inBatch+1)*rowLen),tmp);
      prev.set(cur.subarray(s,e),s);prevUsed=inside;
    }
    if(++inBatch===batchRows)flush(false);
  }
  flush(true);
  if(d.err)throw new Error('PNG compression failed: '+d.msg);
  const idat=d.result,sig=new Uint8Array([137,80,78,71,13,10,26,10]);
  const parts=[sig,chunk('IHDR',ihdr),chunk('IDAT',idat),chunk('IEND',new Uint8Array(0))];
  const out=new Uint8Array(parts.reduce((a,b)=>a+b.length,0));let o=0;for(const p of parts){out.set(p,o);o+=p.length}
  return out;
}
// small picture for the layer panel: area average, longest side 96 px
function thumbPNG(W,H,px,x0,y0,w,h){
  const s=Math.min(1,96/Math.max(W,H)),tw=Math.max(1,Math.round(W*s)),th=Math.max(1,Math.round(H*s));
  const acc=new Float64Array(tw*th*4);
  for(let y=0;y<h;y++){const ty=Math.min(th-1,Math.floor((y0+y)*s)*1);
    for(let x=0;x<w;x++){const i=(y*w+x)*4,a=px[i+3];if(!a)continue;
      const t=(ty*tw+Math.min(tw-1,Math.floor((x0+x)*s)))*4;
      acc[t]+=px[i]*a;acc[t+1]+=px[i+1]*a;acc[t+2]+=px[i+2]*a;acc[t+3]+=a}}
  const out=new Uint8ClampedArray(tw*th*4),k=s*s;
  for(let i=0;i<tw*th;i++){const a=acc[i*4+3];if(!a)continue;
    out[i*4]=acc[i*4]/a;out[i*4+1]=acc[i*4+1]/a;out[i*4+2]=acc[i*4+2]/a;out[i*4+3]=a*k}
  return encodePNG(tw,th,out,0,0,tw,th);
}
// one task -> PNG bytes (also used on the page itself when workers are not allowed)
async function pngTask(m){
  if(m.op==='bitmap'){
    const c=new OffscreenCanvas(m.W,m.H);c.getContext('2d').drawImage(m.bmp,m.x,m.y);m.bmp.close();
    const png=new Uint8Array(await (await c.convertToBlob({type:'image/png'})).arrayBuffer());c.width=c.height=0;return png}
  const px=new Uint8ClampedArray(m.buf);return m.op==='thumb'?thumbPNG(m.W,m.H,px,m.x,m.y,m.w,m.h):encodePNG(m.W,m.H,px,m.x,m.y,m.w,m.h);
}
if(typeof WorkerGlobalScope!=='undefined'&&self instanceof WorkerGlobalScope)self.onmessage=async e=>{const m=e.data;
  try{const png=await pngTask(m);self.postMessage({id:m.id,png:png.buffer},[png.buffer])}
  catch(err){if(m.bmp)m.bmp.close();self.postMessage({id:m.id,error:err&&err.message||String(err)})}
};
