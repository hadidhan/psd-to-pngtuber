// ===== Arrange (Rig: "Arrange") =====
// Every part is sorted into a standard rig tree by its name (then its folder names): Body base > Neck > Head base >
// Face folder (eyes, brows, nose, mouth), Front Hair folder, back hair, ears, horns ...; a pupil/iris hangs from its
// sclera (which clips it). Parts it cannot place wait in "Not recognised". The tree is edited by drag (before, after or
// inside a row) and is what the export uses for parents and folders. Layer depth in the app follows the PSD order.
// Tree node: {id, t:'part'|'folder', key (part), name (folder), kids:[], eye (folder that blinks)}
let ARR=null,ARR_SEL=null,ARR_ID=0,ARR_MULTI=new Set(),ARR_ANCH=null,ARR_VIEW='tree';  // ARR_SEL = last picked; ARR_MULTI = all picked rows
const ARR_RULES=[
  ['backhair',/((back|belakang|rear|後).*(hair|rambut|髪)|(hair|rambut|髪).*(back|belakang)|twin ?tails?|pony ?tail|kuncir|long ?side ?hair|後ろ髪)/i],
  ['tail',/(tail|ekor|尻尾|しっぽ)/i],
  ['wing',/(wing|sayap|翼|羽)/i],
  ['brow',/(brow|alis|眉)/i],
  ['nose',/(nose|hidung|鼻)/i],
  ['mouth',/(mouth|mulut|bibir|\blips?\b|teeth|gigi|tongue|lidah|口|歯|舌)/i],
  ['blush',/(blush|cheek|pipi|merona|tears?\b|sweat|keringat|air ?mata|頬|涙)/i],
  ['eye',/(\beyes?\b|eye|mata|lash|sclera|iris|pupil|\blids?\b|kelopak|目|瞳|まつ毛)/i],
  ['horn',/(horn|tanduk|antler|角)/i],
  ['ear',/(\bears?\b|telinga|kuping|耳)/i],
  ['headwear',/(\bhat\b|topi|crown|mahkota|ribbon|pita|\bbow\b|headband|bando|halo|\bhood\b|tiara|hair ?clip|jepit|帽|リボン)/i],
  ['fronthair',/(bangs?\b|poni|fringe|前髪|(front|side|depan|samping).*(hair|rambut)|(hair|rambut).*(front|side|depan|samping)|side ?hair)/i],
  ['hair',/(hair|rambut|髪)/i],
  ['neck',/(neck(?!lace)|leher|首)/i],
  ['headbase',/(head|kepala|face ?base|\bskin\b|kulit|\bface\b|wajah|muka|頭|顔)/i],
  ['arm',/(hands?\b|\barms?\b|tangan|lengan|sleeve|glove|sarung ?tangan|fingers?|jari|手|腕)/i],
  ['leg',/(\blegs?\b|kaki|paha|thigh|feet|foot|shoes?\b|sepatu|boots?\b|celana|pants|skirt|\brok\b|脚|足)/i],
  ['body',/(\bbody\b|badan|tubuh|torso|体|胴)/i],
  ['cloth',/(chest|dada|hoodie|jacket|jaket|shirt|baju|kemeja|cloth|dress|belt|sabuk|waist|pinggang|outfit|collar|kerah|scarf|syal|cape|jubah|necklace|kalung|vest|rompi|coat|mantel|服)/i],
];
function arrClass(r){
  if(r.anim)return 'mouth';
  const role=r.eyeRole||eyeRole(r.orig);if(role==='sclera'||role==='pupil'||role==='lash'||r.eyeFolder)return 'eye';
  const test=s=>{const t=s+' '+translateName(s);for(const [c,rx] of ARR_RULES)if(rx.test(t))return c;return null};
  const c=test(r.orig);if(c)return c;
  for(let i=r.path.length-1;i>=0;i--){const f=test(r.path[i]);if(f)return f}
  return null;
}
const arrPart=r=>({id:++ARR_ID,t:'part',key:r.key,kids:[]});
// a folder can hide while blinking / talking like a part: blink 1 = shown when eyes are open, 2 = only when closed; talk 1 = silent, 2 = talking
const arrFolder=(name,eye,closed)=>({id:++ARR_ID,t:'folder',name,kids:[],blink:eye?1:0,talk:0,closed:!!closed});
// automatic tree from the names. Template = Hadi's own Wendigo rig (Dec 16):
// Torso > [Tail, Arms folder > Hand > Hand Copy (sleeve), Legs, Neck > Head Base > [Ears folder > Hoodie Ears > Inside Ears / Ears Copy,
//   Face folder > (Open Eyes > Sclera > Pupil, Lid, Eyelash), Close Eyes, Eyebrow, Nose, Mouths, Hair folder > Back Hair > (Twintails,
//   Long Side Hair), Bangs ..., Hoodie > Back Hoodie, Horns], Chest]
function arrAuto(list){
  const idx=new Map(list.map((r,i)=>[r.key,i])),area=r=>r.crop?r.crop.w*r.crop.h:0;
  const cls=new Map(list.map(r=>[r.key,arrClass(r)]));
  const biggest=c=>list.filter(r=>cls.get(r.key)===c&&!r.clipOfKey).sort((a,b)=>area(b)-area(a))[0]||null;
  const root={id:0,t:'folder',name:'Model',kids:[]},unk=[],node=new Map();
  for(const r of list)node.set(r.key,arrPart(r));
  const body=biggest('body'),neck=biggest('neck'),head=biggest('headbase');
  const N=r=>r?node.get(r.key):null,put=(p,n)=>(p||root).kids.push(n);
  if(body)put(root,N(body));
  if(neck)put(N(body),N(neck));
  if(head)put(N(neck)||N(body),N(head));
  const headN=N(head)||N(neck)||N(body)||root,bodyN=N(body)||root;
  // "Hand Copy 2" hangs from "Hand 2", "Inside Ears" from "Hoodie Ears", "Back Hoodie" from "Hoodie"
  const nm=r=>{const m=/^(.*?)(?:\s+(\d+))?\s*$/.exec(r.name.trim());return {base:m[1].toLowerCase().replace(/\s+/g,' '),num:m[2]||''}};
  const derived=new Map();
  for(const r of list){if(r.clipOfKey||r===body||r===neck||r===head)continue;const a=nm(r),c=cls.get(r.key);
    let b=a.base.replace(/\b(copy|salinan|inside|inner|dalam)\b/g,' ');if(c==='cloth')b=b.replace(/\b(back|belakang)\b/g,' ');b=b.replace(/\s+/g,' ').trim();
    if(!b||b===a.base)continue;
    const cand=list.filter(q=>q!==r&&!q.clipOfKey&&nm(q).num===a.num&&(nm(q).base===b||nm(q).base.endsWith(' '+b))&&!/\b(copy|inside|inner)\b/i.test(q.name));
    if(cand.length)derived.set(r.key,cand.sort((x,y)=>area(y)-area(x))[0].key)}
  let face=null,hair=null,ears=null,arms=null;const eyeF=new Map();
  const F=(v,name,p)=>{if(!v){v=arrFolder(name,false,true);p.kids.push(v)}return v};
  const backHair=biggest('backhair');
  for(const r of list){const n=N(r);if(r===body||r===neck||r===head)continue;
    // a clipped part (pupil, or a clipping layer kept separate) hangs from the part it clips
    if(r.clipOfKey&&node.has(r.clipOfKey)){node.get(r.clipOfKey).kids.push(n);continue}
    if(derived.has(r.key)){node.get(derived.get(r.key)).kids.push(n);continue}
    const c=cls.get(r.key);
    if(c==='eye'){
      const closed=r.blink===2||(!r.eyeFolder&&RX.closed.test(r.orig+' '+r.path.join(' ')));
      if(closed){(face=F(face,'Face',headN)).kids.push(n);continue}
      const fid=r.eyeFolder?r.eyeFolder.id:'_eyes';
      if(!eyeF.has(fid)){const f=arrFolder(r.eyeFolder?r.eyeFolder.name:'Open Eyes',true);eyeF.set(fid,f);(face=F(face,'Face',headN)).kids.push(f)}
      eyeF.get(fid).kids.push(n);continue}
    if(['brow','nose','mouth','blush'].includes(c)){(face=F(face,'Face',headN)).kids.push(n);continue}
    if(c==='backhair'&&backHair&&r!==backHair){N(backHair).kids.push(n);continue}
    if(c==='backhair'||c==='fronthair'||c==='hair'){(hair=F(hair,'Hair',headN)).kids.push(n);continue}
    if(c==='ear'){(ears=F(ears,'Ears',headN)).kids.push(n);continue}
    if(['horn','headwear','headbase'].includes(c)){headN.kids.push(n);continue}
    if(c==='cloth'&&/hood|tudung/i.test(r.name)){headN.kids.push(n);continue}
    if(c==='neck'){(N(neck)||bodyN).kids.push(n);continue}
    if(c==='arm'){(arms=F(arms,'Arms',bodyN)).kids.push(n);continue}
    if(['tail','wing','leg','body','cloth'].includes(c)){bodyN.kids.push(n);continue}
    unk.push(n);
  }
  arrSort(root,idx);arrSort({kids:unk},idx);
  ARR={root,unk};arrAutoZ();arrMarkEyes();arrAutoMotion();arrAnchors();
  return ARR;
}
// top of the PSD first, like the CSP layer palette (a folder sorts by its topmost part)
function arrTop(n,idx){if(n.t==='part')return Math.max(idx.get(n.key)??-1,...n.kids.map(k=>arrTop(k,idx)));return Math.max(-1,...n.kids.map(k=>arrTop(k,idx)))}
function arrSort(n,idx){n.kids.sort((a,b)=>arrTop(b,idx)-arrTop(a,idx));n.kids.forEach(k=>arrSort(k,idx))}
function arrOn(){return $('#rig').value==='arrange'}
// keep the hand-made tree when the parts are rebuilt with the same layers
function arrUpdate(list){
  const keys=new Set(list.map(r=>r.key));
  if(ARR){const had=new Set();const walk=n=>{if(n.t==='part')had.add(n.key);n.kids.forEach(walk)};walk(ARR.root);ARR.unk.forEach(walk);
    if(had.size===keys.size&&[...had].every(k=>keys.has(k))){arrMarkEyes();arrAnchors();arrMotionRows();return}}
  ARR=arrAuto(list);ARR_SEL=null;
}
function arrFind(id,n=ARR.root,parent=null){if(n.id===id)return {n,parent};for(const k of n.kids){const f=arrFind(id,k,n);if(f)return f}
  if(n===ARR.root)for(const k of ARR.unk){if(k.id===id)return {n:k,parent:null,unk:true};const f=arrFind(id,k,k);if(f)return f}return null}
