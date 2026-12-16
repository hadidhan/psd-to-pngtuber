// ===== Compositing =====
const BLEND={'norm':'source-over','pass':'source-over','mul ':'multiply','scrn':'screen','over':'overlay','dark':'darken','lite':'lighten','div ':'color-dodge','idiv':'color-burn','hLit':'hard-light','sLit':'soft-light','diff':'difference','smud':'exclusion','hue ':'hue','sat ':'saturation','colr':'color','lum ':'luminosity','lddg':'lighter'};
const warned=new Set();
function op(b){if(!BLEND[b]&&!warned.has(b)){warned.add(b);note('Blending mode "'+b.trim()+'" is not supported and was treated as Normal. Check the parts that use it.')}return BLEND[b]||'source-over'}
let W=0,H=0;
// Parts are drawn on a canvas the size of their own box (BW x BH at OX,OY in the document), not the whole canvas.
let OX=0,OY=0,BW=1,BH=1;
function cnv(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;
  if(!c.getContext('2d'))throw new Error('The browser ran out of memory for a '+w+' × '+h+' px picture. Close other tabs, or hide layers you do not need, then try again.');return c}
function mk(){return cnv(BW,BH)}
function free(c){c.width=0;c.height=0}
// box of the pixels a node draws (hidden children skipped, like drawList)
function pxBox(n){if(n.type==='layer')return n.px?[n.px.x,n.px.y,n.px.x+n.px.w,n.px.y+n.px.h]:null;
  let b=null;for(const c of n.children){if(c.hidden)continue;const x=pxBox(c);if(!x)continue;b=b?[Math.min(b[0],x[0]),Math.min(b[1],x[1]),Math.max(b[2],x[2]),Math.max(b[3],x[3])]:x}return b}
// working area for drawing these nodes: the union of their pixel boxes, inside the document
function setArea(nodes){let b=null;for(const n of nodes){const x=pxBox(n);if(!x)continue;b=b?[Math.min(b[0],x[0]),Math.min(b[1],x[1]),Math.max(b[2],x[2]),Math.max(b[3],x[3])]:x}
  if(b){b=[Math.max(0,b[0]),Math.max(0,b[1]),Math.min(W,b[2]),Math.min(H,b[3])]}
  if(!b||b[2]<=b[0]||b[3]<=b[1])b=[0,0,1,1];[OX,OY,BW,BH]=[b[0],b[1],b[2]-b[0],b[3]-b[1]]}
// one full-size canvas, reused: the anchor grid (partGeo) is read from the part placed on the whole canvas, as before
let FULL=null,fullDirty=null;
function onFull(cv,ox,oy){if(!FULL)FULL=cnv(W,H);const x=FULL.getContext('2d');
  if(fullDirty)x.clearRect(...fullDirty);x.drawImage(cv,ox,oy);fullDirty=[ox,oy,cv.width,cv.height];return FULL}
function freeFull(){if(FULL)free(FULL);FULL=null;fullDirty=null}
// high-quality downscale: halve step by step, then draw to the exact size
function shrink(src,tw,th){let c=src,w=src.width,h=src.height;
  while(w/2>=tw&&h/2>=th){const n=document.createElement('canvas');n.width=Math.round(w/2);n.height=Math.round(h/2);
    const x=n.getContext('2d');x.imageSmoothingQuality='high';x.drawImage(c,0,0,n.width,n.height);if(c!==src)free(c);c=n;w=n.width;h=n.height}
  const o=document.createElement('canvas');o.width=tw;o.height=th;const x=o.getContext('2d');x.imageSmoothingQuality='high';x.drawImage(c,0,0,tw,th);if(c!==src)free(c);return o}
// layer pixels (decoded and trimmed in the worker) stay as plain RGBA; a canvas is made only while the part
// that uses the layer is drawn (dropLayerCanvases), so each layer is held once in memory, not twice
const madeCv=[];
function layerCanvas(L){
  if(!L._cv){const P=L.px;if(!P||!P.buf)return null;const c=cnv(P.w,P.h);
    c.getContext('2d').putImageData(new ImageData(P.buf,P.w,P.h),0,0);L._cv=c;madeCv.push(L)}
  return L._cv;
}
function dropLayerCanvases(){for(const L of madeCv)if(L._cv){free(L._cv);L._cv=null}madeCv.length=0}
// draw node content (ignoring its own opacity/blend) onto ctx at full canvas
function drawContent(n,ctx){
  if(n.type==='layer'){const c=layerCanvas(n);if(c)ctx.drawImage(c,n.px.x-OX,n.px.y-OY)}
  else drawList(n.children,ctx);
}
function drawList(list,ctx,forceFirst){
  for(let i=0;i<list.length;i++){
    const n=list[i];if(n.clip&&i>0)continue;
    const clips=[];for(let j=i+1;j<list.length&&list[j].clip;j++)clips.push(list[j]);
    if(n.hidden&&!(forceFirst&&i===0))continue;
    drawNode(n,clips.filter(c=>!c.hidden),ctx);
  }
}
function drawNode(n,clips,ctx){
  if(n.type==='layer'&&!clips.length){
    const c=layerCanvas(n);if(!c)return;
    ctx.save();ctx.globalAlpha=n.opacity;ctx.globalCompositeOperation=op(n.blend);ctx.drawImage(c,n.px.x-OX,n.px.y-OY);ctx.restore();return;
  }
  // work only on the node's own pixel box (inside the current area): every blend mode used here leaves the
  // canvas unchanged where the source is transparent, so the result is the same as on the whole area
  const nb=clipTo(pxBox(n));if(!nb)return;
  const S=[OX,OY,BW,BH];[OX,OY,BW,BH]=nb;
  const T=mk(),t=T.getContext('2d');drawContent(n,t);
  if(clips.length){
    const base=mk();base.getContext('2d').drawImage(T,0,0);
    for(const c of clips){
      // each clipping layer only on its own pixel box (inside the base's area)
      const cb=clipTo(pxBox(c));if(!cb)continue;
      const S2=[OX,OY,BW,BH];[OX,OY,BW,BH]=cb;
      const C=mk(),cx=C.getContext('2d');drawContent(c,cx);
      cx.globalCompositeOperation='destination-in';cx.drawImage(base,S2[0]-cb[0],S2[1]-cb[1]);
      [OX,OY,BW,BH]=S2;
      t.save();t.globalAlpha=c.opacity;const o=op(c.blend);t.globalCompositeOperation=o==='source-over'?'source-atop':o;t.drawImage(C,cb[0]-OX,cb[1]-OY);t.restore();free(C);
    }
    free(base);
  }
  [OX,OY,BW,BH]=S;
  ctx.save();ctx.globalAlpha=n.opacity;ctx.globalCompositeOperation=op(n.blend);ctx.drawImage(T,nb[0]-OX,nb[1]-OY);ctx.restore();free(T);
}
// box b ([x0,y0,x1,y1]) cut to the current area -> [x,y,w,h], or null when nothing is left
function clipTo(b){if(!b)return null;const x0=Math.max(b[0],OX),y0=Math.max(b[1],OY),x1=Math.min(b[2],OX+BW),y1=Math.min(b[3],OY+BH);
  return x1>x0&&y1>y0?[x0,y0,x1-x0,y1-y0]:null}
// ===== Parts =====
function hasGroup(g){return g.children.some(c=>c.type==='group')}
// base layer of a folder: "base", the folder's own name, or "<folder> base" / "base <folder>" (also after translation: "Kepala base" in "Head")
const isBaseName=(n,folder)=>{const norm=x=>String(x).trim().toLowerCase().replace(/[_\-]+/g,' ').replace(/\s+/g,' ');
  const a=[norm(n),norm(translateName(n))],f=[norm(folder),norm(translateName(folder))];
  return a.some(x=>x==='base'||f.some(y=>x===y||x===y+' base'||x==='base '+y))};
// a folder is a joint when it holds subfolders or a base layer (named "base" or like the folder)
const isJoint=g=>g.type==='group'&&(hasGroup(g)||g.children.some(c=>!c.hidden&&isBaseName(c.name,g.name)));
// Remix eye folder: holds a sclera layer. Its layers stay separate (sclera clips the pupil/iris).
const EYE_ROLE={sclera:/(sclera|eye ?white|white of|putih ?mata)/i,pupil:/(pupil|iris|irish|bola ?mata|eyeball)/i,lash:/(lash|bulu ?mata)/i};
function eyeRole(n){const t=n+' '+translateName(n);for(const [k,rx] of Object.entries(EYE_ROLE))if(rx.test(t))return k;return 'other'}
const hasEye=g=>g.type==='group'&&g.children.some(c=>!c.hidden&&(isEyeFolder(c)||hasEye(c)));
const isEyeFolder=g=>g.type==='group'&&g.children.some(c=>!c.hidden&&eyeRole(c.name)==='sclera');
// ---- leaf folders: one part (lineart + colour + shading) or several parts (Tail Left + Tail Right)? ----
const STEP=/^\s*(line ?art|lines?|outline|colou?rs?|warna|base ?colou?r|flats?|shad(e|ing|ow)s?|bayangan|bayang|arsiran|highlights?|hl|light(ing)?|cahaya|glow|render|sketch|sketsa|textures?|tekstur|(layer|lapisan|レイヤー|folder|フォルダー|group|grup)\s*\d*|\d+)(\s*(copy|salin|\d+))*\s*$/i;
const isStep=n=>STEP.test(n)||STEP.test(translateName(n));
function nodeBox(n){if(n.type==='layer')return n.w*n.h>0?[n.left,n.top,n.left+n.w,n.top+n.h]:null;
  let b=null;for(const c of n.children){if(c.hidden)continue;const x=nodeBox(c);if(!x)continue;b=b?[Math.min(b[0],x[0]),Math.min(b[1],x[1]),Math.max(b[2],x[2]),Math.max(b[3],x[3])]:x}return b}
function units(g){const L=g.children,out=[];for(let i=0;i<L.length;i++){const c=L[i];if(c.clip&&i>0)continue;
  const u=[c];for(let j=i+1;j<L.length&&L[j].clip;j++)u.push(L[j]);if(!c.hidden)out.push(u)}return out}
