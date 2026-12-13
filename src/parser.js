// folder holding the frames of an animated mouth
const MOUTH_FOLDER=/^\s*(animated\s*mouth|mouth\s*anim(ated|ation)?|mulut\s*anim(asi)?|anim(asi)?\s*mulut)\b/i;
// ===== PSD parser (8-bit RGB/Gray, PSD & PSB) =====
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
    if(n>=0){for(let i=0;i<=n&&o<stop;i++)out[o++]=src[pos++];}
    else if(n!==-128){const v=src[pos++];for(let i=0;i<1-n&&o<stop;i++)out[o++]=v;}
  }
}
async function parsePSD(buf){
  const dv=new DataView(buf),u8=new Uint8Array(buf);let p=0;
  const u16=()=>{const v=dv.getUint16(p);p+=2;return v},i16=()=>{const v=dv.getInt16(p);p+=2;return v};
  const u32=()=>{const v=dv.getUint32(p);p+=4;return v},i32=()=>{const v=dv.getInt32(p);p+=4;return v};
  const u64=()=>{const hi=u32(),lo=u32();return hi*4294967296+lo};
  const str=n=>{let s='';for(let i=0;i<n;i++)s+=String.fromCharCode(u8[p+i]);p+=n;return s};
  if(str(4)!=='8BPS')throw new Error('This is not a PSD/PSB file.');
  const ver=u16();const psb=ver===2;p+=6;
  const nCh=u16(),H=u32(),W=u32(),depth=u16(),mode=u16();
  if(depth!==8)throw new Error('This file is '+depth+'-bit. Convert it to 8-bit in Clip Studio Paint first (Edit > Change image resolution / color depth), then save the PSD again.');
  if(mode!==3&&mode!==1)throw new Error('Unsupported color mode. The file must be RGB; if it is CMYK, convert it to RGB first.');
  {const n=u32();p+=n}
  {const n=u32();p+=n}
  const lmLen=psb?u64():u32();
  if(!lmLen)throw new Error('This PSD has no layers (it may have been flattened). In Clip Studio Paint, use File > Save duplicate > .psd.');
  const liLen=psb?u64():u32();const liEnd=p+liLen;
  let count=Math.abs(i16());
  const LEN8=new Set(['LMsk','Lr16','Lr32','Layr','Mt16','Mt32','Mtrn','Alph','FMsk','lnk2','FEid','FXid','PxSD']);
  const recs=[];
  for(let i=0;i<count;i++){
    const r={top:i32(),left:i32(),bottom:i32(),right:i32()};
    const nc=u16();r.ch=[];
    for(let c=0;c<nc;c++){r.ch.push({id:i16(),len:psb?u64():u32()})}
    str(4);r.blend=str(4);r.opacity=u8[p++]/255;r.clip=u8[p++]===1;const fl=u8[p++];p++;
    r.hidden=!!(fl&2);
    const exLen=u32(),exEnd=p+exLen;
    const mLen=u32(),mEnd=p+mLen;
    if(mLen>=20){r.mask={top:i32(),left:i32(),bottom:i32(),right:i32(),def:u8[p],disabled:!!(u8[p+1]&2)};}
    p=mEnd;{const n=u32();p+=n}
    const nl=u8[p];r.name=new TextDecoder('latin1').decode(u8.subarray(p+1,p+1+nl));
    p+=1+nl;p+=(4-((1+nl)%4))%4;
    r.section=0;
    while(p+12<=exEnd){
      const sig=str(4);if(sig!=='8BIM'&&sig!=='8B64'){break}
      const key=str(4);const len=(psb&&LEN8.has(key))?u64():u32();const st=p;
      if(key==='luni'){const n=u32();let s='';for(let k=0;k<n;k++){s+=String.fromCharCode(dv.getUint16(p));p+=2}r.name=s.replace(/\u0000+$/,'')}
      else if(key==='lsct'||key==='lsdk'){r.section=u32();if(len>=12){str(4);r.sblend=str(4)}}
      p=st+len;
    }
    p=exEnd;recs.push(r);
  }
  // channel data: only note where each channel sits; decode later, for visible layers only
  for(const r of recs){
    r.w=r.right-r.left;r.h=r.bottom-r.top;r.data={};
    for(const c of r.ch){c.st=p;p+=c.len}
  }
  async function decode(r){
    for(const c of r.ch){
      let w=r.w,h=r.h;
      if(c.id===-2&&r.mask){w=r.mask.right-r.mask.left;h=r.mask.bottom-r.mask.top}
      if(c.len<2||w<=0||h<=0||c.id<-2)continue;
      p=c.st;const end=c.st+c.len;
      const comp=u16();const out=new Uint8Array(w*h);
      if(comp===0){out.set(u8.subarray(p,p+w*h))}
      else if(comp===1){
        const counts=[];for(let y=0;y<h;y++)counts.push(psb?u32():u16());
        for(let y=0;y<h;y++){unpackBits(u8,p,counts[y],out,y*w,w);p+=counts[y]}
      } else {
        const raw=await inflateZlib(u8.subarray(p,end));out.set(raw.subarray(0,w*h));
        if(comp===3){for(let y=0;y<h;y++){let o=y*w;for(let x=1;x<w;x++)out[o+x]=(out[o+x]+out[o+x-1])&255}}
      }
      r.data[c.id]=out;
    }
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
      cur.children.push({type:'layer',name:r.name,opacity:r.opacity,blend:r.blend,hidden:r.hidden,clip:r.clip,
        left:r.left,top:r.top,w:r.w,h:r.h,data:r.data,mask:r.mask,gray:mode===1,rec:r});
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
  for(const L of todo){await decode(L.rec);delete L.rec}
  return {W,H,root,layerCount:visible,skipped};
}
// Build RGBA pixels for a layer (in its own rect)
function layerRGBA(L){
  const n=L.w*L.h;if(n<=0)return null;
  const out=new Uint8ClampedArray(n*4);
  const R=L.data[0],G=L.gray?L.data[0]:L.data[1],B=L.gray?L.data[0]:L.data[2],A=L.data[-1];
  for(let i=0;i<n;i++){const o=i*4;out[o]=R?R[i]:0;out[o+1]=G?G[i]:0;out[o+2]=B?B[i]:0;out[o+3]=A?A[i]:255}
  const m=L.mask,M=L.data[-2];
  if(m&&M&&!m.disabled){
    const mw=m.right-m.left;
    for(let y=0;y<L.h;y++){const gy=y+L.top;for(let x=0;x<L.w;x++){const gx=x+L.left;
      let v=m.def;if(gx>=m.left&&gx<m.right&&gy>=m.top&&gy<m.bottom)v=M[(gy-m.top)*mw+(gx-m.left)];
      const o=(y*L.w+x)*4+3;out[o]=out[o]*v/255}}
  }
  return out;
}
if(typeof module!=='undefined')module.exports={parsePSD,layerRGBA};