function arrDetach(id){const f=arrFind(id);if(!f)return null;const list=f.unk?ARR.unk:f.parent.kids;list.splice(list.indexOf(f.n),1);return f.n}
function arrContains(a,b){if(a===b)return true;return a.kids.some(k=>arrContains(k,b))}
// export: folders as nodes, every part's parent (a part key or a folder key)
function arrTree(sel){
  const on=new Set(sel.map(r=>r.key)),idx=new Map(rows.map((r,i)=>[r.key,i])),byKey=new Map(rows.map(r=>[r.key,r]));
  const nodes=new Map(),parentOfRow=new Map();
  const walk=(n,pk,depth)=>{
    if(n.t==='folder'&&n!==ARR.root){const k='@A'+n.id,st={folder:true};if(n.blink){st.should_blink=true;if(n.blink===2)st.open_eyes=false}if(n.talk){st.should_talk=true;if(n.talk===2)st.open_mouth=true}
      st.z_index=I(n.z||0);const f={key:k,name:n.name,parentKey:pk,depth,eye:n.blink===1,state:st,box:null,first:Infinity,zrel:n.z||0,tord:arrTIdxOfNode(n.id)};nodes.set(k,f);pk=k}
    else if(n.t==='part'){if(on.has(n.key)){parentOfRow.set(n.key,pk);pk=n.key}}
    for(const c of n.kids)walk(c,pk,depth+(n.t==='folder'&&n!==ARR.root?1:0));
  };
  walk(ARR.root,null,0);for(const u of ARR.unk)walk(u,null,0);
  // folder box and order from the parts inside it
  for(const [k,p0] of parentOfRow){const r=byKey.get(k),c=r.crop;let p=p0;
    while(p){const f=nodes.get(p);if(f){f.box=f.box?[Math.min(f.box[0],c.x),Math.min(f.box[1],c.y),Math.max(f.box[2],c.x+c.w),Math.max(f.box[3],c.y+c.h)]:[c.x,c.y,c.x+c.w,c.y+c.h];
        f.first=Math.min(f.first,idx.get(k));p=f.parentKey}else p=parentOfRow.get(p)}}
  for(const [k,f] of nodes){if(!f.box){nodes.delete(k);continue}const fn=arrFind(+k.slice(2));f.pivot=fn&&fn.n.pivot?fn.n.pivot.slice():[(f.box[0]+f.box[2])/2,(f.box[1]+f.box[3])/2];f.ord=f.tord}
  // a part under an empty (dropped) folder goes to that folder's parent
  for(const [k,p] of parentOfRow){let q=p;while(q&&q[0]==='@'&&!nodes.has(q))q=null;parentOfRow.set(k,q)}
  return {nodes,parentOfRow};
}