function shouldSplit(g){
  if(/\[merge\]/i.test(g.name))return false;if(/\[split\]/i.test(g.name))return true;
  const us=units(g);
  return us.filter(u=>!isStep(u[0].name)).length>=2||clusters(us).length>=2;
}
// unnamed layers ("Layer 1", "Layer 2"…): layers that overlap belong together, separate shapes are separate parts
function clusters(us){
  const bx=us.map(u=>nodeBox(u[0])),par=us.map((_,i)=>i),f=i=>par[i]===i?i:(par[i]=f(par[i]));
  for(let i=0;i<us.length;i++)for(let j=i+1;j<us.length;j++){const a=bx[i],b=bx[j];if(!a||!b)continue;
    const o=Math.max(0,Math.min(a[2],b[2])-Math.max(a[0],b[0]))*Math.max(0,Math.min(a[3],b[3])-Math.max(a[1],b[1]));
    const m=Math.min((a[2]-a[0])*(a[3]-a[1]),(b[2]-b[0])*(b[3]-b[1]));if(o>m*.2)par[f(i)]=f(j)}
  const g=new Map();us.forEach((u,i)=>{const r=f(i);if(!g.has(r))g.set(r,[]);g.get(r).push(u)});return [...g.values()];
}
// named units become parts; drawing-step units (lineart, colour…) join the named unit they overlap most
function splitFolder(g){
  const us=units(g),order0=new Map(us.map((u,i)=>[u,i]));
  if(us.filter(u=>!isStep(u[0].name)).length<2)  // all unnamed: one part per overlapping cluster
    return clusters(us).map((cl,k)=>{cl.sort((a,b)=>order0.get(a)-order0.get(b));return {type:'group',name:g.name+' '+(k+1),children:cl.flat(),opacity:1,blend:'pass',hidden:false,_first:order0.get(cl[0])}}).sort((a,b)=>a._first-b._first);
  const named=us.filter(u=>!isStep(u[0].name)),groups=new Map(named.map(u=>[u,[u]]));
  const ov=(a,b)=>a&&b?Math.max(0,Math.min(a[2],b[2])-Math.max(a[0],b[0]))*Math.max(0,Math.min(a[3],b[3])-Math.max(a[1],b[1])):0;
  for(const u of us){if(!isStep(u[0].name))continue;const bx=nodeBox(u[0]);let best=null,bv=0;
    for(const n of named){const v=ov(bx,nodeBox(n[0]));if(v>bv){bv=v;best=n}}
    if(best)groups.get(best).push(u);else groups.set(u,[u])}
  const order=new Map(us.map((u,i)=>[u,i]));
  return [...groups.entries()].map(([lead,list])=>{list.sort((a,b)=>order.get(a)-order.get(b));
    return {type:'group',name:lead[0].name,children:list.flat(),opacity:1,blend:'pass',hidden:false,_first:order.get(list[0])}}).sort((a,b)=>a._first-b._first);
}
function collect(root,mode){
  const remix=true;
  const clipSep=$('#clipsep').checked;
  const parts=[];let jid=0,fid=0;
  const walk=(list,path,joints)=>{
    for(let i=0;i<list.length;i++){
      const n=list[i];if(n.clip&&i>0)continue;
      const clips=[];for(let j=i+1;j<list.length&&list[j].clip;j++)clips.push(list[j]);
      if(n.type==='group'&&MOUTH_FOLDER.test(n.name)){
        // every layer (or folder) in it is one mouth shape; layers clipped onto it stay with it; hidden ones count too
        const sh=[];const L=n.children;for(let a=0;a<L.length;a++){if(L[a].clip&&a>0)continue;const u=[L[a]];for(let b=a+1;b<L.length&&L[b].clip;b++)u.push(L[b]);sh.push(u)}
        parts.push({node:n,clips:[],name:n.name,path,joints,anim:sh.reverse()});continue}
      if(n.hidden)continue;
      if(remix&&isEyeFolder(n)){
        const F={id:'F'+(++fid),name:n.name};const L=n.children;
        for(let a=0;a<L.length;a++){const c=L[a];if(c.clip&&a>0)continue;
          const cl=[];for(let b=a+1;b<L.length&&L[b].clip;b++)cl.push(L[b]);
          if(c.hidden||(c.type==='layer'&&c.w*c.h<=0))continue;
          const role=eyeRole(c.name);
          // layers clipped onto the sclera become their own parts (the pupil/iris), everything else merges as usual
          if(role==='sclera'){parts.push({node:c,clips:[],name:c.name,path:path.concat(n.name),joints,eyeFolder:F,eyeRole:'sclera'});
            for(const x of cl)if(!x.hidden)parts.push({node:x,clips:[],name:x.name,path:path.concat(n.name),joints,eyeFolder:F,eyeRole:eyeRole(x.name)==='other'?'pupil':eyeRole(x.name),onSclera:true})}
          else parts.push({node:c,clips:cl,name:c.name,path:path.concat(n.name),joints,eyeFolder:F,eyeRole:role})}
        continue}
      if(mode==='rig'&&n.type==='group'){walk(n.children,path.concat(n.name),joints.concat({id:++jid,name:n.name}));continue}
      const deeper=n.type==='group'&&(mode==='layer'||(mode==='deep'&&hasGroup(n))||(remix&&hasEye(n)));
      if(deeper){walk(n.children,path.concat(n.name),joints);continue}
      if(n.type==='group'&&!n.children.length)continue;
      if(n.type==='layer'&&n.w*n.h<=0)continue;
      if(mode==='deep'&&n.type==='group'&&!hasGroup(n)&&shouldSplit(n)){
        for(const u of splitFolder(n))parts.push({node:u,clips:[],name:u.name,path:path.concat(n.name.replace(/\s*\[(split|merge)\]\s*/ig,' ').trim()),joints,isBase:false});
        continue}
      const J=joints[joints.length-1];
      const vis=clips.filter(c=>!c.hidden);
      const isScl=eyeRole(n.name)==='sclera',pup=vis.filter(c=>isScl||eyeRole(c.name)==='pupil');
      if(pup.length&&!clipSep){
        // iris/pupil clipped in CSP: its own part, clipped by the sclera in the app; other clipping layers still drawn in
        const base={node:n,clips:vis.filter(c=>!pup.includes(c)),name:n.name,path,joints,isBase:!!J&&isBaseName(n.name,J.name)};parts.push(base);
        for(const c of pup)parts.push({node:c,clips:[],name:c.name,path,joints,clipOf:base,eyeRole:'pupil'});
        if(isScl)base.eyeRole='sclera';
      } else if(mode==='rig'&&clipSep&&vis.length){
        // clipping layers as their own parts: children of the layer they clip, which clips them in the app
        const base={node:n,clips:[],name:n.name,path,joints,isBase:!!J&&isBaseName(n.name,J.name)};parts.push(base);
        for(const c of vis)parts.push({node:c,clips:[],name:c.name,path,joints,clipOf:base});
      } else parts.push({node:n,clips,name:n.name,path,joints,isBase:!!J&&isBaseName(n.name,J.name),nclip:vis.length});
    }
  };
  walk(root.children,[],[]);
  return parts;
}
const RX={
  mouth:/(mouth|mulut|bibir|\blips?\b|口)/i, eye:/(\beyes?\b|eye|mata|目|lash|sclera|iris|pupil)/i, brow:/(brow|alis)/i,
  open:/(open|buka|terbuka|melek|mangap|nganga|開)/i,
  closed:/(clos|shut|tutup|tertutup|merem|pejam|mingkem|閉)/i,
  talk:/(bicara|ngomong|talk|speak|\[t\])/i, idle:/(\bdiam\b|\bidle\b|\[i\])/i,
  blink:/(blink|kedip|merem|pejam|\[b\])/i, awake:/(melek|\[o\])/i};
