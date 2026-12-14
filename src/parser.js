// folder holding the frames of an animated mouth
const MOUTH_FOLDER=/^\s*(animated\s*mouth|mouth\s*anim(ated|ation)?|mulut\s*anim(asi)?|anim(asi)?\s*mulut)\b/i;
// ===== PSD parser (8-bit RGB/Gray, PSD & PSB) =====
// Runs in a Web Worker (worker_parse.js). The file is read piece by piece: the header and layer records first,
// then only the pixel data of the layers that are used. The merged composite image and the thumbnail in the
// image resources are never read.
// Browsers cannot make a canvas larger than this (Chrome: 16384 x 16384 px area, 32767 px per side)
const MAX_SIDE=32767,MAX_AREA=268435456;
// memory a tab can safely use for one file (bytes): at most 4 GB, or half of the device's memory when the
// browser tells it (navigator.deviceMemory, Chrome/Edge). Above MAX_MEM the page stops with a message, above WARN_MEM it warns.
const DEV_MEM=(typeof navigator!=='undefined'&&navigator.deviceMemory)||8;
const MAX_MEM=Math.min(4,DEV_MEM/2)*2**30,WARN_MEM=MAX_MEM*.6;
async function inflateZlib(u8){
  const ds=new DecompressionStream('deflate');
  const s=new Blob([u8]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(s).arrayBuffer());
}
function unpackBits(src,pos,len,out,outPos,need){
  const end=pos+len;let o=outPos;const stop=outPos+need;
  while(pos<end&&o<stop){
    let n=src[pos++];
    if(n>127)n-=256;
    if(n>=0){const k=Math.min(n+1,stop-o);out.set(src.subarray(pos,pos+k),o);o+=k;pos+=n+1}
    else if(n!==-128){const v=src[pos++],k=Math.min(1-n,stop-o);out.fill(v,o,o+k);o+=k}
  }
}
const MORE={};  // thrown when the piece read so far is too short
const gb=n=>(n/2**30).toFixed(1)+' GB';
// src: Blob/File (or ArrayBuffer). onProgress(done,total) while layer pixels are decoded.
async function parsePSD(src,onProgress){
  if(!(src instanceof Blob))src=new Blob([src]);
  const size=src.size;
  const read=async(a,n)=>new Uint8Array(await src.slice(a,Math.min(size,a+n)).arrayBuffer());
  // reader over a piece of the file that starts at byte `base`; positions (p) are file offsets
  let u8,dv,base=0,p=0;
  const use=(buf,at)=>{u8=buf;dv=new DataView(buf.buffer,buf.byteOffset,buf.byteLength);base=at};
  const chk=n=>{if(p-base+n>u8.length)throw MORE};
  const u16=()=>{chk(2);const v=dv.getUint16(p-base);p+=2;return v},i16=()=>{chk(2);const v=dv.getInt16(p-base);p+=2;return v};
  const u32=()=>{chk(4);const v=dv.getUint32(p-base);p+=4;return v},i32=()=>{chk(4);const v=dv.getInt32(p-base);p+=4;return v};
  const u64=()=>{const hi=u32(),lo=u32();return hi*4294967296+lo};
  const byte=()=>{chk(1);return u8[p++-base]};
  const str=n=>{chk(n);let s='';for(let i=0;i<n;i++)s+=String.fromCharCode(u8[p-base+i]);p+=n;return s};
  use(await read(0,64),0);
  if(size<26||str(4)!=='8BPS')throw new Error('This is not a PSD/PSB file.');
  const ver=u16();const psb=ver===2;p+=6;
  const nCh=u16(),H=u32(),W=u32(),depth=u16(),mode=u16();
  if(depth!==8)throw new Error('This file is '+depth+'-bit. Convert it to 8-bit in Clip Studio Paint first (Edit > Change image resolution / color depth), then save the PSD again.');
  if(mode!==3&&mode!==1)throw new Error('Unsupported color mode. The file must be RGB; if it is CMYK, convert it to RGB first.');
  if(W>MAX_SIDE||H>MAX_SIDE||W*H>MAX_AREA)throw new Error('The canvas is '+W+' × '+H+' px. Browsers cannot hold an image this big (at most 16384 × 16384 px in area, 32767 px per side). In Clip Studio Paint, make a copy with a smaller canvas (Edit > Change image resolution) and open that.');
  // skip colour mode data and image resources (holds the thumbnail): only their lengths are read
  {const n=u32();p+=n}
  use(await read(p,4),p);{const n=u32();p+=n}
  use(await read(p,16),p);
  const lmLen=psb?u64():u32();
  if(!lmLen)throw new Error('This PSD has no layers (it may have been flattened). In Clip Studio Paint, use File > Save duplicate > .psd.');
  const liLen=psb?u64():u32();
  if(!liLen)throw new Error('This PSD has no layers (it may have been flattened). In Clip Studio Paint, use File > Save duplicate > .psd.');
  const recStart=p;
  const LEN8=new Set(['LMsk','Lr16','Lr32','Layr','Mt16','Mt32','Mtrn','Alph','FMsk','lnk2','FEid','FXid','PxSD']);
  // layer records: read a piece of the file, and a bigger one if they do not fit
  let recs,want=1<<20;
  for(;;){
    use(await read(recStart,want),recStart);p=recStart;
    try{
      let count=Math.abs(i16());recs=[];
      for(let i=0;i<count;i++){
        const r={top:i32(),left:i32(),bottom:i32(),right:i32()};
        const nc=u16();r.ch=[];
        for(let c=0;c<nc;c++){r.ch.push({id:i16(),len:psb?u64():u32()})}
        str(4);r.blend=str(4);r.opacity=byte()/255;r.clip=byte()===1;const fl=byte();p++;
        r.hidden=!!(fl&2);
        const exLen=u32(),exEnd=p+exLen;
        const mLen=u32(),mEnd=p+mLen;
        if(mLen>=20){r.mask={top:i32(),left:i32(),bottom:i32(),right:i32(),def:byte(),disabled:!!(byte()&2)};}
        p=mEnd;{const n=u32();p+=n}
        const nl=byte();chk(nl);r.name=new TextDecoder('latin1').decode(u8.subarray(p-base,p-base+nl));
        p+=nl;p+=(4-((1+nl)%4))%4;
        r.section=0;
        while(p+12<=exEnd){
          const sig=str(4);if(sig!=='8BIM'&&sig!=='8B64'){break}
          const key=str(4);const len=(psb&&LEN8.has(key))?u64():u32();const st=p;
          if(key==='luni'){const n=u32();chk(n*2);let s='';for(let k=0;k<n;k++){s+=String.fromCharCode(dv.getUint16(p-base));p+=2}r.name=s.replace(/\u0000+$/,'')}
          else if(key==='lsct'||key==='lsdk'){r.section=u32();if(len>=12){str(4);r.sblend=str(4)}}
          p=st+len;
        }
        p=exEnd;chk(0);recs.push(r);
      }
      break;
    }catch(e){if(e!==MORE)throw e;
      if(recStart+want>=size)throw new Error('The file seems to be cut off or damaged (the layer list ends early). Save the PSD again from Clip Studio Paint.');
      want*=4}
  }
  use(new Uint8Array(0),0);
  // channel data: only note where each channel sits; decode later, for used layers only
  for(const r of recs){
    r.w=r.right-r.left;r.h=r.bottom-r.top;
    for(const c of r.ch){c.st=p;p+=c.len}
  }
  if(p>size)throw new Error('The file seems to be cut off or damaged (layer pixels are missing). Save the PSD again from Clip Studio Paint.');
  // pixels of one layer as RGBA, cut to the canvas and trimmed to its non-transparent pixels: {x,y,w,h,buf} or null.
  // The alpha channel (and mask) is read first to find the box; colour channels are then unpacked only for the
  // rows inside it, so the empty parts of big layers cost almost nothing.
  async function decode(r){
    if(r.w<=0||r.h<=0)return null;
    // part of the layer inside the canvas, in layer coordinates
    const lx0=Math.max(0,-r.left),ly0=Math.max(0,-r.top),lx1=Math.min(r.w,W-r.left),ly1=Math.min(r.h,H-r.top);
    if(lx1<=lx0||ly1<=ly0)return null;
    const a=Math.min(...r.ch.map(c=>c.st)),b=Math.max(...r.ch.map(c=>c.st+c.len));
    const buf=r.ch.length?await read(a,b-a):new Uint8Array(0);
    const ch={};
    for(const c of r.ch){
      let w=r.w,h=r.h;
      if(c.id===-2&&r.mask){w=r.mask.right-r.mask.left;h=r.mask.bottom-r.mask.top}
      if(c.len<2||w<=0||h<=0||c.id<-2)continue;
      const q=c.st-a,comp=(buf[q]<<8)|buf[q+1];const C={w,h,comp,q:q+2,end:q+c.len};
      if(comp===1){const n=psb?4:2,cdv=new DataView(buf.buffer,buf.byteOffset+C.q,n*h);
        C.row=new Float64Array(h+1);C.row[0]=C.q+n*h;for(let y=0;y<h;y++)C.row[y+1]=C.row[y]+(psb?cdv.getUint32(y*4):cdv.getUint16(y*2))}
      ch[c.id]=C;
    }
    // rows y0..y1 (full width) of a channel
    const rows=async(C,y0,y1)=>{const w=C.w,out=new Uint8Array((y1-y0)*w);
      if(C.comp===0)out.set(buf.subarray(Math.min(C.end,C.q+y0*w),Math.min(C.end,C.q+y1*w)));
      else if(C.comp===1){for(let y=y0;y<y1;y++)unpackBits(buf,C.row[y],C.row[y+1]-C.row[y],out,(y-y0)*w,w)}
      else{if(!C.full){const full=new Uint8Array(w*C.h),raw=await inflateZlib(buf.subarray(C.q,C.end));full.set(raw.subarray(0,w*C.h));
          if(C.comp===3){for(let y=0;y<C.h;y++){let o=y*w;for(let x=1;x<w;x++)full[o+x]=(full[o+x]+full[o+x-1])&255}}C.full=full}
        out.set(C.full.subarray(y0*w,y1*w))}
      return out};
    const vw=lx1-lx0,vh=ly1-ly0,AC=ch[-1],m=r.mask,MC=ch[-2],masked=!!(m&&MC&&!m.disabled);
    let x0=vw,y0=vh,x1=-1,y1=-1,alpha,ay0=0;  // alpha holds rows ay0.. of the visible area (vw wide)
    if(AC&&AC.comp===1&&!masked){
      // box straight from the packed alpha rows: runs of zeros are skipped without unpacking them
      for(let y=0;y<vh;y++){const ly=y+ly0;let p=AC.row[ly],end=AC.row[ly+1],i=0,s=-1,e=-1;
        while(p<end&&i<lx1){let n=buf[p++];if(n>127)n-=256;
          if(n>=0){for(let k=0;k<=n;k++,i++){if(buf[p+k]&&i>=lx0&&i<lx1){if(s<0)s=i;e=i}}p+=n+1}
          else if(n!==-128){const v=buf[p++],c=1-n;if(v){const a0=Math.max(i,lx0),a1=Math.min(i+c,lx1)-1;if(a1>=a0){if(s<0)s=a0;e=a1}}i+=c}}
        if(s<0)continue;s-=lx0;e-=lx0;if(s<x0)x0=s;if(e>x1)x1=e;if(y<y0)y0=y;y1=y}
      if(x1>=0){const A=await rows(AC,ly0+y0,ly0+y1+1);alpha=new Uint8ClampedArray(vw*(y1-y0+1));ay0=y0;
        for(let y=0;y<=y1-y0;y++)alpha.set(A.subarray(y*r.w+lx0,y*r.w+lx1),y*vw)}
    }else{
      // alpha of the visible area, mask applied (same rounding as before: Uint8ClampedArray)
      alpha=new Uint8ClampedArray(vw*vh);
      if(AC){const A=await rows(AC,ly0,ly1);for(let y=0;y<vh;y++)alpha.set(A.subarray(y*r.w+lx0,y*r.w+lx1),y*vw)}else alpha.fill(255);
      if(masked){const M=await rows(MC,0,MC.h),mw=m.right-m.left;
        for(let y=0;y<vh;y++){const gy=y+ly0+r.top;for(let x=0;x<vw;x++){const gx=x+lx0+r.left;
          let v=m.def;if(gx>=m.left&&gx<m.right&&gy>=m.top&&gy<m.bottom)v=M[(gy-m.top)*mw+(gx-m.left)];
          const o=y*vw+x;alpha[o]=alpha[o]*v/255}}}
      // box of pixels that are not fully transparent (transparent pixels change nothing when drawn)
      for(let y=0;y<vh;y++){const row=y*vw;let s=-1;
        for(let x=0;x<vw;x++)if(alpha[row+x]){s=x;break}
        if(s<0)continue;let e=s;
        for(let x=vw-1;x>Math.max(s,x1);x--)if(alpha[row+x]){e=x;break}
        if(s<x0)x0=s;if(e>x1)x1=e;if(y<y0)y0=y;y1=y}
    }
    if(x1<0)return null;
    const w=x1-x0+1,h=y1-y0+1,out=new Uint8ClampedArray(w*h*4);
    // colour channels, only rows inside the box (gray: one channel for R, G and B)
    const by0=ly0+y0,by1=ly0+y1+1,cx=lx0+x0;
    const get=async id=>ch[id]?await rows(ch[id],by0,by1):null;
    const R=await get(0),G=mode===1?R:await get(1),B=mode===1?R:await get(2);
    const Z=new Uint8Array(1),rr=R||Z,gg=G||Z,bb=B||Z,sr=R?1:0,sg=G?1:0,sb=B?1:0;
    if(LE){const o32=new Uint32Array(out.buffer);
      for(let y=0;y<h;y++){const src=y*r.w+cx,ar=(y+y0-ay0)*vw+x0,o=y*w;
        if(R&&G&&B)for(let x=0;x<w;x++)o32[o+x]=R[src+x]|G[src+x]<<8|B[src+x]<<16|alpha[ar+x]<<24;
        else for(let x=0;x<w;x++)o32[o+x]=(rr[(src+x)*sr]|gg[(src+x)*sg]<<8|bb[(src+x)*sb]<<16|alpha[ar+x]<<24)>>>0}}
    else for(let y=0;y<h;y++){const src=y*r.w+cx,ar=(y+y0-ay0)*vw+x0;
      for(let x=0;x<w;x++){const o=(y*w+x)*4;out[o]=rr[(src+x)*sr];out[o+1]=gg[(src+x)*sg];out[o+2]=bb[(src+x)*sb];out[o+3]=alpha[ar+x]}}
    return {x:r.left+cx,y:r.top+by0,w,h,buf:out};
  }
  // build tree (records are bottom -> top)
  const root={type:'group',name:'root',children:[],opacity:1,blend:'norm',hidden:false};
  const stack=[root];
  for(const r of recs){
    const cur=stack[stack.length-1];
    if(r.section===3){const g={type:'group',children:[]};cur.children.push(g);stack.push(g)}
    else if(r.section===1||r.section===2){
      const g=stack.length>1?stack.pop():{type:'group',children:[]};
      if(stack.length===0)stack.push(root);
      Object.assign(g,{name:r.name,opacity:r.opacity,blend:r.sblend||r.blend,hidden:r.hidden,clip:r.clip});
      if(!stack[stack.length-1].children.includes(g))stack[stack.length-1].children.push(g);
    } else {
      // left/top/w/h: the layer's bounds as saved (used for names, grouping and empty-layer checks);
      // px: its pixels {x,y,w,h,buf}, cut to the canvas and trimmed (null when nothing is visible)
      cur.children.push({type:'layer',name:r.name,opacity:r.opacity,blend:r.blend,hidden:r.hidden,clip:r.clip,
        left:r.left,top:r.top,w:r.w,h:r.h,px:null,rec:r});
    }
  }
  // drop hidden layers/folders (and everything inside a hidden folder) before decoding
  let visible=0,skipped=0;
  // the "Animated mouth" folder keeps its hidden layers: usually only one mouth shape is shown in the PSD
  const keepAll=g=>{for(const c of g.children){if(c.type==='group')keepAll(c);else visible++}};
  const prune=g=>{const keep=[];let baseGone=false;
    for(const c of g.children){
      if(c.type==='group'&&MOUTH_FOLDER.test(c.name)){keepAll(c);keep.push(c);baseGone=false;continue}
      if(c.clip&&baseGone){skipped++;continue}   // clipped onto a hidden base: hidden too
      if(!c.clip)baseGone=!!c.hidden;
      if(c.hidden){skipped++;continue}
      if(c.type==='group')prune(c);else visible++;
      keep.push(c)}
    g.children=keep};
  prune(root);
  const todo=[];const walk=g=>{for(const c of g.children){if(c.type==='group')walk(c);else todo.push(c)}};walk(root);
  // memory check before any pixels are decoded: layer pixels (inside the canvas, 4 bytes each) + working canvases
  let est=W*H*4*3;
  for(const L of todo){const w=Math.min(W,L.left+L.w)-Math.max(0,L.left),h=Math.min(H,L.top+L.h)-Math.max(0,L.top);if(w>0&&h>0)est+=w*h*4}
  if(est>MAX_MEM)throw new Error('This PSD needs about '+gb(est)+' of memory ('+todo.length+' layers on a '+W+' × '+H+' px canvas), more than a browser tab can safely use. Hide or delete layers you do not need, merge finished parts, or make a copy with a smaller canvas (Edit > Change image resolution), then try again.');
  let done=0;
  for(const L of todo){L.px=await decode(L.rec);delete L.rec;if(onProgress)onProgress(++done,todo.length)}
  return {W,H,root,layerCount:visible,skipped,memWarn:est>WARN_MEM?gb(est):null};
}
const LE=new Uint8Array(new Uint32Array([1]).buffer)[0]===1;  // little-endian (all common devices)
if(typeof module!=='undefined')module.exports={parsePSD};