// ---- UI: tree (folds, drag), "Not recognised" box, preview, checks ----
// Editor view: only the bar, the tree and the preview are shown (body.editing); old options are fixed:
// rig = arrange, one part = each layer with auto parents, clipping layers drawn in, no gap filling.
(function arrDefaults(){$('#rig').value='arrange';$('#mode').value='rig';$('#clipsep').checked=false;$('#seamfix').checked=$('#seamfix2').checked=false})();
function arrEditing(){const on=!$('#out').hidden&&arrOn();document.body.classList.toggle('editing',on);if(on)requestAnimationFrame(arrFit)}
function arrFit(){const a=$('#arr');if(a.hidden)return;const top=a.getBoundingClientRect().top+scrollY;a.style.height=Math.max(380,innerHeight-top-10)+'px';arrPreview()}
addEventListener('resize',()=>{if(document.body.classList.contains('editing'))arrFit()});
function arrRowHtml(n,lvl,byKey){
  const r=n.t==='part'?byKey.get(n.key):null,clip=r&&r.clipOfKey,sel=ARR_MULTI.has(n.id),has=n.kids.length>0;
  const icon=n.t==='folder'?'<span class="aic" aria-hidden="true">📁</span>':`<img class="aic" ${r?`src="${arrThumb(r)}"`:''} alt="" loading="lazy">`;
  const b=n.t==='folder'?n.blink:r&&r.blink,t=n.t==='folder'?n.talk:r&&r.talk;
  const tag=(b===1?'<i>eyes open</i>':b===2?'<i>eyes closed</i>':'')+(t===1?'<i>silent</i>':t===2?'<i>talking</i>':'')+(clip?'<i>clipped</i>':'')+(r&&r.anim?'<i>mouth strip</i>':'')+(r&&r.append?'<i>appendage</i>':'')+(has?`<i class="off cnt">${arrCount(n)}</i>`:'');
  const name=`<span class="an" data-ren="${n.id}" title="Double-click to rename">${esc(n.t==='folder'?n.name:(r?r.name:'?'))}</span>`;
  const eye=r?`<button class="aeye" data-eye="${n.id}" title="${r.on?'Used (click to leave it out)':'Left out (click to use)'}">${r.on?'👁':'—'}</button>`:'';
  return `<div class="anode${n.closed?' shut':''}" data-n="${n.id}"><div class="arow${sel?' sel':''}${n.t==='folder'?' fold':''}${r&&!r.on?' offp':''}" data-id="${n.id}" style="--l:${lvl}"><button class="acar${has?'':' none'}" data-car="${n.id}" aria-label="Fold"></button>${icon}${name}${tag}${eye}</div>`+
    (has?`<div class="akids" style="--pl:${lvl}">${n.kids.map(k=>arrRowHtml(k,lvl+1,byKey)).join('')}</div>`:'')+'</div>';
}
function arrRender(){
  const box=$('#arr');box.hidden=!arrOn()||!ARR;arrEditing();if(box.hidden)return;
  const byKey=new Map(rows.map(r=>[r.key,r]));
  if(ARR_SEL!=null&&!ARR_MULTI.has(ARR_SEL))ARR_MULTI=new Set([ARR_SEL]);if(ARR_SEL==null)ARR_MULTI.clear();
  for(const id of [...ARR_MULTI])if(!arrFind(id))ARR_MULTI.delete(id);
  document.querySelectorAll('#aview button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===ARR_VIEW)));
  $('#aunk').hidden=ARR_VIEW==='depth';
  const st=$('#atree').scrollTop;
  // depth view: every used part in one list, front first (like the layer list in CSP); drag to change the order
  const body=ARR_VIEW==='depth'?arrDrawOrder().reverse().map(e=>{const r=byKey.get(e.n.key),id=e.n.id;if(!r)return '';
      return `<div class="anode"><div class="arow nodrag${ARR_MULTI.has(id)?' sel':''}${r.on?'':' offp'}" data-id="${id}" style="--l:0"><img class="aic" src="${arrThumb(r)}" alt=""><span class="an">${esc(r.name)}</span><span class="zv" title="Its own Z (added to its parents' Z: ${e.abs})">Z ${e.n.z||0}</span></div></div>`}).join('')
    :(ARR.root.kids.map(k=>arrRowHtml(k,0,byKey)).join('')||'<p class="aempty">Drop parts here</p>');
  $('#atree').innerHTML='<div id="adrop"></div>'+body;$('#atree').scrollTop=st;
  $('#aunkl').innerHTML=ARR.unk.map(k=>arrRowHtml(k,0,byKey)).join('');
  $('#aunk').classList.toggle('none',!ARR.unk.length);
  $('#aunkn').textContent=ARR.unk.length?'('+ARR.unk.length+')':'';
  arrParentMark();arrInsp();arrPreview();
}
// only the picked row changes: no rebuild of the list
// how: undefined = only this one, 'toggle' = Ctrl+click / swipe right, 'range' = Shift+click (rows shown between the last pick and this one)
function arrSelect(id,how){
  if(id==null){ARR_SEL=null;ARR_MULTI.clear()}
  else if(how==='toggle'){if(ARR_MULTI.has(id)){ARR_MULTI.delete(id);ARR_SEL=ARR_SEL===id?([...ARR_MULTI].pop()??null):ARR_SEL}else{ARR_MULTI.add(id);ARR_SEL=id}ARR_ANCH=id}
  else if(how==='range'&&ARR_ANCH!=null){const vis=[...document.querySelectorAll('#arr .arow')].filter(e=>e.offsetParent).map(e=>+e.dataset.id),a=vis.indexOf(ARR_ANCH),b=vis.indexOf(id);
    if(a<0||b<0){ARR_MULTI=new Set([id]);ARR_ANCH=id}else ARR_MULTI=new Set(vis.slice(Math.min(a,b),Math.max(a,b)+1));ARR_SEL=id}
  else{ARR_SEL=id;ARR_MULTI=new Set([id]);ARR_ANCH=id}
  document.querySelectorAll('.arow.sel').forEach(e=>e.classList.remove('sel'));
  for(const i of ARR_MULTI)document.querySelectorAll(`.arow[data-id="${i}"]`).forEach(e=>e.classList.add('sel'));
  const el=id==null?null:document.querySelector(`.arow[data-id="${id}"]`);if(el&&how==null)el.scrollIntoView({block:'nearest'});arrParentMark();arrInsp();arrPreview()}
// picked nodes, outermost only (a picked folder already holds its picked children)
function arrPicked(){const ids=ARR_MULTI.size?[...ARR_MULTI]:ARR_SEL!=null?[ARR_SEL]:[];const ns=ids.map(i=>arrFind(i)).filter(Boolean).map(f=>f.n);
  return ns.filter(n=>!ns.some(o=>o!==n&&arrContains(o,n)))}
function arrPickedKeys(){const S=new Set();for(const n of arrPicked())arrSubtreeKeys(n,S);return S}
// when the picked part or folder shows: eyes open/closed, silent/talking (folders hide their whole content)
function arrSegs(n,r){const b=r?r.blink||0:n.blink||0,t=r?r.talk||0:n.talk||0;
  const seg=(k,v,opts)=>`<span class="aseg">${opts.map(([val,lab])=>`<button type="button" data-set="${k}" data-v="${val}" aria-pressed="${v===val}">${lab}</button>`).join('')}</span>`;
  return {eyes:seg('blink',b,[[0,'Always'],[1,'Open'],[2,'Closed']]),mouth:seg('talk',t,[[0,'Always'],[1,'Silent'],[2,'Talking']]),
    mo:`<select class="amo" data-mo title="Motion (from your Wendigo rig)">${Object.entries(MOT).map(([k,v])=>`<option value="${k}"${(n.mo||'none')===k?' selected':''}>${v.label}</option>`).join('')}</select>`}}
function arrZBtns(){const P=arrPicked(),zs=[...new Set(P.map(n=>n.z||0))];return `<span class="aseg"><button type="button" data-z="down" title="Z − 1 (Ctrl+[)">−</button><b class="zval">Z ${zs.length===1?zs[0]:'…'}</b><button type="button" data-z="up" title="Z + 1 (Ctrl+])">+</button></span>`}
// settings of the picked part or folder, at the top of the tree
function arrInsp(){const box=$('#ainsp');if(!box)return;const f=ARR_SEL!=null?arrFind(ARR_SEL):null;if(!f){box.innerHTML='<span class="amute">Pick a part to set eyes, mouth and depth.</span>';return}
  const n=f.n,r=n.t==='part'?rows.find(x=>x.key===n.key):null,g=arrSegs(n,r),many=ARR_MULTI.size>1;
  box.innerHTML=`<b class="iname" title="${esc(r?r.name:n.name)}">${many?ARR_MULTI.size+' picked':esc(r?r.name:n.name)}</b><span class="ilab">👁</span>${g.eyes}<span class="ilab">👄</span>${g.mouth}${arrZBtns()}<span class="ilab" title="Motion: how it follows the mouse, turns and drags (values from your Wendigo rig, sized to the part)">🖱</span>${g.mo}`}
function arrCount(n){let c=0;const w=x=>{if(x.t==='part')c++;x.kids.forEach(w)};n.kids.forEach(w);return c}
// small picture of the part itself (the table thumbnail is the whole canvas)
function arrThumb(r){const img=r.img||(r.frames&&r.frames[0]&&r.frames[0].cv);if(!img)return '';if(r._at&&r._atImg===img)return r._at;r._atImg=img;return r._at=thumbUrl(img,48)}
function arrSubtreeKeys(n,out=new Set()){if(n.t==='part')out.add(n.key);n.kids.forEach(k=>arrSubtreeKeys(k,out));return out}
let APV=null;
// each part is drawn once at preview size and kept; a redraw only pastes these small copies
const APC=new Map();
function arrSmall(r,k){const img=r.img||(r.frames&&r.frames[0]&&r.frames[0].cv);if(!img)return null;const c=APC.get(r.key);
  if(c&&c.img===img&&c.k>=k*.98&&c.k<=k*1.6)return c;if(c&&c.cv!==c.img)free(c.cv);
  const w=Math.max(1,Math.round(img.width*k)),h=Math.max(1,Math.round(img.height*k));let cv=shrink(img,w,h);
  if(cv===img){cv=cnv(w,h);cv.getContext('2d').drawImage(img,0,0,w,h)}
  const v={cv,img,k};APC.set(r.key,v);return v}
let apvRaf=0;function arrPreview(){if(!apvRaf)apvRaf=requestAnimationFrame(()=>{apvRaf=0;arrDraw()})}
function arrDraw(){if(MO.on)return;
  const cv=$('#apv'),wr=$('#apvw');if(!wr||$('#arr').hidden||!W)return;
  const dpr=Math.min(2,devicePixelRatio||1),cw=wr.clientWidth||500,ch=wr.clientHeight||600,k=Math.min(cw/W,ch/H)*dpr;if(!(k>0))return;
  const w=Math.max(1,Math.round(W*k)),h=Math.max(1,Math.round(H*k));if(cv.width!==w||cv.height!==h){cv.width=w;cv.height=h}
  cv.style.width=w/dpr+'px';cv.style.height=h/dpr+'px';
  const x=cv.getContext('2d');x.clearRect(0,0,w,h);
  const f=ARR_SEL!=null?arrFind(ARR_SEL):null,hi=ARR_MULTI.size||f?arrPickedKeys():null;
  APV={k};const fade=$('#aFade').checked&&ARR_VIEW!=='depth'&&Date.now()>(ARR_ZT||0);
  const byK=new Map(rows.map(r=>[r.key,r]));
  for(const e of arrDrawOrder()){const r=byK.get(e.n.key);if(!r||!r.on)continue;const sm=arrSmall(r,k);if(!sm)continue;
    x.globalAlpha=fade&&hi&&hi.size&&!hi.has(r.key)?.35:1;const c=r.crop;x.drawImage(sm.cv,c.x*k,c.y*k,sm.img.width*k,sm.img.height*k)}
  x.globalAlpha=1;
  if(hi&&hi.size){let b=null;for(const r of rows)if(hi.has(r.key)&&r.on){const c=r.crop;b=b?[Math.min(b[0],c.x),Math.min(b[1],c.y),Math.max(b[2],c.x+c.w),Math.max(b[3],c.y+c.h)]:[c.x,c.y,c.x+c.w,c.y+c.h]}
    if(b){x.strokeStyle='#9b7cf2';x.lineWidth=2*dpr;x.setLineDash([6*dpr,4*dpr]);x.strokeRect(b[0]*k+1,b[1]*k+1,(b[2]-b[0])*k-2,(b[3]-b[1])*k-2);x.setLineDash([])}}
  arrDots(x,k,dpr,f);
}
(function arrWire(){
  const pick=id=>arrSelect(id);
  const area=$('#arr');
  // ---- drag with the pointer: nothing in the list moves while dragging; a line (before/after) or a box (inside) shows where it goes
  let D=null;
  const ghost=$('#aghost');
  const where=(x,y)=>{const el=document.elementFromPoint(x,y);if(!el)return null;const row=el.closest('.arow'),unk=el.closest('#aunk'),tree=el.closest('#atree');
    if(row){const id=+row.dataset.id;if(id===D.id||(D.many&&ARR_MULTI.has(id)))return null;const b=row.getBoundingClientRect(),f=(y-b.top)/b.height;return {row,id,z:ARR_VIEW==='depth'?(f<.5?'before':'after'):f<.3?'before':f>.7?'after':'inside'}}
    if(unk)return {unk:true};if(tree)return {end:true};return null};
  const show=t=>{const ind=$('#adrop');if(!ind)return;$('#aunk').classList.toggle('hot',!!(t&&t.unk));
    if(!t||!t.row||!t.row.closest('#atree')){ind.style.display='none';if(t&&t.row){t.row.classList.add('inside')}return}
    const tb=$('#atree').getBoundingClientRect(),b=t.row.getBoundingClientRect(),top=b.top-tb.top+$('#atree').scrollTop;
    ind.className=t.z==='inside'?'box':'line';ind.style.display='block';
    if(t.z==='inside'){ind.style.top=top+'px';ind.style.height=b.height+'px'}else{ind.style.top=(t.z==='before'?top:top+b.height)+'px';ind.style.height='0'}
    ind.style.left=(parseFloat(getComputedStyle(t.row).paddingLeft)||0)+'px'};
  const clearMarks=()=>{document.querySelectorAll('.arow.inside,.arow.dragging').forEach(e=>e.classList.remove('inside','dragging'));const ind=$('#adrop');if(ind)ind.style.display='none';$('#aunk').classList.remove('hot')};
  let scrollT=null;
  const autoScroll=()=>{if(!D||!D.on){scrollT=null;return}const t=$('#atree'),b=t.getBoundingClientRect(),y=D.y;let v=0;
    // only scrolls when the pointer is past the edge of the list (above or below it), slowly
    if(y<b.top+6)v=-Math.min(14,(b.top+6-y)/3+2);else if(y>b.bottom-6)v=Math.min(14,(y-b.bottom+6)/3+2);
    if(v){t.scrollTop+=v;clearMarks();document.querySelector(`.arow[data-id="${D.id}"]`)?.classList.add('dragging');D.t=where(D.x,Math.min(Math.max(y,b.top+8),b.bottom-8));show(D.t)}
    scrollT=requestAnimationFrame(autoScroll)};
  area.addEventListener('pointerdown',e=>{const row=e.target.closest('.arow');if(!row||e.button!==0||e.target.closest('button,input'))return;
    if(row.classList.contains('nodrag')){arrSelect(+row.dataset.id,(e.ctrlKey||e.metaKey)?'toggle':e.shiftKey?'range':undefined);return}
    D={id:+row.dataset.id,sx:e.clientX,sy:e.clientY,x:e.clientX,y:e.clientY,on:false,pid:e.pointerId,touch:e.pointerType==='touch',t0:Date.now()}});
  addEventListener('pointermove',e=>{if(!D||e.pointerId!==D.pid)return;D.x=e.clientX;D.y=e.clientY;
    if(!D.on){if(Math.hypot(D.x-D.sx,D.y-D.sy)<6)return;
      if(D.touch&&D.x-D.sx>36&&Math.abs(D.y-D.sy)<24){const id=D.id;D=null;arrSelect(id,'toggle');return}  // swipe right = add to / remove from the picked rows
      if(D.touch&&Date.now()-D.t0<350){D=null;return}
      D.many=ARR_MULTI.has(D.id)&&ARR_MULTI.size>1;
      D.on=true;const f=arrFind(D.id);ghost.textContent=D.many?ARR_MULTI.size+' parts':f?(f.n.t==='folder'?f.n.name:(rows.find(r=>r.key===f.n.key)||{}).name):'';ghost.style.display='block';
      document.querySelector(`.arow[data-id="${D.id}"]`)?.classList.add('dragging');if(!scrollT)scrollT=requestAnimationFrame(autoScroll)}
    e.preventDefault();ghost.style.left=(D.x+14)+'px';ghost.style.top=(D.y+10)+'px';
    clearMarks();document.querySelector(`.arow[data-id="${D.id}"]`)?.classList.add('dragging');D.t=where(D.x,D.y);show(D.t)},{passive:false});
  const end=e=>{if(!D||(e&&e.pointerId!==D.pid))return;const d=D;D=null;ghost.style.display='none';clearMarks();
    if(!d.on){if(e&&e.type==='pointerup'){const row=e.target.closest&&e.target.closest('.arow');if(row&&!e.target.closest('button'))arrSelect(+row.dataset.id,(e.ctrlKey||e.metaKey)?'toggle':e.shiftKey?'range':undefined)}return}
    if(!e||e.type!=='pointerup'||!d.t)return;arrMove(d.id,d.t)};
  addEventListener('pointerup',end);addEventListener('pointercancel',end);
  addEventListener('keydown',e=>{if(e.key==='Escape'&&D){D=null;ghost.style.display='none';clearMarks()}});
  area.addEventListener('click',e=>{const car=e.target.closest('[data-car]');if(car){const f=arrFind(+car.dataset.car);if(f){f.n.closed=!f.n.closed;car.closest('.anode').classList.toggle('shut',f.n.closed)}return}
    if(arrAct(e.target))return;
    const eye=e.target.closest('[data-eye]');if(eye){const f=arrFind(+eye.dataset.eye),r=f&&rows.find(x=>x.key===f.n.key);if(r){r.on=!r.on;$('#count').textContent=countText();const row=eye.closest('.arow');row.classList.toggle('offp',!r.on);eye.textContent=r.on?'👁':'—';eye.title=r.on?'Used (click to leave it out)':'Left out (click to use)';arrPreview()}}});
  area.addEventListener('dblclick',e=>{const s=e.target.closest('[data-ren]');if(!s)return;const f=arrFind(+s.dataset.ren);if(!f)return;
    const r=f.n.t==='part'?rows.find(x=>x.key===f.n.key):null;
    const inp=document.createElement('input');inp.value=r?r.name:f.n.name;inp.className='aren';s.replaceWith(inp);inp.focus();inp.select();
    let gone=false;const done=ok=>{if(gone)return;gone=true;const v=inp.value.trim();if(ok&&v){if(r){r.name=v;r.edited=true}else f.n.name=v}arrRender()};
    inp.addEventListener('keydown',ev=>{if(ev.key==='Enter')done(true);if(ev.key==='Escape')done(false)});inp.addEventListener('blur',()=>done(true))});
  $('#apv').addEventListener('click',e=>{if(MO.on)return;if(!APV||ADOT.justDragged){ADOT.justDragged=false;return}const b=e.target.getBoundingClientRect(),k=APV.k,px=(e.clientX-b.left)*(e.target.width/b.width)/k,py=(e.clientY-b.top)*(e.target.height/b.height)/k;
    const byK=new Map(rows.map(r=>[r.key,r])),DO=arrDrawOrder();for(let i=DO.length-1;i>=0;i--){const r=byK.get(DO[i].n.key);if(!r||!r.on||!r.img)continue;const c=r.crop,lx=Math.floor(px-c.x),ly=Math.floor(py-c.y);
      if(lx<0||ly<0||lx>=r.img.width||ly>=r.img.height)continue;
      // hit test on the small copy (fast)
      const sm=APC.get(r.key);const a=sm?sm.cv.getContext('2d').getImageData(Math.min(sm.cv.width-1,Math.floor(lx*sm.cv.width/r.img.width)),Math.min(sm.cv.height-1,Math.floor(ly*sm.cv.height/r.img.height)),1,1).data[3]:r.img.getContext('2d').getImageData(lx,ly,1,1).data[3];
      if(a>20){const id=arrIdOf(r.key);if(id!=null){if(arrOpenTo(id))arrRender();pick(id)}return}}
    arrSelect(null)});
  $('#aNew').addEventListener('click',()=>{if(!ARR)return;const f=arrFolder('New Folder');const s=ARR_SEL!=null?arrFind(ARR_SEL):null;
    if(s&&!s.unk&&s.parent)s.parent.kids.splice(s.parent.kids.indexOf(s.n),0,f);else ARR.root.kids.unshift(f);ARR_SEL=f.id;arrRender();arrSelect(f.id)});
  $('#aDel').addEventListener('click',()=>{const s=ARR_SEL!=null?arrFind(ARR_SEL):null;if(!s||s.n.t!=='folder')return status('Pick a folder first. Its parts move up one level.');
    const list=s.unk?ARR.unk:s.parent.kids;list.splice(list.indexOf(s.n),1,...s.n.kids);ARR_SEL=null;arrMarkEyes();arrRender()});
  $('#aGroup').addEventListener('click',arrGroup);
  $('#aAuto').addEventListener('click',()=>{if(!rows.length)return;for(const r of rows)r.pivotMan=null;ARR=arrAuto(rows);ARR_SEL=null;arrRender();arrCheckSoon()});
  $('#reopen').addEventListener('click',()=>{resetFlow();document.body.classList.remove('editing');$('#choose').hidden=true;status('');scrollTo(0,0)});
})();
function arrMove(id,t){
  const many=ARR_MULTI.has(id)&&ARR_MULTI.size>1;
  // rows in the order they are shown, outermost only
  const vis=[...document.querySelectorAll('#arr .arow')].map(e=>+e.dataset.id);
  const nodes=many?arrPicked().sort((a,b)=>vis.indexOf(a.id)-vis.indexOf(b.id)):[(arrFind(id)||{}).n].filter(Boolean);if(!nodes.length)return;
  if(t.row){const tgt=arrFind(t.id);if(!tgt||nodes.some(n=>arrContains(n,tgt.n)))return status('A part cannot go inside itself.');
    const ns=nodes.map(n=>arrDetach(n.id));
    if(t.z==='inside'){tgt.n.kids.unshift(...ns);tgt.n.closed=false}
    else{const t2=arrFind(t.id),list=t2.unk?ARR.unk:t2.parent.kids,i=list.indexOf(t2.n);list.splice(t.z==='before'?i:i+1,0,...ns)}}
  else if(t.unk)ARR.unk.push(...nodes.map(n=>arrDetach(n.id)));
  else if(t.end)ARR.root.kids.push(...nodes.map(n=>arrDetach(n.id)));
  arrMarkEyes();arrAnchors();if(!many){ARR_SEL=id;ARR_MULTI=new Set([id])}arrRender()}
// open the folds above a part so it can be seen
function arrOpenTo(id){let ch=false;const w=(n,path)=>{if(n.id===id){path.forEach(p=>{if(p.closed){p.closed=false;ch=true}});return true}return n.kids.some(k=>w(k,path.concat(n)))};w(ARR.root,[]);ARR.unk.forEach(u=>w(u,[]));return ch}
function arrIdOf(key){let id=null;const w=n=>{if(n.t==='part'&&n.key===key)id=n.id;n.kids.forEach(w)};w(ARR.root);ARR.unk.forEach(w);return id}
// parts inside a blinking folder hide on blink in PNGTuber+ (no folders there)
function arrMarkEyes(){const byKey=new Map(rows.map(r=>[r.key,r]));for(const r of rows){r.arrEye=false;r.arrBlink=0;r.arrTalk=0}
  const w=(n,b,t)=>{if(n.t==='folder'){b=n.blink||b;t=n.talk||t}else{const r=byKey.get(n.key);if(r){r.arrBlink=b;r.arrTalk=t;r.arrEye=b===1}}n.kids.forEach(k=>w(k,b,t))};
  w(ARR.root,0,0);ARR.unk.forEach(u=>w(u,0,0))}

// ---- Model check ----
// 1) the same lines drawn in two parts (e.g. an Eyelash layer that also holds the nose and mouth lines):
//    line pixels (darker than their surroundings) at the same place in both parts.
// 2) tiny loose specks (a few pixels away from the rest of the part).
let arrCheckT=null;
function arrCheckSoon(){clearTimeout(arrCheckT);arrCheckT=setTimeout(()=>arrCheck().catch(e=>console.error(e)),300)}
const ACHK=new Map();  // per row key + crop: {lines mask, specks} at half size
function arrMasks(r){
  const c=r.crop,id=r.key+'|'+c.x+','+c.y+','+c.w+','+c.h+'|'+r.img.width;if(ACHK.has(id))return ACHK.get(id);
  const S=2,w=Math.max(1,Math.ceil(r.img.width/S)),h=Math.max(1,Math.ceil(r.img.height/S)),t=cnv(w,h),x=t.getContext('2d');
  x.drawImage(r.img,0,0,w,h);const d=x.getImageData(0,0,w,h).data;free(t);
  const L=new Float32Array(w*h),A=new Uint8Array(w*h);
  for(let i=0;i<w*h;i++){A[i]=d[i*4+3];L[i]=d[i*4]*.299+d[i*4+1]*.587+d[i*4+2]*.114}
  // mean luma of opaque pixels in a 7x7 box (integral images)
  const I=new Float64Array((w+1)*(h+1)),C=new Float64Array((w+1)*(h+1));
  // transparent pixels count as white, so an outline drawn on its own (nothing around it) is still a line
  for(let y=0;y<h;y++){let s=0,n=0;for(let xx=0;xx<w;xx++){const i=y*w+xx,o=A[i]>128;s+=o?L[i]:255;n+=1;I[(y+1)*(w+1)+xx+1]=I[y*(w+1)+xx+1]+s;C[(y+1)*(w+1)+xx+1]=C[y*(w+1)+xx+1]+n}}
  const R=3,line=new Uint8Array(w*h);let nl=0;
  for(let y=0;y<h;y++)for(let xx=0;xx<w;xx++){const i=y*w+xx;if(A[i]<=128||L[i]>175)continue;
    const x0=Math.max(0,xx-R),y0=Math.max(0,y-R),x1=Math.min(w,xx+R+1),y1=Math.min(h,y+R+1);
    const s=I[y1*(w+1)+x1]-I[y0*(w+1)+x1]-I[y1*(w+1)+x0]+I[y0*(w+1)+x0],n=C[y1*(w+1)+x1]-C[y0*(w+1)+x1]-C[y1*(w+1)+x0]+C[y0*(w+1)+x0];
    if(n&&L[i]<s/n-18){line[i]=1;nl++}}
  // loose specks: opaque islands of at most 6 (half-size) pixels
  const seen=new Uint8Array(w*h),st=[];let specks=0,biggest=0;
  for(let i=0;i<w*h;i++){if(A[i]<=40||seen[i])continue;let n=0;st.push(i);seen[i]=1;
    while(st.length){const p=st.pop();n++;const px=p%w,py=(p/w)|0;
      for(const q of [px>0?p-1:-1,px<w-1?p+1:-1,py>0?p-w:-1,py<h-1?p+w:-1])if(q>=0&&!seen[q]&&A[q]>40){seen[q]=1;st.push(q)}}
    if(n<=6)specks++;if(n>biggest)biggest=n}
  const m={S,w,h,x:c.x,y:c.y,line,nl,specks:biggest>60?specks:0};ACHK.set(id,m);return m;
}
async function arrCheck(){
  const out=$('#acheck');if(!arrOn()||!rows.length){out.innerHTML='';return}
  $('#acheckh').textContent='Model check: checking …';out.innerHTML='';
  const list=rows.filter(r=>r.on&&r.img&&!r.anim),M=new Map();
  for(const r of list){M.set(r.key,arrMasks(r));await new Promise(z=>setTimeout(z,0))}
  const issues=[];
  for(let a=0;a<list.length;a++)for(let b=a+1;b<list.length;b++){
    const A=list[a],B=list[b],ma=M.get(A.key),mb=M.get(B.key);if(!ma.nl||!mb.nl)continue;
    if(A.clipOfKey===B.key||B.clipOfKey===A.key)continue;
    // open/closed mouth or eyes never show together: shared lines are fine there
    if((A.talk&&B.talk&&A.talk!==B.talk)||(A.blink&&B.blink&&A.blink!==B.blink)||(A.arrEye&&B.blink===2)||(B.arrEye&&A.blink===2))continue;
    const x0=Math.max(ma.x,mb.x),y0=Math.max(ma.y,mb.y),x1=Math.min(ma.x+ma.w*2,mb.x+mb.w*2),y1=Math.min(ma.y+ma.h*2,mb.y+mb.h*2);if(x1<=x0||y1<=y0)continue;
    let both=0;
    for(let y=y0;y<y1;y+=2)for(let x=x0;x<x1;x+=2){const ia=((y-ma.y)>>1)*ma.w+((x-ma.x)>>1),ib=((y-mb.y)>>1)*mb.w+((x-mb.x)>>1);
      if(ma.line[ia]&&mb.line[ib])both++}
    const small=ma.nl<mb.nl?A:B,big=small===A?B:A,ratio=both/Math.min(ma.nl,mb.nl);
    if(both>=15&&ratio>=.5)issues.push({kind:'dup',keys:[big.key,small.key],text:`“${big.name}” also has the lines of “${small.name}” (${Math.round(ratio*100)}% of them, same place). In the app they show twice and look doubled when parts move. Erase them from one of the two layers in the PSD.`})}
  const sp=list.filter(r=>M.get(r.key).specks);
  if(sp.length)issues.push({kind:'speck',keys:[sp[0].key],text:'Tiny loose specks (a few pixels away from the rest of the part), usually leftover brush dust: '+sp.map(r=>r.name+' ('+M.get(r.key).specks+')').join(', ')+'.'})
  $('#acheckh').textContent=issues.length?'Model check: '+issues.length+' thing'+(issues.length>1?'s':'')+' to look at':'Model check: nothing found ✓';
  out.innerHTML=issues.length?'<ul>'+issues.map((s,i)=>`<li class="k-${s.kind}" data-i="${i}">${esc(s.text)}</li>`).join('')+'</ul>':'';
  out.onclick=e=>{const li=e.target.closest('li');if(!li)return;const s=issues[+li.dataset.i];if(s&&s.keys[0]){const id=arrIdOf(s.keys[0]);if(id!=null){if(arrOpenTo(id))arrRender();arrSelect(id)}}};
}

// ---- settings actions (strip and right-click menu) ----
function arrAct(t){const set=t.closest('[data-set]'),z=t.closest('[data-z]'),cmd=t.closest('[data-cmd]');if(!set&&!z&&!cmd)return false;
  const f=ARR_SEL!=null?arrFind(ARR_SEL):null;if(!f)return true;const n=f.n,r=n.t==='part'?rows.find(x=>x.key===n.key):null;
  if(set){const k=set.dataset.set,v=+set.dataset.v,nodeKey=false;for(const m of arrPicked()){const q=m.t==='part'&&!nodeKey?rows.find(x=>x.key===m.key):null;if(q){q[k]=v;q.auto=false}else m[k]=v}arrMarkEyes();arrMotionRows();arrRender();if(!$('#amenu').hidden)arrMenu()}
  if(z)arrDepth(z.dataset.z);
  if(cmd){const c=cmd.dataset.cmd;arrMenuClose();
    if(c==='ren'){const s=document.querySelector(`[data-ren="${n.id}"]`);if(s)s.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))}
    if(c==='use'&&r){const v=!r.on;for(const k of arrPickedKeys()){const q=rows.find(x=>x.key===k);if(q)q.on=v}$('#count').textContent=countText();arrRender()}
    if(c==='fold'){const nf=arrFolder('New Folder');if(n.t==='folder'){n.kids.unshift(nf);n.closed=false}else{const list=f.unk?ARR.unk:f.parent.kids;list.splice(list.indexOf(n),0,nf)}ARR_SEL=nf.id;arrRender();arrSelect(nf.id)}
    if(c==='del'&&n.t==='folder'){const list=f.unk?ARR.unk:f.parent.kids;list.splice(list.indexOf(n),1,...n.kids);ARR_SEL=null;arrMarkEyes();arrRender()}
    if(c==='group')arrGroup();
    if(c==='autoz'){arrAutoZ();arrRender()}
    if(c==='anchor'){for(const k of arrPickedKeys()){const x=rows.find(q=>q.key===k);if(x)x.pivotMan=null}for(const m of arrPicked())if(m.t==='folder'){m.pivot=null;m.pivotMan=false}arrAnchors();arrPreview()}}
  return true}