function guess(name){
  const n=name.toLowerCase();let talk=0,blink=0;
  const isMouth=RX.mouth.test(n),isEye=RX.eye.test(n)&&!RX.brow.test(n);
  if(RX.talk.test(n)||(isMouth&&RX.open.test(n)))talk=2;
  else if(RX.idle.test(n)||(isMouth&&RX.closed.test(n)))talk=1;
  if(RX.blink.test(n)||(isEye&&RX.closed.test(n)))blink=2;
  else if(RX.awake.test(n)||(isEye&&RX.open.test(n)))blink=1;
  return {talk,blink,isMouth,isEye};
}
// If only one side of a pair was recognised, give the other mouth/eye parts the opposite state.
function pairUp(rows){
  const fix=(key,flag)=>{
    const set=rows.filter(r=>r[key]),has1=set.some(r=>r[key]===1),has2=set.some(r=>r[key]===2);
    if(has1===has2)return;
    for(const r of rows)if(!r[key]&&r[flag]&&r.on){r[key]=has1?2:1;r.auto=true}
  };
  fix('talk','isMouth');fix('blink','isEye');
}
// ===== ZIP (store) =====
const CRC=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0}return t})();
function crc32(u){let c=0xFFFFFFFF;for(let i=0;i<u.length;i++)c=CRC[(c^u[i])&255]^(c>>>8);return (c^0xFFFFFFFF)>>>0}
function zip(files){
  const enc=new TextEncoder(),chunks=[],cen=[];let off=0;
  for(const f of files){
    const nm=enc.encode(f.name),d=f.data,crc=crc32(d);
    const h=new DataView(new ArrayBuffer(30));
    h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(6,0x0800,true);h.setUint32(14,crc,true);h.setUint32(18,d.length,true);h.setUint32(22,d.length,true);h.setUint16(26,nm.length,true);
    chunks.push(h.buffer,nm,d);
    const c=new DataView(new ArrayBuffer(46));
    c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,0x0800,true);c.setUint32(16,crc,true);c.setUint32(20,d.length,true);c.setUint32(24,d.length,true);c.setUint16(28,nm.length,true);c.setUint32(42,off,true);
    cen.push(c.buffer,nm);off+=30+nm.length+d.length;
  }
  const cs=cen.reduce((a,b)=>a+b.byteLength,0);
  const e=new DataView(new ArrayBuffer(22));e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);e.setUint32(12,cs,true);e.setUint32(16,off,true);
  return new Blob([...chunks,...cen,e.buffer],{type:'application/zip'});
}
// ===== .save (PNGTuber Plus 1.4.x) =====
function b64(u8){let s='';for(let i=0;i<u8.length;i+=0x8000)s+=String.fromCharCode.apply(null,u8.subarray(i,i+0x8000));return btoa(s)}
function makeSave(rows,model){
  const sc=+$('#size').value||1,rigOn=rigFull();
  const all=new Map(globalThis.__rows.map(x=>[x.key,x])),sel=new Map(rows.map(x=>[x.row.key,x]));
  const ids=new Map();const used=new Set();
  for(const r of rows){let id;do{id=Math.floor(Math.random()*4e9)+1e8}while(used.has(id));used.add(id);ids.set(r.row.key,id)}
  // nearest selected ancestor
  const parentOf=r=>{let p=all.get(r.row.parentKey),guard=0;while(p&&!sel.has(p.key)&&guard++<99)p=all.get(p.parentKey);return p&&sel.has(p.key)?sel.get(p.key):null};
  const G=new Map();
  for(const r of rows){const pv=pivotOf(r.row,all);G.set(r.row.key,[Math.floor((pv[0]+.5)*sc)-Math.round(W*sc)/2|0,Math.floor((pv[1]+.5)*sc)-Math.round(H*sc)/2|0])}
  // parents before children
  // clipping parts always hang from the layer they clip (that layer clips them), even with Auto-rig off
  const clipBase=r=>r.row.clipOfKey&&sel.has(r.row.clipOfKey)?sel.get(r.row.clipOfKey):null;
  const bases=new Set(rows.map(r=>clipBase(r)).filter(Boolean));
  const T=globalThis.__tree;
  const P=r=>{if(rigOn)return parentOf(r);if(T){const k=r.folder?r.row.parentKey:T.parentOfRow.get(r.row.key);return k&&sel.has(k)?sel.get(k):null}return clipBase(r)};
  const GG=r=>G.get(r.row.key);  // every part keeps its own anchor (on its pixels), also without the full rig
  const order=[],done=new Set();const visit=r=>{if(done.has(r))return;done.add(r);const p=P(r);if(p)visit(p);order.push(r)};rows.forEach(visit);
  const out={};
  order.forEach((r,i)=>{
    const p=P(r),g=GG(r),pg=p?GG(p):[0,0];
    const m=MOTION[rigOn||arrOn()?r.row.motion||'rigid':'rigid'],sign=r.row.side===-1?-1:1;
    // full-canvas images are centred on the canvas; the mouth strip is centred on its own frame box
    const off=r.center?[Math.round(r.center[0]-g[0]),Math.round(r.center[1]-g[1])]:[-g[0],-g[1]];
    out[String(i)]={animSpeed:r.frames?mouthFps():0,clipped:bases.has(r),costumeLayers:'[1, 1, 1, 1, 1, 1, 1, 1, 1, 1]',drag:0,frames:r.frames||1,
      identification:ids.get(r.row.key),ignoreBounce:false,imageData:b64(r.png),offset:`Vector2(${off[0]}, ${off[1]})`,parentId:p?ids.get(p.row.key):null,
      path:'user://Model/'+model+'/'+r.file,pos:`Vector2(${g[0]-pg[0]}, ${g[1]-pg[1]})`,rLimitMax:180,rLimitMin:-180,rotDrag:arrOn()&&!r.folder?arrPlusDrag(r.row.key):(m.rot||0)*sign,
      showBlink:r.blink,showTalk:r.talk,stretchAmount:m.stretch||0,toggle:'null',type:'sprite',xAmp:0,xFrq:0,
      yAmp:m.breath?Math.max(4,Math.round(H*sc*.007)):0,yFrq:m.breath?0.025:0,zindex:arrOn()?r.z:0};
  });
  return JSON.stringify(out);
}
function nameFor(n){return $('#tr').checked?translateName(n):n}
function safe(s){return (s||'layer').replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_').replace(/\s+/g,' ').trim().slice(0,60)||'layer'}
// ===== UI =====
const $=s=>document.querySelector(s);
let doc=null,rows=[],busy=false;
function note(t){const li=document.createElement('li');li.textContent=t;$('#notes').append(li);$('#notes').hidden=false}
function status(t){$('#status').textContent=t}
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function load(file){
  if(busy)return;busy=true;lock(true);$('#notes').innerHTML='';$('#notes').hidden=true;warned.clear();
  try{
    status('Reading '+file.name+' …');
    freeLayers();doc=null;rows=[];render();
    doc=await readPSD(file);W=doc.W;H=doc.H;
    if(doc.memWarn)note('This is a big file (about '+doc.memWarn+' of memory while it is open). If the page gets slow, close other tabs or hide layers you do not need.');
    $('#model').value=safe(file.name.replace(/\.(psd|psb)$/i,''));
    rows=[];sizeOptions();
    $('#meta').textContent=doc.W+' × '+doc.H+' px · '+doc.layerCount+(doc.layerCount===1?' layer used':' layers used')+(doc.skipped?' · '+doc.skipped+(doc.skipped===1?' hidden layer/folder skipped':' hidden layers/folders skipped'):'');
    await build();
  }catch(e){console.error(e);status('Failed: '+e.message);}
  busy=false;lock(false);
}
// workers are made from the scripts embedded in this page (it stays one file that also works offline)
const wURL={};function workerURL(id){return wURL[id]||(wURL[id]=URL.createObjectURL(new Blob([document.getElementById(id).textContent],{type:'text/javascript'})))}
// read the PSD in a Web Worker; layer pixels come back moved (transferred), not copied
function readPSD(file){
  let w;try{w=new Worker(workerURL('w-parse'))}catch(e){return parsePSD(file,(i,n)=>status('Reading layer '+i+' of '+n+' …'))}
  return new Promise((res,rej)=>{
    const fail=m=>{w.terminate();rej(new Error(m))};
    let got=false;
    w.onmessage=e=>{const m=e.data;got=true;
      if(m.type==='progress')status('Reading layer '+m.i+' of '+m.n+' …');
      else if(m.type==='done'){w.terminate();res(m.doc)}
      else fail(m.memory||/allocation failed|out of memory/i.test(m.message)?'Not enough memory to read this file. Close other tabs, or hide or merge layers you do not need, then try again.':m.message)};
    w.onerror=e=>{e.preventDefault();
      // the worker was not allowed to start here: read the file on the page instead
      if(!got){w.terminate();res(parsePSD(file,(i,n)=>status('Reading layer '+i+' of '+n+' …')));return}
      fail('The file could not be read'+(e.message?' ('+e.message+')':'')+'. It may be too big for the memory left in this tab: close other tabs and try again.')};
    w.postMessage({file})})}
// drop the canvases of the previous file
function freeLayers(){if(!doc)return;dropLayerCanvases();const walk=g=>{for(const c of g.children){if(c.type==='group')walk(c);else if(c.px)c.px.buf=null}};walk(doc.root);
  for(const r of rows){if(r.img)free(r.img);if(r.raw)free(r.raw.img);if(r.frames)r.frames.forEach(f=>free(f.cv));if(r.thumb)URL.revokeObjectURL(r.thumb)}}
// PNG encoder workers (one per CPU core, minus one; at least two): PNGs are made in parallel and off the main thread
// Some places do not allow workers (for example a page shown inside another site's preview); then the same
// encoder runs on the page itself (Pool.here), slower but the result is the same.
const Pool={ws:[],q:[],id:0,here:false};
function poolStart(){if(Pool.ws.length||Pool.here)return;const n=Math.max(2,Math.min(8,(navigator.hardwareConcurrency||4)-1));
  try{for(let i=0;i<n;i++)Pool.ws.push(newPngWorker())}catch(e){console.warn('PNG workers not allowed here, encoding on the page:',e);poolHere()}}
// stop the workers and run every waiting (and running) job on the page
function poolHere(){Pool.here=true;const js=Pool.ws.map(w=>w.job).filter(Boolean).concat(Pool.q.splice(0));
  for(const w of Pool.ws)w.terminate();Pool.ws=[];for(const j of js)pngTask(j.msg).then(j.res,j.rej)}
function newPngWorker(){const w=new Worker(workerURL('w-png'));w.job=null;
  w.onmessage=e=>{w.ok=Pool.ok=true;const j=w.job;w.job=null;if(j.copy&&j.msg.bmp)j.msg.bmp.close();pump();if(e.data.error)j.rej(new Error(e.data.error));else j.res(new Uint8Array(e.data.png))};
  w.onerror=e=>{e.preventDefault();
    // the worker never started (blocked script): fall back to the page
    if(!w.ok){poolHere();return}
    const j=w.job;Pool.ws.splice(Pool.ws.indexOf(w),1,newPngWorker());w.terminate();
    if(j)j.rej(new Error('Making a PNG failed'+(e.message?' ('+e.message+')':'')+'. The browser may be out of memory: close other tabs, or pick a smaller Output size.'));pump()};
  return w}
// a worker making a full-canvas PNG holds a W*H canvas: run fewer at once for big canvases (about 1 GB in total)
function pump(){
  for(const w of Pool.ws){if(w.job||!Pool.q.length)continue;
    const used=Pool.ws.reduce((a,x)=>a+(x.job?x.job.cost:0),0),j=Pool.q[0];
    if(used&&used+j.cost>2**30)break;
    // until a worker has answered once, send copies (not moved), so a blocked worker cannot lose the pixels
    Pool.q.shift();w.job=j;j.copy=!Pool.ok;w.postMessage(j.msg,Pool.ok?[j.msg.bmp||j.msg.buf]:[])}}
function job(op,W0,H0,px,x,y,w,h){poolStart();const msg={id:++Pool.id,op,W:W0,H:H0,x,y,w,h};if(op==='bitmap')msg.bmp=px;else msg.buf=px.buffer;
  if(Pool.here)return pngTask(msg);
  return new Promise((res,rej)=>{Pool.q.push({msg,cost:op==='bitmap'?W0*H0*4:0,res,rej});pump()})}
// the browser's own PNG encoder, inside the workers (falls back to the pako encoder without OffscreenCanvas)
const NATIVE=typeof OffscreenCanvas!=='undefined'&&typeof createImageBitmap!=='undefined'&&!!OffscreenCanvas.prototype.convertToBlob;
// PNG of area sx,sy,sw,sh of canvas c, placed at x,y on a transparent W0*H0 image.
// Resolves once the area is copied (the canvas may then be changed or freed) to {p}: p = promise of the PNG bytes.
async function encodeArea(c,sx,sy,sw,sh,W0,H0,x,y){
  if(NATIVE)return {p:job('bitmap',W0,H0,await createImageBitmap(c,sx,sy,sw,sh),x,y,sw,sh)};
  return {p:job('png',W0,H0,c.getContext('2d').getImageData(sx,sy,sw,sh).data,x,y,sw,sh)}}
// PNG of a whole canvas
function pngOf(c){const w=c.width,h=c.height;return encodeArea(c,0,0,w,h,w,h,0,0)}
// layer-panel thumbnail (made in a worker) -> object URL
function thumbOf(px,x,y,w,h){return job('thumb',W,H,px||new Uint8ClampedArray(0),x,y,px?w:0,px?h:0).then(png=>URL.createObjectURL(new Blob([png],{type:'image/png'})))}
async function build(){
  const parts=collect(doc.root,$('#mode').value);
  status('Building '+parts.length+' parts …');
  const prev=new Map(rows.map(r=>[r.key,r]));
  for(const r of prev.values()){if(r.img)free(r.img);if(r.raw)free(r.raw.img);if(r.frames)r.frames.forEach(f=>free(f.cv));if(r.thumb)URL.revokeObjectURL(r.thumb)}
  rows=[];const thumbs=[];
  const list=$('#list');list.innerHTML='';
  const total=parts.length;
  for(let i=0;i<total;i++){
    const p=parts[i];
    if(p.anim){const r=await buildMouth(p,i);thumbs.push(r.thumb.then(u=>r.thumb=u));rows.push(r);status('Building part '+(i+1)+' of '+total+' …');continue}
    // drawn on a canvas the size of the part's own box only
    const vis=p.clips.filter(c=>!c.hidden);setArea([p.node,...vis]);
    const cv=mk(),ctx=cv.getContext('2d');drawNode(p.node,vis,ctx);
    // only the part's own pixels are kept (full size); PNGs are made when you download, at the chosen size and format
    const geo=partGeo(onFull(cv,OX,OY));const tr=trimArea(cv,geo),crop=tr.box;
    const img=cnv(crop.w,crop.h);img.getContext('2d').drawImage(cv,OX-crop.x,OY-crop.y);free(cv);dropLayerCanvases();
    const thumb=thumbOf(tr.px,tr.x,tr.y,tr.w,tr.h);
    const md=$('#mode').value,parentName=p.path[p.path.length-1];
    // "Left"/"Kiri"/"1" alone says nothing: add the folder name ("Ears" + "Kiri" -> "Ears Kiri" -> "Ears Left")
    const bare=/^\s*((left|right|kiri|kanan|l|r|\d+|front|back|depan|belakang)|(layer|lapisan|レイヤー)\s*\d*)\s*$/i.test(p.name);
    let base=(p.isBase&&p.name.trim().toLowerCase()==='base')?parentName:(md==='layer'&&p.path.length)?parentName+' - '+p.name:(bare&&parentName)?parentName+' '+p.name:p.name;
    const g=guess(p.path.concat(p.name).join(' ')+' '+translateName(p.path.concat(p.name).join(' ')));
    const paper=/^(paper|kertas|用紙)$/i.test(p.name.trim());
    const key=p.path.concat(p.name).join('\u0001')+'\u0001'+i;
    // "Tail (Appendage)": becomes a wiggling appendage in Remix; the tag is not part of the name
    const isApp=APPEND.test(base);if(isApp)base=base.replace(APPEND,' ').replace(/\s+/g,' ').trim()||'Appendage';
    const row={key,geo,crop,img,append:isApp,nclip:p.nclip||0,clipOf:p.clipOf||null,partRef:p,eyeFolder:p.eyeFolder||null,eyeRole:p.eyeRole||null,joints:p.joints,isBase:p.isBase,orig:base,name:nameFor(base),path:p.path,thumb:'',talk:g.talk,blink:g.blink,isMouth:g.isMouth,isEye:g.isEye,on:!paper,hidden:p.node.hidden};
    const old=prev.get(key);if(old&&old.orig===base)Object.assign(row,{name:old.name,edited:old.edited,talk:old.talk,blink:old.blink,on:old.on,kept:true,oldParent:old.parentKey,oldMotion:old.motion});
    rows.push(row);thumbs.push(thumb.then(u=>row.thumb=u));
    status('Building part '+(i+1)+' of '+total+' …');
    await new Promise(r=>setTimeout(r,0));
  }
  freeFull();
  for(const r of rows)if(r.append)r.app=appGeo(r,rows);
  if($('#seamfix').checked){status('Filling gaps under soft edges …');seamFill(rows)}
  await Promise.all(thumbs);
  // eye folders: open-eye parts. Remix makes the folder blink; PNGTuber+ has no folders, so each part hides on blink.
  for(const r of rows)if(r.eyeFolder)r.blink=0;
  // link clipping parts to the row of the layer they clip
  {const byPart=new Map(rows.map(r=>[r.partRef,r]));for(const r of rows){r.clipOfKey=r.clipOf?(byPart.get(r.clipOf)||{}).key||null:null;delete r.clipOf}}
  findPupils(rows);
  if(!rows.some(r=>r.kept))pairUp(rows.filter(r=>!r.eyeFolder));
  rig();
  for(const r of rows)if(r.kept){r.parentKey=r.oldParent;r.motion=r.oldMotion}
  globalThis.__rows=rows;
  if(RXF)matchRemix(rows);
  UP=null;  // the parts changed: Update art matches again
  render();if(arrOn())arrCheckSoon();
  status(rows.length+' parts ready. Check the tree, then download.');
}
// exact opaque bounds (document px) of a part drawn on canvas c that sits at OX,OY.
// Also returns the pixels it looked at (px, at x,y w*h), used for the thumbnail.
function trimArea(c,geo){let bx=OX,by=OY,bw=c.width,bh=c.height;
  // look only around the part (rough box from the shape grid, widened), not the whole canvas
  if(geo&&geo.n){const pad=geo.k*3;const a=Math.max(0,geo.box[0]-pad),b=Math.max(0,geo.box[1]-pad),e=Math.min(W,geo.box[2]+pad),f=Math.min(H,geo.box[3]+pad);
    bx=Math.max(a,OX);by=Math.max(b,OY);bw=Math.min(e,OX+c.width)-bx;bh=Math.min(f,OY+c.height)-by}
  const none={box:{x:0,y:0,w:1,h:1},px:null};if(bw<=0||bh<=0)return none;
  const d=c.getContext('2d',{willReadFrequently:true}).getImageData(bx-OX,by-OY,bw,bh).data;
  let x0=bw,y0=bh,x1=-1,y1=-1;
  for(let y=0;y<bh;y++){const o=y*bw*4;for(let x=0;x<bw;x++)if(d[o+x*4+3]){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y}}
  if(x1<0)return none;return {box:{x:bx+x0,y:by+y0,w:x1-x0+1,h:y1-y0+1},px:d,x:bx,y:by,w:bw,h:bh}}
// ---- animated mouth (same rules as the PSD to Mouth Strip page) ----
const MOUTH_DEFAULT=[2,1,3,1,4,1,5,2,5,5,3,1,4,4];
async function buildMouth(p,i){
  // shapes top to bottom as in the layer panel; if every name starts with a different number, that number orders them
  let shapes=p.anim.map(u=>{const vis=u.slice(1).filter(c=>!c.hidden);setArea([u[0],...vis]);
    const cv=mk(),x=cv.getContext('2d');drawNode(u[0],vis,x);return {name:u[0].name,cv,ox:OX,oy:OY,b:trimArea(cv,null).box}});
  const nums=shapes.map(s=>{const m=/^\s*(\d+)/.exec(s.name);return m?+m[1]:NaN});
  if(!nums.some(isNaN)&&new Set(nums).size===nums.length)shapes=shapes.map((s,k)=>[s,nums[k]]).sort((a,b)=>a[1]-b[1]).map(x=>x[0]);
  const boxes=shapes.map(s=>s.b);let x0=W,y0=H,x1=0,y1=0;
  shapes.forEach((s,k)=>{const b=boxes[k];if(b.w<=1&&b.h<=1)return;x0=Math.min(x0,b.x);y0=Math.min(y0,b.y);x1=Math.max(x1,b.x+b.w);y1=Math.max(y1,b.y+b.h)});
  if(x1<=x0){x0=0;y0=0;x1=W;y1=H}
  const pad=Math.max(0,+$('#mpad').value||0);x0=Math.max(0,x0-pad);y0=Math.max(0,y0-pad);x1=Math.min(W,x1+pad);y1=Math.min(H,y1+pad);
  const box={x:x0,y:y0,w:x1-x0,h:y1-y0};
  dropLayerCanvases();const geo=partGeo(onFull(shapes[0].cv,shapes[0].ox,shapes[0].oy));freeFull();
  const frames=shapes.map(s=>{const c=cnv(box.w,box.h);c.getContext('2d').drawImage(s.cv,s.ox-box.x,s.oy-box.y);free(s.cv);return {name:s.name,cv:c}});
  const thumb=thumbOf(frames[0].cv.getContext('2d').getImageData(0,0,box.w,box.h).data,box.x,box.y,box.w,box.h);
  const key=p.path.concat(p.name).join('\u0001')+'\u0001'+i,orig='Animated Mouth';
  return {key,geo,crop:box,img:frames[0].cv,frames,nclip:0,partRef:p,eyeFolder:null,eyeRole:null,joints:p.joints,isBase:false,orig,name:orig,path:p.path,
    thumb,talk:2,blink:0,isMouth:true,isEye:false,on:true,hidden:false,anim:true,pivotFix:[box.x+box.w/2,box.y+box.h/2]};
}
function mouthOrder(n){const v=$('#morder').value.split(/[^0-9]+/).filter(Boolean).map(Number).filter(k=>k>=1&&k<=n);
  return v.length?v:(n>=5?MOUTH_DEFAULT:[...Array(n)].map((_,k)=>k+1))}
// the strip: frames side by side, all the same size, in the chosen order
function mouthStrip(r,sc){const n=r.frames.length,seq=mouthOrder(n),fw=Math.max(1,Math.round(r.crop.w*sc)),fh=Math.max(1,Math.round(r.crop.h*sc));
  const small=r.frames.map(f=>sc<1?shrink(f.cv,fw,fh):f.cv);
  const o=document.createElement('canvas');o.width=fw*seq.length;o.height=fh;const x=o.getContext('2d');x.imageSmoothingQuality='high';
  seq.forEach((k,j)=>x.drawImage(small[k-1],j*fw,0,fw,fh));small.forEach((c,k)=>{if(c!==r.frames[k].cv)free(c)});
  if($('#target').value==='remix'&&seq.length!==14)note('Remix Advanced Lip Sync expects 14 frames; the mouth order has '+seq.length+'.');
  if(o.width>16384)note('The mouth strip is '+o.width+' px wide; PNGTuber apps may not load images wider than 16384 px. Pick a smaller Output size.');
  return {cv:o,n:seq.length,fw,fh}}
// ---- PNGs at download time ----
const sizeNow=()=>{const sc=+$('#size').value||1;return {sc,OW:Math.max(1,Math.round(W*sc)),OH:Math.max(1,Math.round(H*sc))}};
// part scaled to the output size, still trimmed: {cv, x, y} with x/y = top-left in output pixels (may be fractional)
function scaledPart(r,sc){const c=r.crop;if(sc>=1)return {cv:r.img,x:c.x,y:c.y};
  const w=Math.max(1,Math.round(c.w*sc)),h=Math.max(1,Math.round(c.h*sc));return {cv:shrink(r.img,w,h),x:c.x*sc,y:c.y*sc}}
// PNGTuber+ wants full-canvas images. The part is placed on one reused full-size canvas exactly as before,
// only the area around it is read back, and a worker writes the PNG (the rest of the canvas is transparent).
let OUT=null;
function outCanvas(OW,OH){if(!OUT||OUT.width!==OW||OUT.height!==OH){freeOut();OUT=cnv(OW,OH);OUT.getContext('2d').imageSmoothingQuality='high'}return OUT}
function freeOut(){if(OUT)free(OUT);OUT=null}
async function fullPng(r){const {sc,OW,OH}=sizeNow(),p=scaledPart(r,sc),pw=p.cv.width,ph=p.cv.height;const o=outCanvas(OW,OH),x=o.getContext('2d');
  x.drawImage(p.cv,p.x,p.y);if(p.cv!==r.img)free(p.cv);
  // the drawn picture can touch one pixel past its box when its position is fractional (smaller output sizes)
  const x0=Math.max(0,Math.floor(p.x)-1),y0=Math.max(0,Math.floor(p.y)-1),x1=Math.min(OW,Math.ceil(p.x+pw)+1),y1=Math.min(OH,Math.ceil(p.y+ph)+1);
  if(x1<=x0||y1<=y0)return {p:job('png',OW,OH,new Uint8ClampedArray(0),0,0,0,0)};
  // the area is copied (ImageBitmap or pixels) first, then the canvas is cleared for the next part
  const e=await encodeArea(o,x0,y0,x1-x0,y1-y0,OW,OH,x0,y0);x.clearRect(x0,y0,x1-x0,y1-y0);return e}
// unclipped iris/pupil: hang it on the sclera / eye white it overlaps most
function findPupils(rows){
  const scl=rows.filter(r=>r.eyeRole==='sclera'||(!r.eyeRole&&eyeRole(r.orig)==='sclera'));
  for(const r of rows){const role=r.eyeRole||eyeRole(r.orig);if(role!=='pupil'||r.clipOfKey)continue;
    if(r.eyeFolder){const s2=scl.find(x=>x.eyeFolder&&x.eyeFolder.id===r.eyeFolder.id);if(s2){r.clipOfKey=s2.key;continue}}
    let best=null,bv=0;for(const s2 of scl){if(!s2.geo||!r.geo||s2.geo.k!==r.geo.k)continue;let v=0;for(let i=0;i<r.geo.m.length;i++)if(r.geo.m[i]&&s2.geo.m[i])v++;if(v>bv){bv=v;best=s2}}
    if(best)r.clipOfKey=best.key}
  for(const r of rows)if(r.clipOfKey&&(r.eyeRole||eyeRole(r.orig))==='pupil'){r.eyeRole='pupil';const b=rows.find(x=>x.key===r.clipOfKey);if(b)b.eyeRole='sclera'}
}
// ---- Remix export ----
async function remixFile(sel){
  const sc=+$('#size').value||1,OW=Math.round(W*sc),OH=Math.round(H*sc),rigOn=rigFull();
  const all=new Map(rows.map(r=>[r.key,r])),on=new Set(sel.map(r=>r.key)),folders=globalThis.__eyeFolders||new Map();
  const used=new Set(sel.filter(r=>r.eyeFolder).map(r=>r.eyeFolder.id));
  const resolve=k=>{let g=0;while(k&&g++<99){if(k[0]==='@'){const id=k.slice(1);if(used.has(id))return k;k=(folders.get(id)||{}).parentKey}
    else{if(on.has(k))return k;k=(all.get(k)||{}).parentKey}}return null};
  const world=pv=>[Math.floor((pv[0]+.5)*sc)-OW/2,Math.floor((pv[1]+.5)*sc)-OH/2];
  const nodes=[];const idx=arrOn()?arrZIdx():new Map(rows.map((r,i)=>[r.key,i]));
  const tree=rigOn?null:arrOn()?arrTree(sel):folderTree(sel);
  const head=rigOn?sel.find(r=>r.isMainHead):null,hw=head?head.crop.w*sc:0,hh=head?head.crop.h*sc:0;
  let n0=0;
  for(const r of sel){
    status('Making image '+(++n0)+' of '+sel.length+' …');
    let png,center,anim=null,aw=0,ah=0;
    if(r.anim){anim=mouthStrip(r,sc);png=(await pngOf(anim.cv)).p;free(anim.cv);center=[(r.crop.x+r.crop.w/2)*sc-OW/2,(r.crop.y+r.crop.h/2)*sc-OH/2]}
    else if(r.append&&r.app){const c=appImage(r,sc);aw=c.width;ah=c.height;png=(await pngOf(c)).p;free(c);center=world(r.app.origin)}
    else{const p=scaledPart(r,sc),cw=p.cv.width,ch=p.cv.height;png=(await pngOf(p.cv)).p;if(p.cv!==r.img)free(p.cv);center=[p.x+cw/2-OW/2,p.y+ch/2-OH/2]}
    let pk=r.eyeFolder?resolve(r.parentKey):(rigOn?resolve(r.parentKey):null);
    if(r.clipOfKey&&on.has(r.clipOfKey))pk=r.clipOfKey;
    if(tree)pk=tree.parentOfRow.get(r.key)||null;
    const st={},sign=r.side===-1?-1:1;
    if(r.talk){st.should_talk=true;if(r.talk===2)st.open_mouth=true}
    if(r.blink){st.should_blink=true;if(r.blink===2)st.open_eyes=false}
    if(rigOn&&!r.eyeFolder){if(r.motion==='light')st.rdragStr=I(2*sign);if(r.motion==='sway')st.rdragStr=I(4*sign);
      // front-facing look-at: the head shifts and tilts a little toward the mouse,
      // face parts shift a bit more (parallax), front hair a little, back hair the other way
      if(head){const px=(f,inv)=>{const x=Math.max(1,Math.round(hw*f)),y=Math.max(1,Math.round(hh*f*.7));
          Object.assign(st,{follow_type:I(0),pos_x_min:F(-x),pos_x_max:F(x),pos_y_min:F(-y),pos_y_max:F(y)});if(inv){st.pos_invert_x=true;st.pos_invert_y=true}};
        if(r.isMainHead){px(.03);st.follow_type2=I(0);st.rot_min=F(-0.05);st.rot_max=F(0.05)}
        else if(r.cat==='face'&&r.parentKey===head.key)px(.02);
        else if(r.cat==='hair'&&r.parentKey===head.key)/(back|belakang)/i.test(r.orig+' '+r.name)?px(.01,true):px(.01);}}
    if(r.eyeRole==='sclera'||sel.some(x=>x.clipOfKey===r.key))st.clip=I(2);
    if(arrOn()){st.z_index=I(arrNodeZ(r.key));Object.assign(st,arrMotionState(arrNodeOfKey(r.key),sc))}  // Arrange: its own Z, as set in the tree (Remix counts it from the parent)
    // Remix: Advanced Lip Sync picks the frame from the voice (the 14 frames follow the mouth order), not a loop
    if(anim)Object.assign(st,{hframes:F(anim.n),vframes:I(1),frame:I(0),animation_speed:F(mouthFps()),advanced_lipsync:true});
    if(r.eyeRole==='pupil'&&!arrOn()){const s2=all.get(r.clipOfKey)||r;
      // the iris can move about 6% of the sclera's width and 9% of its height each way
      const mx=Math.max(2,Math.round(s2.crop.w*sc*.06)),my=Math.max(2,Math.round(s2.crop.h*sc*.09));
      Object.assign(st,{follow_type:I(0),pos_x_min:F(-mx),pos_x_max:F(mx),pos_y_min:F(-my),pos_y_max:F(my)})}
    // appendage: its origin is the root of the tail and the strip starts there (offset 0)
    if(r.append&&r.app){nodes.push({key:r.key,name:r.name,parentKey:pk,anchor:center,center,png,state:st,extra:appState(r,sc,aw,ah),type:'WiggleApp',ord:idx.get(r.key)});continue}
    nodes.push({key:r.key,name:r.name,parentKey:pk,anchor:world(pivotOf(r,all)),center,png,state:st,ord:idx.get(r.key)});
  }
  if(tree)for(const n of tree.nodes.values()){const c=world(n.pivot);
    nodes.push({key:n.key,name:nameFor(n.name),parentKey:n.parentKey,anchor:c,center:c,state:Object.assign({},n.state||(n.eye?{folder:true,should_blink:true}:{folder:true}),arrOn()?arrMotionState((arrFind(+n.key.slice(2))||{}).n,sc):{}),ord:n.ord})}
  else for(const id of used){const Fd=folders.get(id),kids=nodes.filter(n=>{const r=all.get(n.key);return r&&r.eyeFolder&&r.eyeFolder.id===id});if(!kids.length)continue;
    const sclera=kids.find(n=>all.get(n.key).eyeRole==='sclera')||kids[0];
    nodes.push({key:'@'+id,name:nameFor(Fd.name),parentKey:rigOn?resolve(Fd.parentKey):null,anchor:sclera.center,center:sclera.center,
      state:Object.assign({folder:true,should_blink:true},head&&Fd.parentKey===head.key?{follow_type:I(0),pos_x_min:F(-Math.max(1,Math.round(hw*.02))),pos_x_max:F(Math.max(1,Math.round(hw*.02))),pos_y_min:F(-Math.max(1,Math.round(hh*.014))),pos_y_max:F(Math.max(1,Math.round(hh*.014)))}:{}),ord:Math.min(...kids.map(n=>n.ord))-.5})}
  // the PNGs are made in parallel by the workers; wait for all of them
  status('Making images …');for(const n of nodes)if(n.png)n.png=await n.png;
  nodes.sort((a,b)=>a.ord-b.ord).forEach((n,i)=>n.abs=i);
  return makeRemix(nodes,{bouncy:arrOn()});
}
// ---- PSD folders kept as folders (Rig: Eyes and mouth only) ----
// Every visible PSD folder that holds a selected part becomes a folder in the app, in the same order;
// parts hang from their folder, an iris/pupil from its sclera. Folder anchor = centre of its parts.
function folderTree(sel){
  const nodes=new Map(),idx=new Map(rows.map((r,i)=>[r.key,i])),on=new Set(sel.map(r=>r.key)),parentOfRow=new Map();
  for(const r of sel){
    let p=null;const j=r.joints||[];
    j.forEach((J,d)=>{const k='@J'+J.id;if(!nodes.has(k))nodes.set(k,{key:k,name:J.name,parentKey:p,depth:d});p=k});
    if(r.eyeFolder){const k='@'+r.eyeFolder.id;if(!nodes.has(k))nodes.set(k,{key:k,name:r.eyeFolder.name,parentKey:p,depth:j.length,eye:true});p=k}
    parentOfRow.set(r.key,r.clipOfKey&&on.has(r.clipOfKey)?r.clipOfKey:p);
    // grow the bounds and first position of every folder above this part
    for(let k=p;k;k=nodes.get(k).parentKey){const n=nodes.get(k),c=r.crop;
      n.box=n.box?[Math.min(n.box[0],c.x),Math.min(n.box[1],c.y),Math.max(n.box[2],c.x+c.w),Math.max(n.box[3],c.y+c.h)]:[c.x,c.y,c.x+c.w,c.y+c.h];
      n.first=Math.min(n.first??Infinity,idx.get(r.key))}
  }
  for(const n of nodes.values()){n.pivot=[(n.box[0]+n.box[2])/2,(n.box[1]+n.box[3])/2];n.ord=n.first-.5+n.depth*.001}
  return {nodes,parentOfRow};
}
let blankPng=null;async function blank(){if(!blankPng)blankPng=await job('png',1,1,new Uint8ClampedArray(4),0,0,1,1);return blankPng}
function mouthFps(){return Math.min(60,Math.max(1,+$('#mfps').value||8))}
function countText(){const on=rows.filter(r=>r.on),{OW,OH}=sizeNow();return on.length+' of '+rows.length+' parts selected · '+OW+' × '+OH+' px'}
// ===== Fill gaps under soft edges (option, off by default) =====
// A part with a soft (semi-transparent) edge lets whatever is under it show through. Where the part below has a
// hole there (it was cut, or its edge stops), a thin light line appears in PNGTuber+/Remix. With this option every
// part is extended, only under the parts above it, up to N px from its own opaque pixels, with its own nearest
// colours, so nothing shows through. rows are in stacking order, bottom first. Anchors are not changed.
function seamFill(list){
  const N=Math.max(3,Math.round(Math.max(W,H)/700));  // about 7 px on a 5000 px canvas
  const all=list.filter(r=>!r.anim&&r.img&&r.crop.w*r.crop.h>1);let changed=0;
  // appendages swing, so they are not filled (their fill could show), but they still count as parts above
  const parts=all;
  for(let i=0;i<parts.length;i++){const P=parts[i];if(P.append)continue;
    const bx=Math.max(0,P.crop.x-N),by=Math.max(0,P.crop.y-N),bw=Math.min(W,P.crop.x+P.crop.w+N)-bx,bh=Math.min(H,P.crop.y+P.crop.h+N)-by;
    const above=parts.slice(i+1).filter(Q=>Q.crop.x<bx+bw&&Q.crop.x+Q.crop.w>bx&&Q.crop.y<by+bh&&Q.crop.y+Q.crop.h>by);
    if(!above.length)continue;
    const ac=cnv(bw,bh),ag=ac.getContext('2d');for(const Q of above)ag.drawImage(Q.img,Q.crop.x-bx,Q.crop.y-by);
    const A=ag.getImageData(0,0,bw,bh).data;free(ac);
    const pc=cnv(bw,bh),pg=pc.getContext('2d');pg.drawImage(P.img,P.crop.x-bx,P.crop.y-by);
    const D=pg.getImageData(0,0,bw,bh),d=D.data;
    // holes of this part that a part above covers (even faintly)
    let cand=[];for(let k=0;k<bw*bh;k++)if(d[k*4+3]<250&&A[k*4+3]>8)cand.push(k);
    let n=0;
    for(let pass=0;pass<N&&cand.length;pass++){const fill=[],rest=[];
      for(const k of cand){const x=k%bw,y=(k-x)/bw;let r=0,g=0,b=0,c=0;
        for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){if(!dx&&!dy)continue;const X=x+dx,Y=y+dy;if(X<0||Y<0||X>=bw||Y>=bh)continue;
          const j=(Y*bw+X)*4;if(d[j+3]>=250){r+=d[j];g+=d[j+1];b+=d[j+2];c++}}
        if(c)fill.push(k,r/c,g/c,b/c);else rest.push(k)}
      for(let t=0;t<fill.length;t+=4){const j=fill[t]*4,a=d[j+3]/255;
        // keep the part's own colour where it already had some, blend toward the neighbours' colour elsewhere
        d[j]=Math.round(d[j]*a+fill[t+1]*(1-a));d[j+1]=Math.round(d[j+1]*a+fill[t+2]*(1-a));d[j+2]=Math.round(d[j+2]*a+fill[t+3]*(1-a));d[j+3]=255;n++}
      cand=rest}
    if(!n){free(pc);continue}
    pg.putImageData(D,0,0);
    // the unfilled picture is kept: Update art places pictures by their shape, which the fill changes
    if(P.raw)free(P.img);else P.raw={img:P.img,crop:P.crop};P.img=pc;P.crop={x:bx,y:by,w:bw,h:bh};P.seams=n;changed++}
  return changed}

