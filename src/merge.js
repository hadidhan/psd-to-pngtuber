// ===== Add new PSD layers to an existing .pngRemix =====
// Nothing that is already in the file is changed: new sprites and images are only added.
// Positions: the PSD -> Remix mapping (scale + shift) is measured on the layers both files share.
let RXF=null; // the loaded .pngRemix: {name, root, sprites:[...], byId, images}

const nrm=s=>String(s||'').toLowerCase().replace(/[_\-]+/g,' ').replace(/\s+/g,' ').trim();
function tget(d,key){const e=d&&d[0]==='dict'&&d[1].find(([k])=>k&&k[1]===key);return e?e[1]:undefined}
function tset(d,key,val){const e=d[1].find(([k])=>k&&k[1]===key);if(e)e[1]=val;else d[1].push([['sn',key],val])}
const num=t=>t&&(t[0]==='i'||t[0]==='f')?t[1]:0;
function pngSize(b){if(!b||b.length<24)return [0,0];const dv=new DataView(b.buffer,b.byteOffset);return [dv.getUint32(16),dv.getUint32(20)]}

function loadRemix(buf,name){
  const root=gdDecode(buf);
  if(!root||root[0]!=='dict')throw new Error('this does not look like a .pngRemix file');
  const sa=tget(root,'sprites_array'),im=tget(root,'image_manager_data');
  if(!sa||!im)throw new Error('this .pngRemix has no sprites list');
  const images=new Map(im[1].map(x=>[num(tget(x,'id')),x]));
  const sprites=sa[1].map((t,i)=>{
    const st=tget(t,'states')[1][0],img=images.get(num(tget(t,'image_id')));
    const pos=(tget(st,'position')||['Vector2',[0,0]])[1],off=(tget(st,'offset')||['Vector2',[0,0]])[1];
    const sc=(tget(st,'scale')||['Vector2',[1,1]])[1],rot=num(tget(st,'rotation'));
    const hf=Math.max(1,num(tget(st,'hframes'))||1),[iw,ih]=img?pngSize(tget(img,'runtime_texture')[1]):[0,0];
    return {t,i,name:tget(t,'sprite_name')[1],id:num(tget(t,'sprite_id')),pid:num(tget(t,'parent_id')),
      folder:!!(tget(st,'folder')===true),hasImg:!!img&&iw>0,pos,off,turned:Math.abs(rot)>1e-4||Math.abs(sc[0]-1)>1e-4||Math.abs(sc[1]-1)>1e-4,
      z:num(tget(st,'z_index')),w:iw/hf,h:ih,nstates:tget(t,'states')[1].length}});
  const byId=new Map(sprites.map(s=>[s.id,s]));
  // node origin and reference point (origin + offset, where children are measured from); rotation/scale ignored
  const ref=s=>{if(s._r)return s._r;const p=byId.get(s.pid);const o=p?[ref(p)[0]+s.pos[0],ref(p)[1]+s.pos[1]]:[s.pos[0],s.pos[1]];
    s._o=o;s._r=[o[0]+s.off[0],o[1]+s.off[1]];s._tilt=s.turned||(p?p._tilt:false);return s._r};
  sprites.forEach(ref);
  RXF={name,root,sa,im,sprites,byId};
  return RXF;
}

// which PSD parts are already in the Remix file, and the PSD -> Remix mapping
function matchRemix(rows){
  if(!RXF)return;
  const free=new Set(RXF.sprites.filter(s=>s.hasImg)),byName=new Map();
  for(const s of free){const k=nrm(s.name);if(!byName.has(k))byName.set(k,[]);byName.get(k).push(s)}
  const names=r=>[...new Set([r.partRef&&r.partRef.name,r.orig,r.name,r.anim?'animated mouth':null].filter(Boolean).map(nrm))];
  const cands=r=>{const out=[];for(const n of names(r))for(const s of byName.get(n)||[])if(free.has(s)&&!out.includes(s))out.push(s);return out};
  const folderNames=r=>(r.path||[]).map(nrm);
  for(const r of rows){r.rx=null}
  // pass 1: one candidate, or one whose parent folder has the PSD folder's name
  for(const r of rows){let c=cands(r);if(c.length>1){const f=folderNames(r);const c2=c.filter(s=>{const p=RXF.byId.get(s.pid);return p&&f.includes(nrm(p.name))});if(c2.length===1)c=c2}
    if(c.length===1){r.rx=c[0];free.delete(c[0])}}
  fitMapping(rows);
  // pass 2: several candidates -> the one whose position fits best
  for(const r of rows){if(r.rx)continue;const c=cands(r);if(!c.length)continue;const pc=mapPt(center(r));
    c.sort((a,b)=>dist2(a._r,pc)-dist2(b._r,pc));r.rx=c[0];free.delete(c[0])}
  fitMapping(rows);
  for(const r of rows)r.on=!r.rx;
}
const center=r=>[r.crop.x+r.crop.w/2,r.crop.y+r.crop.h/2];
const dist2=(a,b)=>(a[0]-b[0])**2+(a[1]-b[1])**2;
const med=a=>{const s=a.slice().sort((x,y)=>x-y);return s.length?s[s.length>>1]:0};
function fitMapping(rows){
  const pairs=rows.filter(r=>r.rx&&!r.rx._tilt&&r.rx.w>0&&r.crop.w>2&&!r.anim);
  if(!pairs.length){RXF.s=1;RXF.t=[-W/2,-H/2];RXF.fit=0;return}
  const s=med(pairs.map(r=>r.rx.w/r.crop.w));
  RXF.s=s>0?s:1;RXF.t=[med(pairs.map(r=>r.rx._r[0]-RXF.s*center(r)[0])),med(pairs.map(r=>r.rx._r[1]-RXF.s*center(r)[1]))];RXF.fit=pairs.length;
}
const mapPt=p=>[RXF.s*p[0]+RXF.t[0],RXF.s*p[1]+RXF.t[1]];