// ---- depth, like Remix: every part and folder has its own Z (0 by default, steps of 1), counted from its parent.
// What is in front = Z added up along the parents; with equal Z the tree order decides (a child over its parent,
// a row higher in its folder over the rows below it).
function arrWalk(){const out=[];if(!ARR)return out;
  const w=(n,abs,par)=>{const a=abs+(n.z||0);out.push({n,abs:a,par});for(let i=n.kids.length-1;i>=0;i--)w(n.kids[i],a,n)};
  for(let i=ARR.root.kids.length-1;i>=0;i--)w(ARR.root.kids[i],0,null);for(let i=ARR.unk.length-1;i>=0;i--)w(ARR.unk[i],0,null);return out}
// parts back to front, as they are drawn
function arrDrawOrder(){return arrWalk().map((e,i)=>({...e,i})).sort((a,b)=>a.abs-b.abs||a.i-b.i).filter(e=>e.n.t==='part')}
// tree order (parents first, lower rows first): the order of the sprites in the file
function arrZIdx(){const m=new Map();if(!ARR){rows.forEach((r,i)=>m.set(r.key,i));return m}arrWalk().forEach((e,i)=>{if(e.n.t==='part')m.set(e.n.key,i)});return m}
function arrTIdxOfNode(id){const L=arrWalk();for(let i=0;i<L.length;i++)if(L[i].n.id===id)return i;return 0}
function arrNodeZ(key){const id=arrIdOf(key),f=id!=null?arrFind(id):null;return f?f.n.z||0:0}
let ARR_ZT=0;function arrDepth(dir){const P=arrPicked();if(!P.length)return;for(const n of P)n.z=(n.z||0)+(dir==='up'?1:-1);ARR_ZT=Date.now()+2000;setTimeout(arrPreview,2050);
  if(ARR_VIEW==='depth')arrRender();else{arrInsp();arrPreview()}if(!$('#amenu').hidden)arrMenu()}