// ===== Appendages (Remix wiggle tails) =====
// A part whose name has "(Appendage)" becomes a PNGTube Remix appendage (sprite type WiggleApp, the
// Wiggly Appendage addon): a strip drawn along a chain of segments that swings with the model's movement.
// Remix wants the picture lying flat, base on the left and tip on the right, so the tail is turned:
// its base is the end nearer the rest of the character, its tip the pixel farthest from the base.
const APPEND=/\s*[(\[]\s*(appendage|append|wiggle)\s*[)\]]\s*/i;
function appGeo(r,all){
  const w=r.crop.w,h=r.crop.h,d=r.img.getContext('2d').getImageData(0,0,w,h).data;
  const step=Math.max(1,Math.ceil(Math.sqrt(w*h/250000)));  // at most ~250k sample pixels
  const xs=[],ys=[];
  for(let y=0;y<h;y+=step)for(let x=0;x<w;x+=step)if(d[(y*w+x)*4+3]>40){xs.push(x+r.crop.x+.5);ys.push(y+r.crop.y+.5)}
  if(xs.length<3)return null;
  const n=xs.length;let mx=0,my=0;for(let i=0;i<n;i++){mx+=xs[i];my+=ys[i]}mx/=n;my/=n;
  // main direction of the shape (principal axis)
  let sxx=0,syy=0,sxy=0;for(let i=0;i<n;i++){const a=xs[i]-mx,b=ys[i]-my;sxx+=a*a;syy+=b*b;sxy+=a*b}
  const ang=.5*Math.atan2(2*sxy,sxx-syy),ux=Math.cos(ang),uy=Math.sin(ang);
  const pr=xs.map((x,i)=>(x-mx)*ux+(ys[i]-my)*uy),sorted=pr.slice().sort((a,b)=>a-b);
  const lo=sorted[Math.floor(n*.06)],hi=sorted[Math.floor(n*.94)];
  const endPt=sel=>{let ex=0,ey=0,c=0;for(let i=0;i<n;i++)if(sel(pr[i])){ex+=xs[i];ey+=ys[i];c++}return [ex/c,ey/c]};
  const A=endPt(v=>v<=lo),B=endPt(v=>v>=hi);
  // the rest of the character (other parts in use, weighted by size)
  let cx=0,cy=0,cw=0;for(const o of all){if(o===r||!o.on||o.append)continue;const a=o.crop.w*o.crop.h;cx+=(o.crop.x+o.crop.w/2)*a;cy+=(o.crop.y+o.crop.h/2)*a;cw+=a}
  const C=cw?[cx/cw,cy/cw]:[W/2,H/2],dd=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1]);
  const base=dd(A,C)<=dd(B,C)?A:B;
  // tip: the farthest pixels from the base (mean of the farthest 2%)
  const dist=xs.map((x,i)=>Math.hypot(x-base[0],ys[i]-base[1])),ds=dist.slice().sort((a,b)=>a-b),cut=ds[Math.floor(n*.98)];
  let tx=0,ty=0,c=0;for(let i=0;i<n;i++)if(dist[i]>=cut){tx+=xs[i];ty+=ys[i];c++}
  const tip=[tx/c,ty/c],th=Math.atan2(tip[1]-base[1],tip[0]-base[0]),cs=Math.cos(th),sn=Math.sin(th);
  // extent along the base->tip line (s) and across it (t), from every opaque pixel corner
  let s0=Infinity,s1=-Infinity,t1=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(d[(y*w+x)*4+3]){
    for(const [qx,qy] of [[x,y],[x+1,y],[x,y+1],[x+1,y+1]]){const ax=qx+r.crop.x-base[0],ay=qy+r.crop.y-base[1];
      const s=ax*cs+ay*sn,t=-ax*sn+ay*cs;if(s<s0)s0=s;if(s>s1)s1=s;if(Math.abs(t)>t1)t1=Math.abs(t)}}
  const L=s1-s0,Wd=2*t1+2,origin=[base[0]+cs*s0,base[1]+sn*s0];
  return {theta:th,origin,L,Wd,base,tip};
}
// how the appendage moves, from its length: short = quick and springy, long = slow and graceful.
// t: 0 for a tail ~10% of the canvas height or less, 1 for ~45% or more
function appFeel(r){const t=Math.max(0,Math.min(1,(r.app.L/H-.1)/.35)),lerp=(a,b)=>a+(b-a)*t;
  return {t,segments:Math.round(lerp(4,8)),stiffness:+lerp(28,5).toFixed(1),momentum:+lerp(20,9).toFixed(1),damping:+lerp(4,6).toFixed(1),
    comeback:+lerp(.6,.3).toFixed(2),maxAngle:+lerp(.5,.6).toFixed(2),word:t<.34?'short: quick, springy':t<.67?'medium: relaxed swing':'long: slow, graceful'}}
