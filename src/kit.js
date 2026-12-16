// ===== Remix model kit: update the art of a rigged .pngRemix, merge two models =====
// Works on the tagged values of gdDecode/gdEncode (remix.js). Nothing is changed in place: the model's tree is
// cloned first, so a model can be used again.
const KIT=(()=>{
  const get=(d,key)=>{if(!d||d[0]!=='dict')return undefined;const e=d[1].find(([k])=>k&&k[1]===key);return e?e[1]:undefined};
  const set=(d,key,val)=>{const e=d[1].find(([k])=>k&&k[1]===key);if(e)e[1]=val;else d[1].push([['sn',key],val])};
  const num=t=>t&&(t[0]==='i'||t[0]==='f')?t[1]:0;
  const str=t=>t&&(t[0]==='s'||t[0]==='sn')?t[1]:'';
  // a number keeps the tag it had in the file (Remix saves some ids as floats)
  const setNum=(d,key,v)=>{const o=get(d,key);set(d,key,[o&&o[0]==='f'?'f':'i',v])};
  const clone=t=>{if(t===null||typeof t!=='object')return t;if(t instanceof Uint8Array)return t;return t.map(clone)};
  const pngSize=b=>{if(!b||b.length<24)return [0,0];const dv=new DataView(b.buffer,b.byteOffset);return [dv.getUint32(16),dv.getUint32(20)]};
  // name for matching: lower case, (tags) removed, _ - . as spaces
  const nrm=s=>String(s||'').toLowerCase().replace(/\(.*?\)|\[.*?\]/g,' ').replace(/[_\-.]+/g,' ').replace(/\s+/g,' ').trim();

  function loadModel(buf,fileName){
    const ab=buf instanceof ArrayBuffer?buf:buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength);
    let root;try{root=gdDecode(ab)}catch(e){throw new Error('This file could not be read as a .pngRemix ('+e.message+').')}
    if(!root||root[0]!=='dict')throw new Error('This does not look like a .pngRemix file.');
    const sa=get(root,'sprites_array'),im=get(root,'image_manager_data');
    if(!sa||sa[0]!=='arr')throw new Error('This .pngRemix has no sprite list.');
    const images=new Map();if(im&&im[0]==='arr')for(const x of im[1])images.set(num(get(x,'id')),x);
    const settings=get(root,'settings_dict'),stList=settings&&get(settings,'states');
    const stateCount=stList&&stList[0]==='arr'?stList[1].length:1;
    const sprites=sa[1].map((t,i)=>{
      const states=get(t,'states'),s0=states&&states[1]&&states[1][0];
      const imgId=num(get(t,'image_id')),img=images.get(imgId),bytes=img&&get(img,'runtime_texture');
      const [w,h]=bytes&&bytes[0]==='bytes'?pngSize(bytes[1]):[0,0];
      const g=k=>s0?get(s0,k):undefined;
      const gif=!!(img&&(get(img,'img_animated')===true||get(img,'is_apng')===true));
      return {t,i,name:str(get(t,'sprite_name')),id:num(get(t,'sprite_id')),pid:num(get(t,'parent_id')),
        type:str(get(t,'sprite_type'))||'Sprite2D',folder:g('folder')===true,imgId,imgName:img?str(get(img,'image_name')):'',w,h,
        hframes:Math.max(1,Math.round(num(g('hframes'))||1)),vframes:Math.max(1,Math.round(num(g('vframes'))||1)),
        lipsync:g('advanced_lipsync')===true,gif,angle:num(g('appendage_angle')),
        nstates:states&&states[1]?states[1].length:0}});
    const byId=new Map(sprites.map(s=>[s.id,s]));
    for(const s of sprites){const names=[];let p=byId.get(s.pid),guard=0;while(p&&guard++<60){names.unshift(p.name);p=byId.get(p.pid)}s.path=names.join(' / ')}
    return {fileName:fileName||'model.pngRemix',root,sa,im,images,sprites,byId,stateCount,version:str(get(root,'version'))};
  }

  // Replace picture bytes. repl: Map(imageId -> Uint8Array PNG). Everything else stays as it was.
  function swapImages(model,repl){
    const root=clone(model.root),im=get(root,'image_manager_data');let n=0;
    for(const x of im[1]){const id=num(get(x,'id'));if(repl.has(id)){set(x,'runtime_texture',['bytes',repl.get(id)]);n++}}
    return {root,replaced:n};
  }

  // Add the chosen sprites of model B (and their pictures) to model A, inside one new folder, with fresh ids.
  function mergeModels(A,B,opts={}){
    const root=clone(A.root),sa=get(root,'sprites_array'),im=get(root,'image_manager_data');
    const used=new Set([...A.sprites.map(s=>s.id),...A.images.keys(),0]);
    const rnd=opts.random||Math.random;
    const fresh=()=>{let v;do{v=1+Math.floor(rnd()*4294967294)}while(used.has(v));used.add(v);return v};
    const pick=opts.include?new Set(opts.include):null,take=B.sprites.filter(s=>!pick||pick.has(s.id));
    const sMap=new Map(),iMap=new Map();for(const s of take)sMap.set(s.id,fresh());
    const need=new Set();for(const s of take){const n=num(get(s.t,'normal_id'));if(s.imgId)need.add(s.imgId);if(n)need.add(n)}
    for(const id of need)if(B.images.has(id))iMap.set(id,fresh());
    // the new folder (a template folder sprite at the origin: its children keep their places)
    let folderId=0;
    if(opts.folder){folderId=fresh();const f=clone(REMIX_T.sprite),st=get(f,'states')[1][0];
      set(st,'folder',true);set(st,'position',V2(0,0));set(st,'offset',V2(0,0));set(st,'z_index',I(0));
      set(f,'sprite_name',['s',opts.folder]);setNum(f,'sprite_id',folderId);setNum(f,'parent_id',0);setNum(f,'image_id',0);
      sa[1].push(f)}
    const prefix=opts.prefix||'',maxStates=A.stateCount;let droppedStates=0;
    for(const s of take){
      const t=clone(s.t);
      setNum(t,'sprite_id',sMap.get(s.id));
      setNum(t,'parent_id',sMap.has(s.pid)?sMap.get(s.pid):folderId);
      if(s.imgId)setNum(t,'image_id',iMap.get(s.imgId)||0);
      const nid=num(get(t,'normal_id'));if(nid)setNum(t,'normal_id',iMap.get(nid)||0);
      const ik=num(get(t,'ik_target'));if(ik&&ik!==-1)setNum(t,'ik_target',sMap.get(ik)||-1);
      if(prefix)set(t,'sprite_name',['s',prefix+s.name]);
      const st=get(t,'states');
      if(st&&st[0]==='arr'&&st[1].length>maxStates){droppedStates=Math.max(droppedStates,st[1].length-maxStates);st[1]=st[1].slice(0,maxStates)}
      sa[1].push(t);
    }
    for(const [oldId,newId] of iMap){const x=clone(B.images.get(oldId));setNum(x,'id',newId);
      if(prefix){const nm=get(x,'image_name');if(nm)set(x,'image_name',['s',prefix+str(nm)])}
      im[1].push(x)}
    return {root,added:take.length,images:iMap.size,droppedStates,folderId};
  }

  // After writing: every id unique, every parent and picture exists
  function check(root){
    const sa=get(root,'sprites_array')[1],im=get(root,'image_manager_data')[1];
    const ids=sa.map(t=>num(get(t,'sprite_id'))),imgs=new Set(im.map(x=>num(get(x,'id'))));const sid=new Set(ids);
    const bad=[];
    if(sid.size!==ids.length)bad.push('duplicate sprite ids');
    if(imgs.size!==im.length)bad.push('duplicate image ids');
    for(const t of sa){const p=num(get(t,'parent_id')),i=num(get(t,'image_id'));
      if(p&&!sid.has(p))bad.push('missing parent for '+str(get(t,'sprite_name')));
      if(i&&!imgs.has(i))bad.push('missing picture for '+str(get(t,'sprite_name')))}
    return bad;
  }

  // how well a PSD layer name fits a sprite: 3 same, 2 one ends/starts with the other or same without spaces, 0 no
  function nameScore(names,layerNames){
    const a=names.map(nrm).filter(Boolean);let best=0;
    for(const ln of layerNames){const b=nrm(ln);if(!b)continue;
      if(a.includes(b))return 3;
      if(a.some(x=>x.endsWith(' '+b)||x.startsWith(b+' ')||b.endsWith(' '+x)||b.startsWith(x+' ')||x.replace(/ /g,'')===b.replace(/ /g,'')))best=2}
    return best;
  }

  // ---- where an old picture sat: compare alpha shapes ----
  // part / old: {x,y,w,h,a (alpha, w*h)}; part in canvas coordinates, old with its own size
  function bbox(a,w,h){let x0=w,y0=h,x1=-1,y1=-1;
    for(let y=0;y<h;y++){const o=y*w;for(let x=0;x<w;x++)if(a[o+x]>8){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y}}
    return x1<0?null:{x0,y0,x1:x1+1,y1:y1+1}}
  function samples(old,max=6000){
    const st=Math.max(1,Math.ceil(Math.sqrt(old.w*old.h/max))),pts=[];
    for(let y=Math.floor(st/2);y<old.h;y+=st)for(let x=Math.floor(st/2);x<old.w;x+=st)pts.push(x,y,old.a[y*old.w+x]);
    // plus edge pixels on a finer grid: the edges decide the fit
    const st2=Math.max(1,Math.floor(st/2));
    for(let y=1;y<old.h-1;y+=st2)for(let x=1;x<old.w-1;x+=st2){const i=y*old.w+x,v=old.a[i];
      if((v>128)!==(old.a[i+1]>128)||(v>128)!==(old.a[i+old.w]>128))pts.push(x,y,v)}
    // the picture's own border and a ring just outside it (transparent there): a trimmed picture then
    // only fits where the part does not stick out, so a flat shape cannot slide a pixel
    for(let x=0;x<old.w;x+=st2){pts.push(x,0,old.a[x],x,old.h-1,old.a[(old.h-1)*old.w+x],x,-1,0,x,old.h,0)}
    for(let y=0;y<old.h;y+=st2){pts.push(0,y,old.a[y*old.w],old.w-1,y,old.a[y*old.w+old.w-1],-1,y,0,old.w,y,0)}
    return pts}
  function sim(pts,part,x0,y0){let mn=0,mx=0;
    for(let k=0;k<pts.length;k+=3){const X=x0+pts[k]-part.x,Y=y0+pts[k+1]-part.y;
      const n=X>=0&&Y>=0&&X<part.w&&Y<part.h?part.a[Y*part.w+X]:0,o=pts[k+2];mn+=n<o?n:o;mx+=n>o?n:o}
    return mx?mn/mx:0}
  // top-left of the old picture on the part's canvas, and the similarity 0..1
  function align(old,part,pad=8){
    const bb=part.bb||(part.bb=bbox(part.a,part.w,part.h));if(!bb)return null;
    const bx0=part.x+bb.x0,by0=part.y+bb.y0,bx1=part.x+bb.x1,by1=part.y+bb.y1;
    let xa=bx1-old.w-pad,xb=bx0+pad,ya=by1-old.h-pad,yb=by0+pad;
    // an old picture smaller than the part (cut differently): let it slide over the whole part
    if(xb<xa){[xa,xb]=[bx0-pad,bx1-old.w+pad]}if(yb<ya){[ya,yb]=[by0-pad,by1-old.h+pad]}
    const pts=old.pts||(old.pts=samples(old));
    let best={x0:xa,y0:ya,sim:-1};
    const span=Math.max(xb-xa,yb-ya),step=span>70?Math.ceil(span/60):1;
    for(let y=ya;y<=yb;y+=step)for(let x=xa;x<=xb;x+=step){const s=sim(pts,part,x,y);if(s>best.sim)best={x0:x,y0:y,sim:s}}
    // a picture much smaller (or bigger) than the part's shape is not the same part: scale the fit by
    // how alike the two shapes' boxes are
    const ob=old.bb||(old.bb=bbox(old.a,old.w,old.h))||{x0:0,y0:0,x1:1,y1:1};
    const size=Math.min(ob.x1-ob.x0,bb.x1-bb.x0)/Math.max(ob.x1-ob.x0,bb.x1-bb.x0)*Math.min(ob.y1-ob.y0,bb.y1-bb.y0)/Math.max(ob.y1-ob.y0,bb.y1-bb.y0);
    if(step>1){let st=step;while(st>1){st=Math.max(1,Math.floor(st/2));const cx=best.x0,cy=best.y0;
      for(let y=cy-2*st;y<=cy+2*st;y+=st)for(let x=cx-2*st;x<=cx+2*st;x+=st){const s=sim(pts,part,x,y);if(s>best.sim)best={x0:x,y0:y,sim:s}}}}
    best.size=size;best.sim*=size;return best}
  // mean colour difference (0..255) where both are opaque
  function colourDiff(old,part,x0,y0){
    let d=0,n=0;const st=Math.max(1,Math.ceil(Math.sqrt(old.w*old.h/8000)));
    for(let y=0;y<old.h;y+=st)for(let x=0;x<old.w;x+=st){
      const i=y*old.w+x;if(old.a[i]<230)continue;
      const X=x0+x-part.x,Y=y0+y-part.y;if(X<0||Y<0||X>=part.w||Y>=part.h)continue;
      const j=Y*part.w+X;if(part.a[j]<230)continue;
      d+=Math.abs(old.rgba[i*4]-part.rgba[j*4])+Math.abs(old.rgba[i*4+1]-part.rgba[j*4+1])+Math.abs(old.rgba[i*4+2]-part.rgba[j*4+2]);n++}
    return n?d/n/3:999}
  const sizeOf=(old,part)=>{const ob=old.bb||(old.bb=bbox(old.a,old.w,old.h)),pb=part.bb||(part.bb=bbox(part.a,part.w,part.h));if(!ob||!pb)return 0;
    return Math.min(ob.x1-ob.x0,pb.x1-pb.x0)/Math.max(ob.x1-ob.x0,pb.x1-pb.x0)*Math.min(ob.y1-ob.y0,pb.y1-pb.y0)/Math.max(ob.y1-ob.y0,pb.y1-pb.y0)};
  const simAt=(old,part,x0,y0)=>sim(old.pts||(old.pts=samples(old)),part,x0,y0)*sizeOf(old,part);
  return {get,set,num,str,clone,pngSize,nrm,loadModel,swapImages,mergeModels,check,nameScore,align,simAt,colourDiff,bbox};
})();