// starting Z values: the smallest whole numbers that keep the PSD look (only parts that overlap are compared)
function arrAutoZ(){if(!ARR)return;const byKey=new Map(rows.map(r=>[r.key,r])),idx=new Map(rows.map((r,i)=>[r.key,i]));
  const all=[];const w=n=>{n.z=0;all.push(n);n.kids.forEach(w)};ARR.root.kids.forEach(w);ARR.unk.forEach(w);
  const T=new Map();arrWalk().forEach((e,i)=>T.set(e.n.id,i));
  const parts=all.filter(n=>n.t==='part'&&byKey.get(n.key)),par=new Map(),ppart=new Map();
  const wp=(n,p,pp)=>{par.set(n.id,p);ppart.set(n.id,pp);for(const k of n.kids)wp(k,n,n.t==='part'?n:pp)};ARR.root.kids.forEach(k=>wp(k,null,null));ARR.unk.forEach(k=>wp(k,null,null));
  const over=(a,b)=>{const A=byKey.get(a.key),B=byKey.get(b.key),c=A.crop,d=B.crop;if(c.x>=d.x+d.w||d.x>=c.x+c.w||c.y>=d.y+d.h||d.y>=c.y+c.h)return false;
    const g=A.geo,h=B.geo;if(!g||!h||!g.n||!h.n||g.k!==h.k||g.gw!==h.gw)return true;
    const x0=Math.max(g.gb[0],h.gb[0]),y0=Math.max(g.gb[1],h.gb[1]),x1=Math.min(g.gb[2],h.gb[2]),y1=Math.min(g.gb[3],h.gb[3]);
    for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){const i=y*g.gw+x;if(g.m[i]&&h.m[i])return true}return false};
  parts.sort((a,b)=>idx.get(a.key)-idx.get(b.key));
  const abs=new Map();
  for(let j=0;j<parts.length;j++){const b=parts[j],rb=byKey.get(b.key);
    // a clipped part keeps Z 0 on the part that clips it
    if(rb.clipOfKey){const p=ppart.get(b.id);abs.set(b.id,p?abs.get(p.id)??0:0);continue}
    let v=0;for(let i=0;i<j;i++){const a=parts[i];if(!over(a,b))continue;v=Math.max(v,(abs.get(a.id)??0)+(T.get(a.id)<T.get(b.id)?0:1))}abs.set(b.id,v)}
  // folders draw nothing: they keep Z 0, so a part's Z is counted from its nearest part above it
  for(const n of parts){const p=ppart.get(n.id);n.z=(abs.get(n.id)||0)-(p?abs.get(p.id)||0:0)}}