// the appendage picture: turned so the tail lies flat (base left, tip right), centred on its line, at output scale sc
function appImage(r,sc){const a=r.app,cs=Math.cos(a.theta),sn=Math.sin(a.theta);
  const w=Math.max(1,Math.ceil(a.L*sc)),h=Math.max(2,Math.ceil(a.Wd*sc)),c=cnv(w,h),x=c.getContext('2d');x.imageSmoothingQuality='high';
  const dx=r.crop.x-a.origin[0],dy=r.crop.y-a.origin[1];
  x.setTransform(sc*cs,-sc*sn,sc*sn,sc*cs,sc*(cs*dx+sn*dy),sc*(-sn*dx+cs*dy)+h/2);x.drawImage(r.img,0,0);return c}
// Remix appendage settings (state keys of Remix 1.4.5 append_object.gd), at output scale sc
function appState(r,sc,imgW,imgH){const f=appFeel(r);
  return {wiggle_segm:I(f.segments),wiggle_curve:F(0),wiggle_stiff:F(f.stiffness),wiggle_max_angle:F(f.maxAngle),wiggle_physics_stiffness:F(2.5),
    wiggle_gravity:V2(0,0),wiggle_closed_loop:false,width:F(imgH),segm_length:F(+(imgW/f.segments).toFixed(2)),subdivision:I(arrOn()?12:5),
    auto_wag:/tail|ekor|尻尾|しっぽ/i.test(r.orig),wag_mini:F(-88.93),wag_max:F(91.07),wag_speed:F(.14),wag_freq:F(3.65),
    max_angular_momentum:F(f.momentum),damping:F(f.damping),comeback_speed:F(f.comeback),flip_h:false,flip_v:false,
    tile:I(2),anchor_id:null,keep_length_anchor:false,appendage_angle:F(+(r.app.theta*180/Math.PI).toFixed(2)),max_anchor_stretch:F(999999),
    mirror_anchor_movement_h:false,mirror_anchor_movement_v:false,sync_appendage:null}}
function render(){
  $('#mouthOpts').style.display=rows.some(r=>r.anim)?'contents':'none';
  // show top layer first, like the CSP layer palette
  const order=rows.map((r,i)=>i).reverse();
  $('#list').innerHTML=order.map(i=>{const r=rows[i];return `<tr class="${r.on?'':'off'}">
  <td><input type="checkbox" data-i="${i}" data-k="on" ${r.on?'checked':''} aria-label="Include ${esc(r.name)}"></td>
  <td><img ${r.thumb?`src="${r.thumb}"`:''} alt=""></td>
  <td><input type="text" data-i="${i}" data-k="name" value="${esc(r.name)}" aria-label="Part name">
    <small>${r.name!==r.orig?'From: '+esc(r.orig)+(r.path.length?' · ':''):''}${esc(r.path.join(' › '))}${r.nclip?` · <b>includes ${r.nclip} clipped layer${r.nclip>1?'s':''}</b>`:''}${r.clipOfKey?' · clipped to the layer below':''}${RXF?(r.rx?' · already in the .pngRemix':' · <b>new: will be added</b>'):''}${r.anim?' · <b>'+r.frames.length+' mouth shapes → strip of '+mouthOrder(r.frames.length).length+' frames</b>':''}${r.append?(r.app?' · <b class="app">〰 Appendage, '+Math.round(r.app.L)+' px long ('+appFeel(r).word+')'+($('#target').value==='pt'?'; wiggles in Remix only, a normal part in PNGTuber+':'')+'</b>':' · <b>Appendage: no pixels found</b>'):''}</small></td>
  <td><select data-i="${i}" data-k="talk" aria-label="Mouth"><option value="0">Always</option><option value="1">When silent</option><option value="2">When talking</option></select></td>
  <td><select data-i="${i}" data-k="blink" aria-label="Eyes"><option value="0">Always</option><option value="1">When eyes open</option><option value="2">When blinking</option></select></td>
  ${r.eyeFolder?`<td><small class="fixed">${r.eyeRole==='pupil'?'Sclera · follows mouse':'Eye folder “'+esc(r.eyeFolder.name)+'”'+(r.eyeRole==='sclera'?' · clips pupil':'')}</small></td>`:`<td><select data-i="${i}" data-k="parentKey" aria-label="Parent"><option value="">None</option>${order.filter(j=>j!==i).map(j=>`<option value="${esc(rows[j].key)}">${esc(rows[j].name)}</option>`).join('')}</select></td>`}
  <td><select data-i="${i}" data-k="motion" aria-label="Motion"><option value="rigid">Rigid</option><option value="light">Light sway</option><option value="sway">Sway</option><option value="breath">Breathing (PNGTuber+)</option></select></td></tr>`}).join('');
  for(const s of document.querySelectorAll('#list select'))s.value=rows[s.dataset.i][s.dataset.k]??'';
  showViews();
  $('#count').textContent=countText();
  arrRender();
}
$('#list').addEventListener('change',e=>{const t=e.target,i=t.dataset.i,k=t.dataset.k;if(i==null)return;
  const r=rows[i];if(!r)return;if(k==='on'){r.on=t.checked;t.closest('tr').classList.toggle('off',!r.on);$('#count').textContent=countText()}
  else if(k==='name'){r.name=t.value;r.edited=true;render()}
  else if(k==='parentKey'){const v=t.value||null;
    // refuse loops (a part cannot hang from its own child)
    const byKey=new Map(rows.map(x=>[x.key,x]));let p=byKey.get(v),loop=false;while(p){if(p===r){loop=true;break}p=byKey.get(p.parentKey)}
    if(loop){t.value=r.parentKey||'';status('That would make a loop: "'+r.name+'" is already above that part.');return}
    r.parentKey=v}
  else if(k==='motion')r.motion=t.value;else r[k]=+t.value});
