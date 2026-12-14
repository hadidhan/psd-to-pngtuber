// node tests/parse_test.js file.psd  -> prints the layer tree as the page reads it (pixels: trimmed box + first/last pixel)
const fs=require('fs');const {parsePSD}=require('../src/parser.js');
(async()=>{const b=fs.readFileSync(process.argv[2]||'test.psd');const r=await parsePSD(new Blob([b]));
const show=(n,d)=>{for(const c of n.children){const P=c.type==='layer'?c.px:null;
console.log(' '.repeat(d*2)+c.type,JSON.stringify(c.name),c.blend,c.opacity.toFixed(2),'clip',c.clip,'hid',c.hidden,c.type==='layer'?['rect',c.left,c.top,c.w,c.h,'px',P&&[P.x,P.y,P.w,P.h],P&&Array.from(P.buf.slice(0,4)),P&&Array.from(P.buf.slice(-4))]:'');if(c.children)show(c,d+1)}};
console.log(r.W,r.H,r.layerCount);show(r.root,0)})().catch(e=>{console.error(e);process.exit(1)})