addEventListener('keydown',e=>{if(!document.body.classList.contains('editing')||!(e.ctrlKey||e.metaKey)||ARR_SEL==null)return;if(e.target.closest('input,textarea,select'))return;
  if(e.key===']'){e.preventDefault();arrDepth('up')}if(e.key==='['){e.preventDefault();arrDepth('down')}if(e.key==='g'||e.key==='G'){e.preventDefault();arrGroup()}});
// ---- right-click menu ----
function arrMenu(x,y){const m=$('#amenu'),f=ARR_SEL!=null?arrFind(ARR_SEL):null;if(!f)return;const n=f.n,r=n.t==='part'?rows.find(q=>q.key===n.key):null,g=arrSegs(n,r);
  m.innerHTML=`<div class="mrow"><b>${ARR_MULTI.size>1?ARR_MULTI.size+' picked':esc(r?r.name:n.name)}</b></div><div class="mrow"><span>Eyes</span>${g.eyes}</div><div class="mrow"><span>Mouth</span>${g.mouth}</div><div class="mrow"><span>Depth</span>${arrZBtns()}</div><div class="mrow"><span>Motion</span>${g.mo}</div><hr><button class="mi" data-cmd="group">Group into a folder (Ctrl+G)</button>
  <button class="mi" data-cmd="ren">Rename</button>${r?`<button class="mi" data-cmd="use">${r.on?'Leave out of the model':'Use in the model'}</button>`:''}<button class="mi" data-cmd="fold">${n.t==='folder'?'New folder inside':'New folder here'}</button>${n.t==='folder'?'<button class="mi" data-cmd="del">Remove folder (keep its parts)</button>':''}<button class="mi" data-cmd="anchor">Reset anchor${n.kids.length?'s':''}</button><button class="mi" data-cmd="autoz">Z of every part from the PSD again</button>`;
  if(x!=null){m.hidden=false;const b=m.getBoundingClientRect();m.style.left=Math.min(x,innerWidth-b.width-8)+'px';m.style.top=Math.min(y,innerHeight-b.height-8)+'px'}}
function arrMenuClose(){$('#amenu').hidden=true}
$('#arr').addEventListener('contextmenu',e=>{const row=e.target.closest('.arow');if(!row)return;e.preventDefault();const id=+row.dataset.id;if(!ARR_MULTI.has(id))arrSelect(id);arrMenu(e.clientX,e.clientY)});
$('#apv').addEventListener('contextmenu',e=>{if(ARR_SEL==null)return;e.preventDefault();arrMenu(e.clientX,e.clientY)});
$('#amenu').addEventListener('click',e=>arrAct(e.target));
addEventListener('pointerdown',e=>{if(!$('#amenu').hidden&&!e.target.closest('#amenu'))arrMenuClose()},true);
addEventListener('keydown',e=>{if(e.key==='Escape')arrMenuClose()});
// ---- anchors ----
// default: where the part meets its parent part (head base on the neck, hair on the head ...), else its centre.
// A dot moved by hand (pivotMan) stays.
function arrAnchors(){if(!ARR)return;const byKey=new Map(rows.map(r=>[r.key,r])),head=rows.filter(r=>arrClass(r)==='headbase').sort((a,b)=>b.crop.w*b.crop.h-a.crop.w*a.crop.h)[0];
  // (a part inside a folder turns around its own centre, like the face parts in Hadi's rig; a joint sits a quarter of
  // the way in from the edge it shares with the parent, as in his rig: head base at the chin, not at its lowest pixel)
  const w=(n,parentPart,inFolder)=>{if(n.t==='part'){const r=byKey.get(n.key);
      if(r&&!r.pivotMan&&r.geo&&r.geo.n){const p=parentPart&&!r.clipOfKey?byKey.get(parentPart.key):null,c=arrClass(r),g=r.geo,hb=head&&head.geo&&head.geo.n?head.geo.box:null;
        // from his rig: hair turns around its root on the scalp (top, toward the head), ears around the side that meets the head,
        // the torso low in its middle (74% down)
        if(hb&&r!==head&&['hair','fronthair','backhair'].includes(c))r.pivot=attach(g,(hb[0]+hb[2])/2,hb[1]+(hb[3]-hb[1])*.2,null);
        else if(hb&&c==='ear')r.pivot=attach(g,head.geo.cx,g.cy,null);
        else if(c==='body'&&!p)r.pivot=attach(g,g.cx,g.box[1]+(g.box[3]-g.box[1])*.74,null);
        else if(p&&p.geo&&p.geo.n&&!['brow','nose','mouth','blush','eye'].includes(c)&&(inFolder?['arm','leg','tail','wing','cloth','horn','headwear'].includes(c):true)){const j=c==='arm'?attach(r.geo,p.geo.cx,r.geo.box[1],p.geo):attach(r.geo,p.geo.cx,p.geo.cy,p.geo),t=[j[0]+(r.geo.cx-j[0])*.25,j[1]+(r.geo.cy-j[1])*.25];r.pivot=attach(r.geo,t[0],t[1],null)}
        else r.pivot=[Math.round(r.crop.x+r.crop.w/2),Math.round(r.crop.y+r.crop.h/2)]}  // middle of its box (eyes: between the two eyes)
      n.kids.forEach(k=>w(k,n,false))}else n.kids.forEach(k=>w(k,parentPart,true))};
  ARR.root.kids.forEach(k=>w(k,null,false));ARR.unk.forEach(k=>w(k,null,false));
  // Arms folder: turns around the middle of the shoulders (in his rig the Arm folder sits on the shoulder line)
  const fw=n=>{if(n.t==='folder'&&n.mo==='arms'&&!n.pivotMan){const ps=n.kids.map(k=>k.t==='part'&&byKey.get(k.key)).filter(r=>r&&r.pivot);
      if(ps.length)n.pivot=[Math.round(ps.reduce((a,r)=>a+r.pivot[0],0)/ps.length),Math.round(ps.reduce((a,r)=>a+r.pivot[1],0)/ps.length)]}n.kids.forEach(fw)};ARR.root.kids.forEach(fw)}
const ADOT={drag:null,justDragged:false};
function arrDotList(f){const out=[];if(!ARR)return out;const show=$('#aDots').checked,byKey=new Map(rows.map(r=>[r.key,r])),sel=f?f.n:null;
  const kids=new Set(sel?sel.kids.map(k=>k.id):[]);
  const w=n=>{if(n.t==='part'){const r=byKey.get(n.key);if(r&&r.on&&r.pivot&&(show||n===sel))out.push({n,r,p:r.pivot,big:n===sel,kid:kids.has(n.id)})}
    else if(n===sel&&n!==ARR.root){out.push({n,p:arrFolderPivot(n),big:true,folder:true})}n.kids.forEach(w)};
  ARR.root.kids.forEach(w);ARR.unk.forEach(w);return out}
function arrFolderPivot(n){if(n.pivot)return n.pivot;let b=null;for(const k of arrSubtreeKeys(n)){const r=rows.find(q=>q.key===k);if(!r||!r.on)continue;const c=r.crop;b=b?[Math.min(b[0],c.x),Math.min(b[1],c.y),Math.max(b[2],c.x+c.w),Math.max(b[3],c.y+c.h)]:[c.x,c.y,c.x+c.w,c.y+c.h]}return b?[(b[0]+b[2])/2,(b[1]+b[3])/2]:[W/2,H/2]}
function arrDots(x,k,dpr,f){const L=arrDotList(f);APV.dots=L;
  for(const d of L.filter(d=>!d.big)){x.beginPath();x.arc(d.p[0]*k,d.p[1]*k,(d.kid?5:4)*dpr,0,7);x.fillStyle=d.kid?'#c4b2ff':'#ffffffcc';x.fill();x.lineWidth=1.5*dpr;x.strokeStyle='#5b4a8a';x.stroke()}
  for(const d of L.filter(d=>d.big)){x.beginPath();x.arc(d.p[0]*k,d.p[1]*k,9*dpr,0,7);x.fillStyle=d.folder?'#9b7cf2':'#ff7aa8';x.fill();x.lineWidth=3*dpr;x.strokeStyle='#fff';x.stroke()}}
(function arrDotWire(){const cv=$('#apv');
  const at=e=>{const b=cv.getBoundingClientRect(),sx=cv.width/b.width;return [(e.clientX-b.left)*sx,(e.clientY-b.top)*sx,sx]};
  cv.addEventListener('pointerdown',e=>{if(MO.on||!APV||e.button!==0)return;
    if((e.ctrlKey||e.metaKey)&&ARR_MULTI.size){e.preventDefault();const [px,py]=at(e),k=APV.k,p=[Math.round(px/k),Math.round(py/k)];
      // every picked row, also one that sits inside another picked row (Hand and its Hand Copy)
      for(const id of ARR_MULTI){const f=arrFind(id);if(!f)continue;const n=f.n;if(n.t==='folder'){n.pivot=p.slice();n.pivotMan=true}else{const r=rows.find(q=>q.key===n.key);if(r){r.pivot=p.slice();r.pivotMan=true}}}
      ADOT.justDragged=true;arrPreview();return}
    if(!APV.dots)return;const [px,py,sx]=at(e),k=APV.k;let best=null,bd=14*sx;
    for(const d of APV.dots){const v=Math.hypot(d.p[0]*k-px,d.p[1]*k-py)-(d.big?4*sx:0);if(v<bd){bd=v;best=d}}
    if(!best)return;e.preventDefault();cv.setPointerCapture(e.pointerId);ADOT.drag={d:best,id:e.pointerId,moved:false};if(!best.big)arrSelect(best.n.id)});
  cv.addEventListener('pointermove',e=>{const g=ADOT.drag;if(!g||e.pointerId!==g.id)return;const [px,py]=at(e),k=APV.k,p=[Math.round(px/k),Math.round(py/k)];
    g.moved=true;if(g.d.folder){g.d.n.pivot=p;g.d.n.pivotMan=true}else{g.d.r.pivot=p;g.d.r.pivotMan=true}arrPreview()});
  const up=e=>{const g=ADOT.drag;if(!g||e.pointerId!==g.id)return;ADOT.drag=null;ADOT.justDragged=g.moved};
  cv.addEventListener('pointerup',up);cv.addEventListener('pointercancel',up);
  $('#aDots').addEventListener('change',arrPreview);$('#aFade').addEventListener('change',arrPreview);
  $('#aview').addEventListener('click',e=>{const b=e.target.closest('[data-view]');if(!b)return;ARR_VIEW=b.dataset.view;arrRender()})})();