$('#rig').addEventListener('change',()=>{rig();render();if(arrOn())arrCheckSoon()});
try{if(localStorage.getItem('p2p_v')!=='3'){localStorage.removeItem('p2p_mode');localStorage.setItem('p2p_v','3')}}catch(e){}
$('#clipsep').addEventListener('change',()=>rebuild(true));
// "Fill gaps under soft edges": one setting, shown in the export bar and in Update art
for(const id of ['#seamfix','#seamfix2'])$(id).addEventListener('change',e=>{const on=e.target.checked;$('#seamfix').checked=$('#seamfix2').checked=on;
  try{localStorage.setItem('p2p_seam',on?'1':'0')}catch(err){}rebuild(true)});
try{$('#seamfix').checked=$('#seamfix2').checked=localStorage.getItem('p2p_seam')==='1'}catch(e){}
$('#mpad').addEventListener('change',()=>rebuild());
$('#morder').addEventListener('change',()=>{if(rows.length)render()});
let again=false;
function rebuild(reset){if(!doc)return;if(reset)rows=[];if(busy){again=true;return}
  busy=true;lock(true);build().catch(e=>{console.error(e);status('Failed: '+e.message)}).finally(()=>{busy=false;lock(false);if(again){again=false;rebuild()}})}
function lock(on){for(const id of ['zipAll','zipPng'])$('#'+id).disabled=on}
$('#target').addEventListener('change',()=>{FLOW.target=$('#target').value;if(FLOW.target==='remix'&&!FLOW.mode)FLOW.mode='new';chooserUI();targetUI();if(rows.length)render()});
function targetUI(){const rx=$('#target').value==='remix';$('#zipAll').textContent=rx?(RXF?'Download updated .pngRemix':'Download .pngRemix'):'Download ZIP for PNGTuber+';
  $('#afterPT').hidden=rx;$('#afterRX').hidden=!rx}
try{for(const id of ['mode','target','rig','morder','mfps','mpad']){const el=$('#'+id),v=localStorage.getItem('p2p_'+id);if(v!==null&&(el.tagName!=='SELECT'||[...el.options].some(o=>o.value===v)))el.value=v;
  $('#'+id).addEventListener('change',()=>{try{localStorage.setItem('p2p_'+id,$('#'+id).value)}catch(e){}})}}catch(e){}
targetUI();
function rigFull(){return $('#rig').value==='full'}
function rig(){if(rigFull())autoRig(rows,$('#mode').value==='rig');else{eyesOnly(rows);if(arrOn())arrUpdate(rows);else for(const r of rows)r.arrEye=false}for(const r of rows)if(r.pivotFix)r.pivot=r.pivotFix;$('#tbl').classList.toggle('norig',!rigFull())}
// "Eyes and mouth only": no parents except iris/pupil -> its sclera (which clips it); each part's anchor at its own centre
function eyesOnly(rows){
  const folders=new Map();
  for(const r of rows){r.parentKey=null;r.motion='rigid';r.isMainHead=false;r.pivot=r.geo&&r.geo.n?attach(r.geo,r.geo.cx,r.geo.cy,null):null;
    if(r.eyeFolder){if(!folders.has(r.eyeFolder.id))folders.set(r.eyeFolder.id,{...r.eyeFolder,parentKey:null});r.parentKey='@'+r.eyeFolder.id}
    if(r.clipOfKey)r.parentKey=r.clipOfKey}
  globalThis.__eyeFolders=folders;
}
$('#tr').addEventListener('change',()=>{for(const r of rows)if(!r.edited)r.name=nameFor(r.orig);render()});
$('#mode').addEventListener('change',()=>rebuild(true));
$('#size').addEventListener('change',()=>{if(rows.length)$('#count').textContent=countText()});
function sizeOptions(){const sel=$('#size'),cur=sel.value||'1';
  sel.innerHTML=[1,.75,.5,.375,.25].map(f=>`<option value="${f}">${+(f*100).toFixed(1)}% · ${Math.round(W*f)} × ${Math.round(H*f)} px</option>`).join('');
  sel.value=cur;if(!sel.value)sel.value='1'}
async function finalRows(){
  const sel=rows.filter(r=>r.on);const out=[];const names=new Set();let done=0;
  const prog=p=>p.then(v=>{status('Making PNGs … '+(++done)+' of '+sel.length+' done');return v});
  try{
  for(let i=0;i<sel.length;i++){const r=sel[i];
    let f=String(i+1).padStart(2,'0')+'_'+safe(r.name)+'.png';while(names.has(f))f=f.replace(/\.png$/,'_.png');names.add(f);
    // PNGTuber+ has no folders: parts of an eye folder hide while blinking
    if(r.anim){const {sc,OW,OH}=sizeNow(),st=mouthStrip(r,sc);
      out.push({file:f,png:prog((await pngOf(st.cv)).p),talk:r.talk||(arrOn()&&r.arrTalk)||0,blink:r.blink||(arrOn()&&r.arrBlink)||0,z:arrOn()?arrNodeZ(r.key):i,ord:arrOn()?arrZIdx().get(r.key):i,row:r,frames:st.n,
        center:[(r.crop.x+r.crop.w/2)*sc-OW/2,(r.crop.y+r.crop.h/2)*sc-OH/2]});free(st.cv);continue}
    // a part inside a folder that shows only with eyes open/closed or silent/talking gets that setting itself
    const A=arrOn();out.push({file:f,png:prog((await fullPng(r)).p),talk:r.talk||(A&&r.arrTalk)||0,blink:r.blink||(r.eyeFolder?1:0)||(A&&r.arrBlink)||0,z:A?arrNodeZ(r.key):i,ord:A?arrZIdx().get(r.key):i,row:r});}
  }finally{freeOut()}
  // PNGs are encoded in parallel by the workers
  for(const o of out)o.png=await o.png;
  return out;
}
function dl(blob,name){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;document.body.append(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},4000)}
$('#zipAll').addEventListener('click',()=>guard(exportMain));
$('#zipPng').addEventListener('click',()=>guard(exportPng));
async function guard(fn){if(busy)return status('Still building the parts, try again in a moment.');
  busy=true;lock(true);try{await fn()}catch(e){console.error(e);status('Download failed: '+(e&&e.message||e)+' — please send this message to get it fixed.')}finally{busy=false;lock(false)}}
async function exportMain(){
  if($('#target').value==='remix'&&RXF){const sel=rows.filter(r=>r.on);if(!sel.length)return status('No new parts selected.');
    status('Adding '+sel.length+' parts …');dl(await mergeRemix(sel),RXF.name);
    status('Done. '+RXF.name+' now also holds '+sel.length+' new parts; nothing that was already in it was changed.');
    RXF=null;$('#rxinfo').textContent='The file was updated and downloaded. Load the new file again to add more.';targetUI();if(rows.length)render();return}
  if($('#target').value==='remix'){const model=safe($('#model').value);const sel=rows.filter(r=>r.on);if(!sel.length)return status('No parts selected.');
    status('Creating .pngRemix …');dl(await remixFile(sel),model+'.pngRemix');status('Done. '+model+'.pngRemix holds '+sel.length+' parts.');return}
  const model=safe($('#model').value);const fr=await finalRows();if(!fr.length)return status('No parts selected.');
  if(!rigFull()){const T=arrOn()?arrTree(fr.map(r=>r.row)):folderTree(fr.map(r=>r.row)),png=await blank();globalThis.__tree=T;
    for(const n of T.nodes.values())fr.push({file:'folder_'+safe(nameFor(n.name))+'_'+n.key.replace(/\W/g,'')+'.png',png,talk:0,blink:0,
      z:arrOn()?n.zrel||0:Math.max(0,Math.ceil(n.ord)),ord:n.ord,row:{key:n.key,pivot:n.pivot,parentKey:n.parentKey,name:nameFor(n.name)},folder:true})
    // Arrange: sprites in tree order (parents first), so equal Z keeps the tree order
    if(arrOn())fr.sort((a,b)=>a.ord-b.ord)}
  else globalThis.__tree=null;
  status('Creating ZIP …');
  const files=fr.map(r=>({name:model+'/'+r.file,data:r.png}));
  files.push({name:model+'.save',data:new TextEncoder().encode(makeSave(fr,model))});
  dl(zip(files),model+'_PNGTuberPlus.zip');status('Done. The ZIP contains '+fr.filter(r=>!r.folder).length+' PNGs + '+model+'.save.');
}
async function exportPng(){
  const model=safe($('#model').value);const fr=await finalRows();if(!fr.length)return;
  dl(zip(fr.map(r=>({name:model+'/'+r.file,data:r.png}))),model+'_PNG.zip');status('Done. The ZIP contains '+fr.length+' PNGs.');
}
$('#rxfile').addEventListener('change',async e=>{const f=e.target.files[0];if(!f)return;
  try{loadRemix(await f.arrayBuffer(),f.name);$('#target').value='remix';FLOW.target='remix';FLOW.mode='add';
    $('#rxinfo').textContent=f.name+': '+RXF.sprites.length+' sprites. Parts of the PSD that are not in it yet are ticked; only those are added.';
    if(rows.length){matchRemix(rows);render();$('#rxinfo').textContent+=' Matched '+rows.filter(r=>r.rx).length+' of '+rows.length+' parts.'}targetUI();showViews()}
  catch(err){console.error(err);RXF=null;$('#rxinfo').textContent='Could not read '+f.name+': '+err.message;targetUI()}
  e.target.value=''});
const drop=$('#drop');
$('#file').addEventListener('change',e=>{if(e.target.files[0])openFile(e.target.files[0]);e.target.value=''});
['dragenter','dragover'].forEach(t=>drop.addEventListener(t,e=>{e.preventDefault();drop.classList.add('hot')}));
['dragleave','drop'].forEach(t=>drop.addEventListener(t,e=>{e.preventDefault();drop.classList.remove('hot')}));
drop.addEventListener('drop',e=>{const f=e.dataTransfer.files[0];if(f)openFile(f)});
// "How to use" steps: folded by default so the drop box is near the top; open/closed is remembered
for(const [id,k] of [['#how','p2p_how'],['#appguide','p2p_appguide']])try{const how=$(id);how.open=localStorage.getItem(k)==='1';how.addEventListener('toggle',()=>{try{localStorage.setItem(k,how.open?'1':'0')}catch(e){}})}catch(e){}

// ===== One drop zone: what to make =====
// PSD -> Export for PNGTuber+ or PNGTube Remix; Remix -> New model / Update art / Add new layers.
// .pngRemix -> Merge with another model / Update art from a PSD. The PSD is read and its parts built while
// the choice is made (parts do not depend on the target), so nothing waits after a click.
const FLOW={target:null,mode:null,psd:null};
let UPM=null,UP=null,MA=null,MB=null;
function pressed(sel,attr,val){for(const b of document.querySelectorAll(sel))b.setAttribute('aria-pressed',String(b.dataset[attr]===val))}
function chooserUI(){
  pressed('#stepTarget .choice','target',FLOW.target);pressed('#stepMode .choice','mode',FLOW.mode);
  $('#stepMode').hidden=FLOW.target!=='remix';
  $('#needRx').hidden=!(FLOW.target==='remix'&&FLOW.mode==='add');
  $('#needUp').hidden=!(FLOW.target==='remix'&&FLOW.mode==='update')||!!(UPM&&UPM.fromDrop);
}
// which result area is shown
function showViews(){
  const ready=!!(doc&&rows.length),t=FLOW.target,m=FLOW.mode;
  $('#out').hidden=!(ready&&(t==='pt'||(t==='remix'&&(m==='new'||(m==='add'&&RXF)))));
  const up=t==='remix'&&m==='update';
  $('#upd').hidden=!(up&&ready&&UPM&&UP);
  if(up&&ready&&UPM&&!UP&&!busy)runUpdate();
  $('#mrg').hidden=!(FLOW.mode==='merge'&&MA&&MB);
}
function resetFlow(){FLOW.target=FLOW.mode=null;RXF=null;UPM=null;UP=null;MA=MB=null;
  for(const id of ['#out','#upd','#mrg','#stepRemix','#needB','#needPsd'])$(id).hidden=true}