// where a new part goes: next to its PSD neighbours that are already in the file, else into a folder with its PSD folder's name
function placeNew(r,rows,made){
  // PSD folder chain of a part (folders, then its eye folder)
  const chain=x=>[...(x.joints||[]).map(j=>'J'+j.id),...(x.eyeFolder?['E'+x.eyeFolder.id]:[])];
  const mine=chain(r),inMine=x=>{const c=chain(x);return mine.every((id,i)=>c[i]===id)};
  const known=x=>x.rx||made.get(x.key),k=rows.indexOf(r);
  let parent=null;
  if(r.eyeRole==='pupil'&&r.clipOfKey){const b=rows.find(x=>x.key===r.clipOfKey);if(b&&known(b))parent=known(b)}
  // a part in the same PSD folder that is already in the file tells the parent
  if(!parent){const sib=rows.find(x=>x!==r&&known(x)&&chain(x).join()===mine.join()&&!(x.eyeRole==='pupil'&&x.clipOfKey));if(sib)parent=RXF.byId.get(known(sib).pid)||null;
    if(sib&&!parent)parent='root'}
  // else a Remix folder with the PSD folder's name
  if(!parent)for(const f of [...(r.eyeFolder?[r.eyeFolder.name]:[]),...(r.path||[]).slice().reverse()]){
    const hit=RXF.sprites.find(s=>s.folder&&(nrm(s.name)===nrm(f)||nrm(s.name)===nrm(translateName(f))));if(hit){parent=hit;break}}
  if(parent==='root')parent=null;
  const pid=parent?parent.id:0;
  // neighbours: nearest known part below / above in the same PSD folder (or inside its subfolders),
  // lifted to the sprite that sits directly under the same parent (a subfolder's sprite, for example)
  const lift=q=>{for(let g=0;q&&g<99;g++){if(q.pid===pid)return q;q=RXF.byId.get(q.pid)}return null};
  let below=null,above=null;
  for(let j=k-1;j>=0&&!below;j--)if(known(rows[j])&&inMine(rows[j]))below=lift(known(rows[j]));
  for(let j=k+1;j<rows.length&&!above;j++)if(known(rows[j])&&inMine(rows[j]))above=lift(known(rows[j]));
  return {parent,below,above};
}