globalThis.__arr=()=>({APV,ARR,rows});  // for tests

// Ctrl+G: the picked rows go into a new folder, placed where the first of them was
function arrGroup(){const vis=[...document.querySelectorAll('#arr .arow')].map(e=>+e.dataset.id);const P=arrPicked().sort((a,b)=>vis.indexOf(a.id)-vis.indexOf(b.id));if(!P.length||ARR_VIEW!=='tree')return;
  const f0=arrFind(P[0].id),list=f0.unk?ARR.unk:f0.parent.kids,nf=arrFolder('Group');list.splice(list.indexOf(P[0]),0,nf);
  for(const n of P)nf.kids.push(arrDetach(n.id));arrMarkEyes();arrAnchors();ARR_SEL=nf.id;ARR_MULTI=new Set([nf.id]);arrRender()}
// the line from the picked row up to its parent is coloured
function arrParentMark(){document.querySelectorAll('.anode.pk').forEach(e=>e.classList.remove('pk'));
  for(const id of ARR_MULTI){const row=document.querySelector(`#atree .arow[data-id="${id}"]`);const p=row&&row.parentElement.parentElement.closest('.anode');if(p)p.classList.add('pk')}}


// ===== Motion template (from Hadi's Wendigo rig, Dec 16): each node gets a role; the values are his,
// made relative to the size of the part (moves) so they fit any canvas size. Rotations are in radians;
// min > max means it turns the other way. drag = rotation drag (Remix rdragStr, PNGTuber+ rotDrag), signed by side.
const MOT={
  none:{label:'None'},
  body:{label:'Body',pos:[.0168,0],of:'self',rot:[-.05,.05],stretch:2},
  arms:{label:'Arms folder',rot:[.05,-.05]},
  arm:{label:'Arm / hand',drag:2.28},
  sleeve:{label:'Sleeve (on arm)',drag:4.56,rot:[.1,-.1]},
  leg:{label:'Leg',rot:[.05,-.05]},
  neck:{label:'Neck',rot:[-.02,.02]},
  head:{label:'Head',rot:[.07,-.07]},
  face:{label:'Face (parallax)',pos:[.0047,.0071],of:'head'},
  hair:{label:'Hair folder',rot:[-.07,.07]},
  hood:{label:'Hood',rot:[-.05,.05]},
  pupil:{label:'Pupil (follows mouse)',pos:[.06,.093],of:'clip'}};
function arrAutoMotion(){if(!ARR)return;const byKey=new Map(rows.map(r=>[r.key,r]));
  const head=rows.filter(r=>arrClass(r)==='headbase').sort((a,b)=>b.crop.w*b.crop.h-a.crop.w*a.crop.h)[0];
  const body=rows.filter(r=>arrClass(r)==='body').sort((a,b)=>b.crop.w*b.crop.h-a.crop.w*a.crop.h)[0];
  const w=(n,par)=>{const r=n.t==='part'?byKey.get(n.key):null,c=r?arrClass(r):null,pr=par&&par.t==='part'?byKey.get(par.key):null;let m='none';
    n.head=!!(r&&head&&r.key===head.key);
    if(n.head)m='head';else if(r&&body&&r.key===body.key)m='body';
    else if(n.t==='folder'){if(/^face$/i.test(n.name))m='face';else if(/^hair$/i.test(n.name))m='hair';else if(/^arms?$/i.test(n.name))m='arms'}
    else if(r&&r.eyeRole==='pupil'&&r.clipOfKey)m='pupil';
    else if(c==='nose')m='face';
    else if(c==='neck')m='neck';else if(c==='leg')m='leg';
    else if(c==='arm')m=pr&&arrClass(pr)==='arm'?'sleeve':'arm';
    else if(c==='cloth'&&/hood|tudung/i.test(r.name)&&!/back|belakang/i.test(r.name))m='hood';
    n.mo=m;n.kids.forEach(k=>w(k,n))};
  ARR.root.kids.forEach(k=>w(k,null));ARR.unk.forEach(k=>w(k,null));arrMotionRows()}
// which side a part is on (left of the body centre = -1), for the sign of the drag
function arrSide(r){const b=rows.find(q=>arrClass(q)==='body');const cx=b?b.crop.x+b.crop.w/2:W/2;return r.crop.x+r.crop.w/2<cx?-1:1}
function arrMotionRows(){const byKey=new Map(rows.map(r=>[r.key,r]));const w=n=>{if(n.t==='part'){const r=byKey.get(n.key);if(r)r.motion='rigid'}n.kids.forEach(w)};ARR.root.kids.forEach(w);ARR.unk.forEach(w)}
function arrHeadNode(){let h=null;const w=n=>{if(h)return;if(n.t==='part'&&n.head)h=n;n.kids.forEach(w)};ARR.root.kids.forEach(w);return h}
// size a "pos" fraction is taken of
function arrRef(n,P){const byKey=new Map(rows.map(r=>[r.key,r])),r=n.t==='part'?byKey.get(n.key):null;
  if(P.of==='self'&&r)return [r.crop.w,r.crop.h];
  if(P.of==='clip'&&r&&r.clipOfKey){const s=byKey.get(r.clipOfKey);if(s)return [s.crop.w,s.crop.h]}
  const h=arrHeadNode(),hr=h?byKey.get(h.key):null;return hr?[hr.crop.w,hr.crop.h]:[W/3,H/3]}
// Remix states for a node (sc = output scale)
function arrMotionState(n,sc){const st={};if(!n||!n.mo||n.mo==='none')return st;const P=MOT[n.mo];if(!P)return st;
  if(P.pos){const [rw,rh]=arrRef(n,P),x=Math.max(1,Math.round(rw*P.pos[0]*sc)),y=Math.round(rh*P.pos[1]*sc);
    Object.assign(st,{follow_type:I(0),pos_x_min:F(-x),pos_x_max:F(x),pos_y_min:F(-y),pos_y_max:F(y)})}
  if(P.rot)Object.assign(st,{follow_type2:I(0),rot_min:F(P.rot[0]),rot_max:F(P.rot[1])});
  if(P.drag){const r=rows.find(q=>q.key===n.key);st.rdragStr=F(+(P.drag*(r?arrSide(r):1)).toFixed(2))}
  if(P.stretch)st.stretchAmount=F(P.stretch);
  return st}
function arrNodeOfKey(key){const id=arrIdOf(key);return id!=null?(arrFind(id)||{}).n:null}
// PNGTuber+: only the rotation drag carries over
function arrPlusDrag(key){const n=arrNodeOfKey(key),P=n&&MOT[n.mo];if(!P||!P.drag)return 0;const r=rows.find(q=>q.key===key);return +(P.drag*(r?arrSide(r):1)).toFixed(2)}

// ---- Test view ----
const MO={on:false,raf:0,mx:0,my:0,tx:0,ty:0,vol:0,talk:false,talkT:0,blinkT:0,blink:false,bounce:0,bv:0,src:null,audio:null,an:null,sway:new Map(),last:0};
function arrTestUI(){const t=MO.on;document.querySelectorAll('#amode button').forEach(b=>b.setAttribute('aria-pressed',String((b.dataset.mode==='test')===t)));
  $('#atest').hidden=!t;$('#aDotsL').hidden=t;if(t){if(!MO.raf)MO.raf=requestAnimationFrame(arrTick)}else{cancelAnimationFrame(MO.raf);MO.raf=0;arrStopVoice();arrPreview()}}
function arrTick(ts){MO.raf=requestAnimationFrame(arrTick);const dt=Math.min(.05,(ts-(MO.last||ts))/1000);MO.last=ts;
  // smoothed mouse
  const fol=$('#tFollow').checked;const a=1-Math.exp(-dt*8);MO.tx+=((fol?MO.mx:0)-MO.tx)*a;MO.ty+=((fol?MO.my:0)-MO.ty)*a;
  // voice level
  if(MO.an){const d=new Uint8Array(MO.an.fftSize);MO.an.getByteTimeDomainData(d);let s=0;for(const v of d)s+=(v-128)*(v-128);const rms=Math.sqrt(s/d.length)/128;MO.vol+=(Math.min(1,rms*4)-MO.vol)*.5}else MO.vol*=.8;
  const talkNow=MO.vol>.08;if(talkNow)MO.talkT=.18;else MO.talkT-=dt;MO.talk=MO.talkT>0;
  // bounce like Remix "Bouncy" (gravity 575.5, jump 250 px/s in his model, whose torso is 833 px tall): a jump whenever it lands while talking
  {const b=rows.find(q=>arrClass(q)==='body'),s=b?b.crop.h/833:H/5000*2.4;if(MO.talk&&MO.bounce>=0&&$('#tBounce').checked)MO.bv=-250*s;
   MO.bv+=575.5*s*dt;MO.bounce+=MO.bv*dt;if(MO.bounce>0){MO.bounce=0;MO.bv=0}}
  // blink every 3-5 s for 0.15 s
  if($('#tBlink').checked){MO.blinkT-=dt;if(MO.blinkT<=0){MO.blink=!MO.blink;MO.blinkT=MO.blink?.15:3+Math.random()*2}}else MO.blink=false;
  arrDrawTest(dt)}
