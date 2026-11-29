const fs=require('fs');const {parsePSD,layerRGBA}=require('../src/parser.js');
(async()=>{const b=fs.readFileSync(process.argv[2]||'test.psd');const r=await parsePSD(b.buffer.slice(b.byteOffset,b.byteOffset+b.length));
const show=(n,d)=>{for(const c of n.children){const px=c.type==='layer'?layerRGBA(c):null;
console.log(' '.repeat(d*2)+c.type,JSON.stringify(c.name),c.blend,c.opacity.toFixed(2),'clip',c.clip,'hid',c.hidden,c.type==='layer'?[c.left,c.top,c.w,c.h, px&&Array.from(px.slice(0,4)), px&&Array.from(px.slice(-4))]:'');if(c.children)show(c,d+1)}};
console.log(r.W,r.H,r.layerCount);show(r.root,0)})().catch(e=>console.error(e))