async function mergeRemix(sel){
  if(!RXF)throw new Error('no .pngRemix loaded');
  const rowsAll=rows,news=rowsAll.filter(r=>r.on&&sel.includes(r)),used=new Set(RXF.sprites.map(s=>s.id));
  for(const x of RXF.im[1])used.add(num(tget(x,'id')));
  const baseSprite=RXF.sprites.find(s=>s.hasImg)||RXF.sprites[0],baseImg=RXF.im[1][0];
  const made=new Map(),warn=[];let n0=0;
  const arr=RXF.sa[1];
  for(const r of news){
    status('Adding '+(++n0)+' of '+news.length+' …');
    const pl=placeNew(r,rowsAll,made);
    // picture, scaled like the parts already in the file
    let png,hf=0,aw=0,ah=0;const isApp=!!(r.append&&r.app);
    if(isApp){const c=appImage(r,RXF.s);aw=c.width;ah=c.height;png=await (await pngOf(c)).p;free(c)}
    else if(r.anim){const st=mouthStrip(r,RXF.s);png=await (await pngOf(st.cv)).p;free(st.cv);hf=st.n}
    else{const p=scaledPart(r,Math.min(1,RXF.s));let cv=p.cv;
      if(RXF.s>1){const c=document.createElement('canvas');c.width=Math.round(r.crop.w*RXF.s);c.height=Math.round(r.crop.h*RXF.s);c.getContext('2d').drawImage(r.img,0,0,c.width,c.height);cv=c}
      png=await (await pngOf(cv)).p;if(cv!==r.img)free(cv)}
    const C=isApp?mapPt(r.app.origin):mapPt(center(r)),A=isApp?C:mapPt(r.pivot||center(r));
    const P=pl.parent,Rp=P?(P._r||P.r):[0,0];
    if(P&&P._tilt)warn.push(r.name);
    const like=(pl.below&&pl.below.hasImg?pl.below:null)||(pl.above&&pl.above.hasImg?pl.above:null)||baseSprite;
    // new sprite: copy of a neighbour so it has every field this Remix version uses, then reset to defaults
    const t=JSON.parse(JSON.stringify(like.t,(k,v)=>v instanceof Uint8Array?{__b:1}:v));
    const T=REMIX_T.sprite,TS=dget(T,'states')[1][0];
    for(const [k,v] of T[1])if(k[1]!=='states'&&t[1].some(([kk])=>kk[1]===k[1]))tset(t,k[1],clone(v));
    const states=tget(t,'states')[1];
    for(const st of states){for(const [k,v] of TS[1])if(st[1].some(([kk])=>kk[1]===k[1]))tset(st,k[1],clone(v));
      tset(st,'position',V2(A[0]-Rp[0],A[1]-Rp[1]));tset(st,'offset',V2(C[0]-A[0],C[1]-A[1]));
      tset(st,'z_index',I(like!==baseSprite?like.z:0));
      if(r.talk){tset(st,'should_talk',true);if(r.talk===2)tset(st,'open_mouth',true)}
      if(r.blink){tset(st,'should_blink',true);if(r.blink===2)tset(st,'open_eyes',false)}
      if(r.eyeRole==='pupil'&&P){const mx=Math.max(2,Math.round((P.w||0)*.06)),my=Math.max(2,Math.round((P.h||0)*.09));
        Object.entries({follow_type:I(0),pos_x_min:F(-mx),pos_x_max:F(mx),pos_y_min:F(-my),pos_y_max:F(my)}).forEach(([k,v])=>tset(st,k,v))}
      if(isApp)for(const [k,v] of Object.entries(appState(r,RXF.s,aw,ah))){const e=st[1].find(([kk])=>kk[1]===k);if(e)e[1]=v;else st[1].push([['sn',k],v])}
      if(hf)Object.entries({hframes:F(hf),vframes:I(1),frame:I(0),animation_speed:F(mouthFps()),advanced_lipsync:true}).forEach(([k,v])=>tset(st,k,v))}
    const sid=rid(used),iid=rid(used);
    if(isApp)tset(t,'sprite_type',['s','WiggleApp']);
    tset(t,'sprite_name',['s',r.name]);tset(t,'sprite_id',F(sid));tset(t,'parent_id',F(P?P.id:0));tset(t,'image_id',I(iid));
    // image entry
    const im=JSON.parse(JSON.stringify(baseImg,(k,v)=>v instanceof Uint8Array?{__b:1}:v));
    for(const [k,v] of REMIX_T.image[1])if(im[1].some(([kk])=>kk[1]===k[1]))tset(im,k[1],clone(v));
    tset(im,'runtime_texture',['bytes',png]);tset(im,'image_name',['s',r.name]);tset(im,'offset',V2(C[0],C[1]));tset(im,'id',I(iid));
    RXF.im[1].push(im);
    // position in the list: right after the neighbour below (and its children), else before the one above, else after the parent's children
    const idx=s=>arr.indexOf(s.t);
    const endOf=s=>{let e=idx(s);const kids=new Set([s.id]);for(let j=e+1;j<arr.length;j++){const q=RXF.sprites.find(x=>x.t===arr[j])||[...made.values()].find(x=>x.t===arr[j]);if(q&&kids.has(q.pid)){kids.add(q.id);e=j}}return e};
    const b=pl.below,a=pl.above;
    let at=b?endOf(b)+1:a?idx(a):P?endOf(P)+1:arr.length;
    arr.splice(at,0,t);
    const rec={t,id:sid,pid:P?P.id:0,_r:C,r:C,z:like!==baseSprite?like.z:0,w:r.crop.w*RXF.s,h:r.crop.h*RXF.s,_tilt:P?P._tilt:false,name:r.name};
    made.set(r.key,rec);RXF.byId.set(sid,rec);RXF.sprites.push(Object.assign(rec,{hasImg:true,folder:false}));
  }
  if(warn.length)note('Placed under a rotated or scaled parent, check their position: '+warn.join(', '));
  return gdEncode(RXF.root);
}