function arrNodeVisible(n,r){const b=r?r.blink||0:n.blink||0,t=r?r.talk||0:n.talk||0;
  if(b===1&&MO.blink)return false;if(b===2&&!MO.blink)return false;if(t===1&&MO.talk)return false;if(t===2&&!MO.talk&&!(r&&r.anim))return false;return true}
function arrDrawTest(dt){
  const cv=$('#apv'),wr=$('#apvw');if(!wr||!W)return;const dpr=Math.min(2,devicePixelRatio||1),k=Math.min((wr.clientWidth||500)/W,(wr.clientHeight||600)/H)*dpr;
  const w=Math.max(1,Math.round(W*k)),h=Math.max(1,Math.round(H*k));if(cv.width!==w||cv.height!==h){cv.width=w;cv.height=h}cv.style.width=w/dpr+'px';cv.style.height=h/dpr+'px';
  const x=cv.getContext('2d');x.setTransform(1,0,0,1,0,0);x.clearRect(0,0,w,h);
  const byKey=new Map(rows.map(r=>[r.key,r])),hn=arrHeadNode(),hr=hn?byKey.get(hn.key):null,hw=hr?hr.crop.w:W/3,hh=hr?hr.crop.h:H/3;
  const wig=$('#tWiggle').checked;
  // world matrix of every node: parent matrix x (move by follow) x (turn around its anchor)
  const M=new Map(),vis=new Map(),mul=(a,b)=>[a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]];
  const rotAt=(ang,p)=>{const c=Math.cos(ang),s=Math.sin(ang);return [c,s,-s,c,p[0]-c*p[0]+s*p[1],p[1]-s*p[0]-c*p[1]]};
  const root=[1,0,0,1,0,MO.bounce];
  // Remix-like: follow (move toward the mouse within its range), turn (rotation range by mouse x), rotation drag
  // (lags behind the sideways speed of its anchor), auto wag for tails, squash/stretch of the body on the bounce
  const lerp=(a,b,t)=>a+(b-a)*t,ux=(MO.tx+1)/2;
  const walk=(n,P,on)=>{const r=n.t==='part'?byKey.get(n.key):null;let m=P;const T=MOT[n.mo]||MOT.none;
    let dx=0,dy=0;if(T.pos){const [rw,rh]=arrRef(n,T);dx=MO.tx*rw*T.pos[0];dy=MO.ty*rh*T.pos[1]}
    m=mul(m,[1,0,0,1,dx,dy]);
    const piv=n.t==='part'?(r&&(r.append&&r.app?r.app.origin:r.pivot))||[W/2,H/2]:arrFolderPivot(n);
    let ang=0;if(T.rot&&$('#tFollow').checked)ang+=lerp(T.rot[0],T.rot[1],ux)-lerp(T.rot[0],T.rot[1],.5);
    // rotation drag: a spring toward -(sideways speed) x strength
    const wx=m[0]*piv[0]+m[2]*piv[1]+m[4],s=MO.sway.get(n.id)||{a:0,v:0,x:wx};const vx=(wx-s.x)/Math.max(dt,1e-3);s.x=wx;
    let drag=T.drag?T.drag*(r?arrSide(r):1):0;if(r&&r.append)drag=3;
    if(drag&&wig){const target=Math.max(-.5,Math.min(.5,-vx*drag*.00012));s.v+=((target-s.a)*70-s.v*10)*dt;s.a+=s.v*dt}else{s.a*=.9;s.v=0}
    MO.sway.set(n.id,s);ang+=s.a;
    if(r&&r.append&&wig&&/tail|ekor/i.test(r.name))ang+=Math.sin(performance.now()/1000*2*Math.PI*.55+n.id)*.22;
    if(ang)m=mul(m,rotAt(ang,piv));
    if(T.stretch&&MO.bv){const q=Math.max(-.08,Math.min(.08,-MO.bv*T.stretch*.00002)),sy=1+q,sx=1-q*.5;m=mul(m,[sx,0,0,sy,piv[0]-sx*piv[0],piv[1]-sy*piv[1]])}
    M.set(n.id,m);const v=on&&(!r||r.on)&&arrNodeVisible(n,r);vis.set(n.id,v);
    for(const kd of n.kids)walk(kd,m,v)};
  for(const n of ARR.root.kids)walk(n,root,true);for(const n of ARR.unk)walk(n,root,true);
  // draw in the Remix order; a part that clips its children (sclera) is drawn with them on its own layer
  const order=arrDrawOrder(),done=new Set();
  const drawPart=(ctx,n,r)=>{const m=M.get(n.id);ctx.setTransform(k*m[0],k*m[1],k*m[2],k*m[3],k*m[4],k*m[5]);
    let img=r.img,smk=r.key;if(r.anim&&r.frames&&r.frames.length){const i=Math.min(r.frames.length-1,Math.round(Math.min(1,MO.vol*2.2)*(r.frames.length-1)));img=r.frames[i].cv;smk=r.key+'#'+i}
    const sm=arrSmallImg(smk,img,k);ctx.drawImage(sm,r.crop.x,r.crop.y,img.width,img.height)};
  let tmp=null;
  for(const e of order){const n=e.n,r=byKey.get(n.key);if(!r||done.has(n.id)||!vis.get(n.id))continue;
    const kids=n.kids.filter(c=>{const q=c.t==='part'&&byKey.get(c.key);return q&&q.clipOfKey===r.key});
    if(kids.length){if(!tmp){tmp=cnv(w,h)}const t=tmp.getContext('2d');t.setTransform(1,0,0,1,0,0);t.clearRect(0,0,w,h);drawPart(t,n,r);t.globalCompositeOperation='source-atop';
      for(const c of kids){done.add(c.id);if(vis.get(c.id))drawPart(t,c,byKey.get(c.key))}t.globalCompositeOperation='source-over';x.setTransform(1,0,0,1,0,0);x.drawImage(tmp,0,0)}
    else drawPart(x,n,r)}
  if(tmp)free(tmp);x.setTransform(1,0,0,1,0,0);
  $('#tVol').style.width=Math.round(MO.vol*100)+'%';}
const APS=new Map();function arrSmallImg(key,img,k){const c=APS.get(key);if(c&&c.img===img&&c.k>=k*.98&&c.k<=k*1.6)return c.cv;if(c)free(c.cv);
  const cv=shrink(img,Math.max(1,Math.round(img.width*k)),Math.max(1,Math.round(img.height*k)));APS.set(key,{cv,img,k});return cv}
// ---- voices: a made-up sentence (syllables with pauses, like speech) or the microphone ----
function arrStopVoice(){try{MO.src&&MO.src.stop&&MO.src.stop()}catch(e){}try{MO.stream&&MO.stream.getTracks().forEach(t=>t.stop())}catch(e){}MO.src=null;MO.stream=null;MO.an=null;$('#tSay').textContent='▶ Say a sentence';$('#tMic').textContent='🎤 Mic'}
function arrCtx(){if(!MO.audio)MO.audio=new (window.AudioContext||window.webkitAudioContext)();if(MO.audio.state==='suspended')MO.audio.resume();return MO.audio}
function arrSay(){if(MO.src){arrStopVoice();return}const ac=arrCtx(),sr=ac.sampleRate,len=Math.round(sr*5.2),buf=ac.createBuffer(1,len,sr),d=buf.getChannelData(0);
  // "syllables": a buzzing voice with two vowel formants, each 0.12-0.25 s, short gaps, two pauses between "words"
  let t=.15;const syl=[];let words=[3,2,4,1,3,2];for(const n of words){for(let i=0;i<n;i++){const L=.12+Math.random()*.13;syl.push([t,L,['a','e','i','o','u'][Math.floor(Math.random()*5)]]);t+=L+.03}t+=.25}
  const F={a:[800,1200],e:[500,1900],i:[300,2300],o:[500,900],u:[350,800]};
  for(const [s,L,v] of syl){const i0=Math.round(s*sr),n=Math.round(L*sr),f0=140+Math.random()*50,[f1,f2]=F[v];let ph=0;
    for(let i=0;i<n&&i0+i<len;i++){const tt=i/sr,env=Math.sin(Math.PI*i/n)**.6;ph+=f0/sr;const saw=(ph%1)*2-1;
      d[i0+i]+=env*.35*(Math.sin(2*Math.PI*f1*tt)*.6+Math.sin(2*Math.PI*f2*tt)*.3)*(.5+.5*saw)}}
  const src=ac.createBufferSource();src.buffer=buf;const an=ac.createAnalyser();an.fftSize=512;src.connect(an);an.connect(ac.destination);src.start();
  MO.src=src;MO.an=an;$('#tSay').textContent='■ Stop';src.onended=()=>{if(MO.src===src)arrStopVoice()}}
async function arrMic(){if(MO.stream){arrStopVoice();return}arrStopVoice();try{const ac=arrCtx(),s=await navigator.mediaDevices.getUserMedia({audio:true}),src=ac.createMediaStreamSource(s),an=ac.createAnalyser();an.fftSize=512;src.connect(an);
  MO.stream=s;MO.an=an;$('#tMic').textContent='■ Mic off'}catch(e){status('The microphone is not available here: '+e.message)}}
(function arrMotionWire(){
  $('#amode').addEventListener('click',e=>{const b=e.target.closest('[data-mode]');if(!b)return;MO.on=b.dataset.mode==='test';arrTestUI()});
  addEventListener('pointermove',e=>{if(!MO.on)return;const b=$('#apvw').getBoundingClientRect();MO.mx=Math.max(-1,Math.min(1,(e.clientX-(b.left+b.width/2))/(b.width/2)));MO.my=Math.max(-1,Math.min(1,(e.clientY-(b.top+b.height/2))/(b.height/2)))});
  $('#tSay').addEventListener('click',arrSay);$('#tMic').addEventListener('click',arrMic);
})();

// Motion role picked in the strip or the menu: applies to every picked row
for(const el of [$('#arr'),$('#amenu')])el.addEventListener('change',e=>{const sel=e.target.closest('select[data-mo]');if(!sel)return;for(const n of arrPicked())n.mo=sel.value;arrMotionRows();arrInsp();if(!$('#amenu').hidden)arrMenu()});