async function openFile(f){
  if(busy)return status('Still working on the last file, try again in a moment.');
  if(/\.pngremix$/i.test(f.name)){
    resetFlow();freeLayers();doc=null;rows=[];
    try{MA=KIT.loadModel(await f.arrayBuffer(),f.name)}catch(e){MA=null;status('Failed: '+e.message);return}
    $('#choose').hidden=false;$('#stepTarget').hidden=true;$('#stepMode').hidden=true;$('#stepRemix').hidden=false;
    $('#rxName').textContent=f.name+' · '+MA.sprites.filter(s=>!s.folder).length+' parts';pressed('#stepRemix .choice','rmode','');
    $('#meta').textContent='';status('Pick what to do with '+f.name+'.');return}
  if(!/\.(psd|psb)$/i.test(f.name))return status('Please drop a .psd, .psb or .pngRemix file.');
  // a model dropped first, then "Update art from a PSD": keep the model and go straight to updating
  const keepUpd=FLOW.mode==='update'&&UPM&&UPM.fromDrop;
  if(!keepUpd){resetFlow();const t=null;FLOW.target=t}
  else{FLOW.target='remix';UP=null}
  $('#choose').hidden=false;$('#stepTarget').hidden=keepUpd;$('#stepRemix').hidden=!keepUpd;$('#fileName').textContent='· '+f.name;
  chooserUI();
  await load(f);
  showViews();
}
for(const b of document.querySelectorAll('#stepTarget .choice'))b.addEventListener('click',()=>{
  FLOW.target=b.dataset.target;$('#target').value=FLOW.target;try{localStorage.setItem('p2p_target',FLOW.target)}catch(e){}
  if(FLOW.target==='pt'){FLOW.mode='new';RXF=null}else if(!FLOW.mode)FLOW.mode=null;
  chooserUI();targetUI();if(rows.length)render();showViews();
  if(FLOW.target==='remix'&&!FLOW.mode)$('#stepMode').scrollIntoView({block:'nearest',behavior:'smooth'})});
for(const b of document.querySelectorAll('#stepMode .choice'))b.addEventListener('click',()=>{
  FLOW.mode=b.dataset.mode;if(FLOW.mode!=='add')RXF=null;if(FLOW.mode!=='update'){UPM=null;UP=null}
  chooserUI();targetUI();if(rows.length)render();showViews()});
$('#upfile').addEventListener('change',async e=>{const f=e.target.files[0];if(!f)return;e.target.value='';
  try{UPM=KIT.loadModel(await f.arrayBuffer(),f.name);UP=null;$('#upinfo').textContent=f.name+': '+UPM.sprites.filter(s=>s.imgId).length+' sprites with pictures.';showViews()}
  catch(err){UPM=null;$('#upinfo').textContent='Could not read '+f.name+': '+err.message}});
// started from a dropped .pngRemix
for(const b of document.querySelectorAll('#stepRemix .choice'))b.addEventListener('click',()=>{
  const m=b.dataset.rmode;pressed('#stepRemix .choice','rmode',m);
  $('#needB').hidden=m!=='merge';$('#needPsd').hidden=m!=='update';
  if(m==='update'){FLOW.mode='update';FLOW.target='remix';UPM=MA;UPM.fromDrop=true;UP=null;$('#mrg').hidden=true}
  else{FLOW.mode='merge';UPM=null;$('#upd').hidden=true;showViews()}});
$('#uppsd').addEventListener('change',e=>{const f=e.target.files[0];e.target.value='';if(f){FLOW.mode='update';openFile(f)}});
$('#mfile').addEventListener('change',async e=>{const f=e.target.files[0];if(!f)return;e.target.value='';
  try{MB=KIT.loadModel(await f.arrayBuffer(),f.name);FLOW.mode='merge';mergeTree();showViews()}catch(err){MB=null;status('Failed: '+err.message)}});

// ===== Update art in a rigged model =====
async function decodePng(bytes){
  const bm=await createImageBitmap(new Blob([bytes],{type:'image/png'})),c=cnv(bm.width,bm.height);c.getContext('2d').drawImage(bm,0,0);bm.close();
  const rgba=c.getContext('2d').getImageData(0,0,c.width,c.height).data,a=new Uint8Array(c.width*c.height);for(let i=0;i<a.length;i++)a[i]=rgba[i*4+3];
  return {cv:c,w:c.width,h:c.height,rgba,a}}
function pixels(c){const rgba=c.getContext('2d').getImageData(0,0,c.width,c.height).data,a=new Uint8Array(c.width*c.height);for(let i=0;i<a.length;i++)a[i]=rgba[i*4+3];return {rgba,a}}
// a part (canvas img covering doc rect crop) at scale s, on whole pixels; theta (radians): turned like appImage
function raster(img,crop,s,theta,fx=0,fy=0){
  let c,x,y;
  if(theta){const cs=Math.cos(theta),sn=Math.sin(theta),pts=[[crop.x,crop.y],[crop.x+crop.w,crop.y],[crop.x,crop.y+crop.h],[crop.x+crop.w,crop.y+crop.h]].map(([X,Y])=>[s*(cs*X+sn*Y),s*(-sn*X+cs*Y)]);
    const X0=Math.floor(Math.min(...pts.map(p=>p[0]))),Y0=Math.floor(Math.min(...pts.map(p=>p[1]))),X1=Math.ceil(Math.max(...pts.map(p=>p[0]))),Y1=Math.ceil(Math.max(...pts.map(p=>p[1])));
    c=cnv(Math.max(1,X1-X0),Math.max(1,Y1-Y0));const g=c.getContext('2d');g.imageSmoothingQuality='high';
    g.setTransform(s*cs,-s*sn,s*sn,s*cs,s*(cs*crop.x+sn*crop.y)-X0+fx,s*(-sn*crop.x+cs*crop.y)-Y0+fy);g.drawImage(img,0,0);x=X0;y=Y0}
  else if(Math.abs(s-1)<1e-6){c=img;x=crop.x;y=crop.y}
  else{const w=Math.max(1,Math.round(crop.w*s)),h=Math.max(1,Math.round(crop.h*s));
    if(s<1)c=shrink(img,w,h);else{c=cnv(w,h);const g=c.getContext('2d');g.imageSmoothingQuality='high';g.drawImage(img,0,0,w,h)}
    x=Math.round(crop.x*s);y=Math.round(crop.y*s)}
  return Object.assign({cv:c,x,y,w:c.width,h:c.height},pixels(c))}
// the part drawn without (or with) its clipping layers, full size: {img,crop}
function variantOf(r,withClips){const p=r.partRef;if(!p||!p.clips)return null;const vis=p.clips.filter(c=>!c.hidden);if(!vis.length)return null;
  setArea([p.node,...vis]);const cv=mk();drawNode(p.node,withClips?vis:[],cv.getContext('2d'));dropLayerCanvases();return {img:cv,crop:{x:OX,y:OY,w:cv.width,h:cv.height}}}
const rowNames=r=>[r.orig,r.name,r.partRef?r.partRef.name:'',r.path.concat(r.orig).join(' '),r.path.concat(r.partRef?r.partRef.name:r.orig).join(' ')];
// best place and variant for one picture, from one PSD row
function fitRow(old,r,s,theta){
  const tries=[];
  if(r.anim)return null;
  // placed by the unfilled picture (if gaps were filled); the filled one is swapped in after
  tries.push({img:r.raw?r.raw.img:r.img,crop:r.raw?r.raw.crop:r.crop,label:'',raw:!!r.raw});
  // the same layer with/without its clipping layers: the one whose colours match the old picture wins
  if(r.nclip&&!$('#clipsep').checked){const v=variantOf(r,false);if(v)tries.push({...v,label:'without its clipping layers'})}
  let best=null;const made=[];
  // an appendage made by this tool from the same drawing: make its picture exactly as the export did
  if(theta&&r.append&&r.app&&Math.abs(r.app.theta-theta)<.001){const c=appImage(r,s);
    if(c.width===old.w&&c.height===old.h){const ra=Object.assign({cv:c,x:0,y:0,w:c.width,h:c.height},pixels(c)),al=KIT.align(old,ra);
      if(al&&al.x0===0&&al.y0===0&&al.sim>.98)return {ra,al,cd:KIT.colourDiff(old,ra,0,0),score:al.sim,label:'',fit:al.sim}}
    free(c)}
  for(const t of tries){const ra=raster(t.img,t.crop,s,theta);made.push(ra.cv,t.img);const al=KIT.align(old,ra);if(!al)continue;
    const cd=KIT.colourDiff(old,ra,al.x0,al.y0);const sc=al.sim-Math.min(cd,60)/600;
    if(!best||sc>best.score)best={ra,al,cd,score:sc,label:t.label,fit:al.sim,t}}
  // a turned picture lands between pixels: try quarter-pixel shifts around the best place
  if(theta&&best){const t=best.t;
    for(const fy of [-.5,-.25,0,.25,.5])for(const fx of [-.5,-.25,0,.25,.5]){if(!fx&&!fy)continue;
      const ra=raster(t.img,t.crop,s,theta,fx,fy);made.push(ra.cv);
      for(const dy of [-1,0,1])for(const dx of [-1,0,1]){const x0=best.al.x0+dx,y0=best.al.y0+dy,sm=KIT.simAt(old,ra,x0,y0);
        if(sm>best.al.sim+1e-6)best={...best,ra,al:{x0,y0,sim:sm},fit:sm}}}}
  // canvases made here (scaled or turned copies, variants) are freed, except the one the best fit uses
  if(best&&best.t&&best.t.raw&&!theta){
    // the filled picture cut to the unfilled box, so it lands on exactly the same pixels (the old picture has that size)
    const R=r.raw.crop,fc=cnv(R.w,R.h);fc.getContext('2d').drawImage(r.img,r.crop.x-R.x,r.crop.y-R.y);
    const ra=raster(fc,R,s,0);made.push(best.ra.cv,fc);best={...best,ra}}
  for(const c of new Set(made))if(c!==r.img&&!(r.raw&&c===r.raw.img)&&(!best||c!==best.ra.cv))free(c);
  return best}
// animated mouth strip: each frame cell gets the mouth shape that fits it best
function fitMouth(old,hf,r,s){
  const cw=Math.floor(old.w/hf),cands=r.frames.map(f=>raster(f.cv,r.crop,s,0));const cells=[];let sum=0;
  for(let k=0;k<hf;k++){
    const a=new Uint8Array(cw*old.h),rgba=new Uint8ClampedArray(cw*old.h*4);
    for(let y=0;y<old.h;y++){a.set(old.a.subarray(y*old.w+k*cw,y*old.w+k*cw+cw),y*cw);rgba.set(old.rgba.subarray((y*old.w+k*cw)*4,(y*old.w+k*cw+cw)*4),y*cw*4)}
    const cell={w:cw,h:old.h,a,rgba};let best=null;
    if(!a.some(v=>v>8)){cells.push(null);sum+=1;continue}  // an empty cell stays empty
    cands.forEach((ra,j)=>{const al=KIT.align(cell,ra);if(!al)return;const cd=KIT.colourDiff(cell,ra,al.x0,al.y0),sc=al.sim-Math.min(cd,60)/600;
      if(!best||sc>best.score)best={j,ra,al,score:sc,fit:al.sim}});
    cells.push(best);sum+=best?best.fit:0}
  return {cells,cw,fit:sum/hf,cands}}
function composeEntry(E){
  const c=cnv(E.old.w,E.old.h),g=c.getContext('2d');
  if(E.mouth){E.mouth.cells.forEach((b,k)=>{if(!b)return;g.save();g.beginPath();g.rect(k*E.mouth.cw,0,E.mouth.cw,E.old.h);g.clip();
      g.drawImage(b.ra.cv,k*E.mouth.cw+b.ra.x-b.al.x0,b.ra.y-b.al.y0);g.restore()})}
  else g.drawImage(E.best.ra.cv,E.best.ra.x-E.best.al.x0,E.best.ra.y-E.best.al.y0);
  return c}
function diffCanvas(a,b){const w=a.width,h=a.height,A=a.getContext('2d').getImageData(0,0,w,h).data,B=b.getContext('2d').getImageData(0,0,w,h).data;
  const c=cnv(w,h),g=c.getContext('2d'),D=g.createImageData(w,h);
  for(let i=0;i<w*h*4;i+=4){const d=Math.max(Math.abs(A[i]*A[i+3]-B[i]*B[i+3]),Math.abs(A[i+1]*A[i+3]-B[i+1]*B[i+3]),Math.abs(A[i+2]*A[i+3]-B[i+2]*B[i+3]))/255,v=Math.min(255,Math.max(d,Math.abs(A[i+3]-B[i+3]))*4);
    D.data[i]=v;D.data[i+1]=v*.75;D.data[i+2]=v;D.data[i+3]=255}
  g.putImageData(D,0,0);return c}
function thumbUrl(c,side=96){const k=Math.min(1,side/Math.max(c.width,c.height)),t=cnv(Math.max(1,Math.round(c.width*k)),Math.max(1,Math.round(c.height*k)));
  const g=t.getContext('2d');g.imageSmoothingQuality='high';g.drawImage(c,0,0,t.width,t.height);const u=t.toDataURL();free(t);return u}
// the global import scale (the art may have been made smaller in Remix or with Output size)
function guessScale(list){
  const v=[];
  for(const E of list){if(E.kind!=='plain'||!E.cands.length||E.cands[0].score<3)continue;const r=E.cands[0].row,o=E.old;
    const rw=o.w/r.crop.w,rh=o.h/r.crop.h;if(Math.abs(rw-rh)/Math.max(rw,rh)<.03)v.push((rw+rh)/2);
    const fw=o.w/W,fh=o.h/H;if(Math.abs(fw-fh)/Math.max(fw,fh)<.005&&fw<=1.01)v.push((fw+fh)/2)}
  if(!v.length)return 1;v.sort((a,b)=>a-b);const m=v[v.length>>1];if(Math.abs(m-1)<.03)return 1;
  // this tool's output sizes (and common import sizes): small parts round their size, so snap when close
  for(const f of [.75,.5,.375,.25,1/3,2/3])if(Math.abs(m-f)/f<.015)return f;
  return m}
async function runUpdate(){
  if(busy)return;busy=true;lock(true);$('#upGo').disabled=true;
  try{
    status('Matching the pictures of '+UPM.fileName+' to the PSD …');
    const byImg=new Map();
    for(const s of UPM.sprites){if(!s.imgId||!UPM.images.has(s.imgId))continue;if(!byImg.has(s.imgId))byImg.set(s.imgId,[]);byImg.get(s.imgId).push(s)}
    const list=[];
    for(const [id,sps] of byImg){const s=sps[0],img=UPM.images.get(id),bytes=KIT.get(img,'runtime_texture');
      if(!bytes||bytes[0]!=='bytes'||!bytes[1].length)continue;
      const kind=s.gif?'gif':s.hframes>1||s.lipsync?'mouth':s.type==='WiggleApp'?'app':'plain';
      const old=await decodePng(bytes[1]);
      const pool=rows.filter(r=>kind==='mouth'?!!r.anim:!r.anim);
      const cands=pool.map(r=>({row:r,score:KIT.nameScore(sps.flatMap(x=>[x.name,x.path?x.path.split(' / ').pop()+' '+x.name:'']).concat(s.imgName),rowNames(r))})).filter(c=>c.score>0).sort((a,b)=>b.score-a.score);
      if(kind==='mouth'&&!cands.length&&pool.length===1)cands.push({row:pool[0],score:1});
      list.push({id,sprites:sps,kind,old,cands,row:null,on:false})}
    const s=guessScale(list);UP={list,scale:s};
    let i=0;
    for(const E of list){status('Placing picture '+(++i)+' of '+list.length+' …');await new Promise(r=>setTimeout(r,0));
      if(E.kind==='gif'){E.note='Animated GIF/APNG: kept';continue}
      const top=E.cands.length?E.cands[0].score:0;fitEntry(E,E.cands.filter(c=>c.score===top).map(c=>c.row));
      // the name gave no good fit (CSP names like "Layer 3 Copy" repeat): try every layer by shape
      if(E.fit<.9){const was=E.row,wasFit=E.fit,pool=rows.filter(r=>E.kind==='mouth'?!!r.anim:!r.anim&&r!==was);
        const b=bestByShape(E,pool);if(b&&b.fit>wasFit+.02){fitEntry(E,[b.row]);E.byShape=true;
          // found by shape only (the names differ): ticked only when it fits really well
          if(E.fit<.9)E.on=false}else if(was)fitEntry(E,[was])}}
    renderUpdate();
    const n=list.filter(E=>E.on).length;status(n+' of '+list.length+' pictures will be replaced. Check the list, then download.');
  }catch(e){console.error(e);status('Failed: '+e.message)}
  finally{busy=false;lock(false);$('#upGo').disabled=false;showViews()}
}
// fit one entry from the given rows (first the best)
function fitEntry(E,rowsToTry){
  E.best=null;E.mouth=null;E.row=null;E.fit=0;E.label='';if(E.newCv){free(E.newCv);E.newCv=null}
  const s=UP.scale;
  for(const r of rowsToTry){
    if(E.kind==='mouth'){if(!r.anim)continue;const m=fitMouth(E.old,E.sprites[0].hframes,r,s);if(!E.mouth||m.fit>E.mouth.fit){E.mouth=m;E.row=r;E.fit=m.fit}continue}
    const b=fitRow(E.old,r,s,E.kind==='app'?E.sprites[0].angle*Math.PI/180:0);
    if(b&&(!E.best||b.score>E.best.score)){E.best=b;E.row=r;E.fit=b.fit;E.label=b.label}}
  E.on=!!E.row&&E.fit>=.75;E.status=!E.row?'keep':E.fit>=.9?'good':E.fit>=.75?'check':'keep';
  if(E.row){E.newCv=composeEntry(E);const d=diffCanvas(E.old.cv,E.newCv);E.diffUrl=thumbUrl(d);free(d);E.newUrl=thumbUrl(E.newCv);
    // the copies used for placing are not needed any more
    const keep=new Set(rows.flatMap(r=>[r.img,r.raw&&r.raw.img,...(r.frames||[]).map(f=>f.cv)]));
    const used=E.mouth?E.mouth.cands.map(c=>c.cv):[E.best.ra.cv];for(const c of used)if(!keep.has(c))free(c);
    E.best=E.best&&{al:E.best.al,fit:E.best.fit,label:E.best.label};if(E.mouth)E.mouth={fit:E.mouth.fit,cw:E.mouth.cw,cells:E.mouth.cells.map(b=>b&&{j:b.j,fit:b.fit})}}
  E.oldUrl=E.oldUrl||thumbUrl(E.old.cv)}
// quick shape-only pick among many layers (alpha at a small size first), then the full fit on the winner
function bestByShape(E,pool){let best=null;
  for(const r of pool){if(E.kind==='mouth')continue;
    const src=r.raw||r,ra=raster(src.img,src.crop,UP.scale,E.kind==='app'?E.sprites[0].angle*Math.PI/180:0),al=KIT.align(E.old,ra);if(ra.cv!==src.img)free(ra.cv);
    if(al&&(!best||al.sim>best.fit))best={row:r,fit:al.sim}}
  return best}
let upView="new";
function renderUpdate(){
  const L=UP.list,S=UP.scale;
  $('#upScale').textContent=S===1?'Same size as the PSD':'Pictures were imported at '+Math.round(S*1000)/10+'% of the PSD';
  $('#upList').innerHTML=L.map((E,i)=>{
    const names=E.sprites.map(s=>esc(s.name)).join(', '),path=E.sprites[0].path?esc(E.sprites[0].path)+' › ':'';
    const pool=rows.map((r,j)=>({r,j})).filter(({r})=>E.kind==='mouth'?!!r.anim:!r.anim);
    const opts=`<option value="">Keep the old picture</option>`+pool.map(({r,j})=>`<option value="${j}" ${E.row===r?'selected':''}>${esc(r.orig)}${r.path.length?' ('+esc(r.path.join(' › '))+')':''}</option>`).join('');
    const pct=E.row?Math.round(E.fit*100)+'%':'';
    const badge=E.kind==='gif'?'<span class="badge2 b-keep">GIF kept</span>':E.status==='good'?`<span class="badge2 b-good">Good fit ${pct}</span>`:E.status==='check'?`<span class="badge2 b-check">Check it ${pct}</span>`:`<span class="badge2 b-keep">${E.row?'Low fit '+pct+' · old kept':'No layer · old kept'}</span>`;
    const url=upView==='old'||!E.row?E.oldUrl:upView==='diff'?E.diffUrl:E.newUrl;
    const kind=(E.kind==='mouth'?' · animated mouth, '+E.sprites[0].hframes+' frames':E.kind==='app'?' · appendage':'')+(E.byShape&&E.row?' · <b>matched by shape</b>':'');
    return `<tr class="${E.on?'':'off'}"><td><input type="checkbox" data-u="${i}" ${E.on?'checked':''} ${E.row?'':'disabled'} aria-label="Replace ${names}"></td>
      <td><img class="pv${upView==='diff'&&E.row?' diff':''}" src="${url}" data-big="${i}" alt=""></td>
      <td><b>${names}</b><small>${path}${E.old.w} × ${E.old.h} px${kind}${E.label?' · <b>'+E.label+'</b>':''}</small></td>
      <td>${E.kind==='gif'?'<small>Not in the PSD</small>':`<select class="pick" data-p="${i}" aria-label="PSD layer for ${names}">${opts}</select>`}</td><td>${badge}</td></tr>`}).join('');
  const n=L.filter(E=>E.on).length;$('#upCount').textContent=n+' of '+L.length+' pictures will be replaced';
  showViews()}
for(const b of document.querySelectorAll('#upd .seg button'))b.addEventListener('click',()=>{upView=b.dataset.view;pressed('#upd .seg button','view',upView);if(UP)renderUpdate()});
$('#upList').addEventListener('change',e=>{const t=e.target;
  if(t.dataset.u!=null){UP.list[+t.dataset.u].on=t.checked;renderUpdate();return}
  if(t.dataset.p!=null){const E=UP.list[+t.dataset.p];
    E.byShape=false;if(t.value===''){fitEntry(E,[]);E.on=false}else{status('Placing …');fitEntry(E,[rows[+t.value]]);status('')}
    renderUpdate()}});
$('#upList').addEventListener('click',e=>{const i=e.target.dataset&&e.target.dataset.big;if(i==null)return;const E=UP.list[+i];
  const c=upView==='old'||!E.row?E.old.cv:upView==='diff'?diffCanvas(E.old.cv,E.newCv):E.newCv;
  $('#bigI').src=c.toDataURL();$('#bigT').textContent=E.sprites[0].name+' · '+(upView==='old'?'Old':upView==='diff'?'Difference':'New');$('#bigI').style.background=upView==='diff'?'#000':'';$('#big').showModal()});
$('#bigX').addEventListener('click',()=>$('#big').close());
$('#upGo').addEventListener('click',()=>guard(async()=>{
  const sel=UP.list.filter(E=>E.on&&E.newCv);if(!sel.length)return status('No pictures ticked.');
  status('Making '+sel.length+' pictures …');const repl=new Map();
  const ps=[];for(const E of sel)ps.push((await pngOf(E.newCv)).p.then(b=>repl.set(E.id,b)));await Promise.all(ps);
  const {root,replaced}=KIT.swapImages(UPM,repl);
  dl(gdEncode(root),UPM.fileName);
  status('Done. '+UPM.fileName+': '+replaced+' pictures replaced; everything else is unchanged.')}));

// ===== Merge two models =====
function mergeTree(){
  const B=MB,kids=new Map();for(const s of B.sprites){const p=B.byId.has(s.pid)?s.pid:0;if(!kids.has(p))kids.set(p,[]);kids.get(p).push(s)}
  const li=s=>`<li><label class="chk"><input type="checkbox" data-m="${s.id}" checked> ${esc(s.name)}<span class="kind">${s.folder?'folder':s.type==='WiggleApp'?'appendage':s.hframes>1?'animated':''}</span></label>${kids.has(s.id)?'<ul>'+kids.get(s.id).map(li).join('')+'</ul>':''}</li>`;
  $('#mTree').innerHTML=(kids.get(0)||[]).map(li).join('');
  $('#mTitle').textContent='Parts of '+B.fileName+' (added to '+MA.fileName+')';
  // folder and name prefix follow the second model's file name unless they were typed in
  const base=MB.fileName.replace(/\.pngremix$/i,'');if(!$('#mFolder').dataset.typed)$('#mFolder').value=base;if(!$('#mPrefix').dataset.typed)$('#mPrefix').value=base+' - ';
  mergeCount()}
function mergeCount(){const n=document.querySelectorAll('#mTree input:checked').length;$('#mCount').textContent=n+' of '+MB.sprites.length+' parts will be added'}
$('#mTree').addEventListener('change',e=>{const t=e.target;if(!t.dataset.m)return;
  if(!t.checked)for(const c of t.closest('li').querySelectorAll('input'))c.checked=false;
  else{let p=t.closest('ul').closest('li');while(p){const c=p.querySelector(':scope>label input');if(c)c.checked=true;p=p.parentElement.closest('li')}}
  mergeCount()});
for(const id of ['#mFolder','#mPrefix'])$(id).addEventListener('input',e=>e.target.dataset.typed='1');
$('#mAll').addEventListener('click',()=>{for(const c of document.querySelectorAll('#mTree input'))c.checked=true;mergeCount()});
$('#mNone').addEventListener('click',()=>{for(const c of document.querySelectorAll('#mTree input'))c.checked=false;mergeCount()});
$('#mGo').addEventListener('click',()=>guard(async()=>{
  const inc=[...document.querySelectorAll('#mTree input:checked')].map(c=>+c.dataset.m);if(!inc.length)return status('No parts ticked.');
  const r=KIT.mergeModels(MA,MB,{include:inc,prefix:$('#mPrefix').value,folder:$('#mFolder').value.trim()||'Outfit 2'});
  const bad=KIT.check(r.root);if(bad.length)throw new Error('The merged file did not pass the check: '+bad.slice(0,3).join(', '));
  const name=MA.fileName.replace(/\.pngremix$/i,'')+'_merged.pngRemix';dl(gdEncode(r.root),name);
  status('Done. '+name+': '+r.added+' parts and '+r.images+' pictures added in the folder "'+($('#mFolder').value.trim()||'Outfit 2')+'".'+(r.droppedStates?' '+r.droppedStates+' extra state(s) of the second model were left out: the first model has fewer states.':''))}));

// ===== theme (shared with the other Hadi Works tools) =====
function themeUI(){pressed('.themes button','theme',document.documentElement.dataset.theme)}
for(const b of document.querySelectorAll('.themes button'))b.addEventListener('click',()=>{document.documentElement.dataset.theme=b.dataset.theme;try{localStorage.setItem('hw-theme',b.dataset.theme)}catch(e){}themeUI()});
themeUI();
