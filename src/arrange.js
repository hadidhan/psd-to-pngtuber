// ===== Arrange (Rig: "Arrange") =====
// Every part is sorted into a standard rig tree by its name (then its folder names): Body base > Neck > Head base >
// Face folder (eyes, brows, nose, mouth), Front Hair folder, back hair, ears, horns ...; a pupil/iris hangs from its
// sclera (which clips it). Parts it cannot place wait in "Not recognised". The tree is edited by drag (before, after or
// inside a row) and is what the export uses for parents and folders. Layer depth in the app follows the PSD order.
// Tree node: {id, t:'part'|'folder', key (part), name (folder), kids:[], eye (folder that blinks)}
let ARR=null,ARR_SEL=null,ARR_ID=0;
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
const arrFolder=(name,eye,closed)=>({id:++ARR_ID,t:'folder',name,kids:[],eye:!!eye,closed:!!closed});
// automatic tree from the names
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
  let face=null,front=null;const eyeF=new Map();
  const faceF=()=>{if(!face){face=arrFolder('Face',false,true);headN.kids.push(face)}return face};
  const frontF=()=>{if(!front){front=arrFolder('Front Hair',false,true);headN.kids.push(front)}return front};
  for(const r of list){const n=N(r);if(r===body||r===neck||r===head)continue;
    // a clipped part (pupil, or a clipping layer kept separate) hangs from the part it clips
    if(r.clipOfKey&&node.has(r.clipOfKey)){node.get(r.clipOfKey).kids.push(n);continue}
    const c=cls.get(r.key);
    if(c==='eye'){
      const closed=r.blink===2||(!r.eyeFolder&&RX.closed.test(r.orig+' '+r.path.join(' ')));
      if(closed){faceF().kids.push(n);continue}
      const fid=r.eyeFolder?r.eyeFolder.id:'_eyes';
      if(!eyeF.has(fid)){const f=arrFolder(r.eyeFolder?r.eyeFolder.name:'Eyes',true);eyeF.set(fid,f);faceF().kids.push(f)}
      eyeF.get(fid).kids.push(n);r.arrEye=true;continue}
    if(['brow','nose','mouth','blush'].includes(c)){faceF().kids.push(n);continue}
    if(c==='fronthair'||c==='hair'){frontF().kids.push(n);continue}
    if(['backhair','ear','horn','headwear','headbase'].includes(c)){headN.kids.push(n);continue}
    if(c==='neck'){(N(neck)||bodyN).kids.push(n);continue}
    if(['tail','wing','arm','leg','body','cloth'].includes(c)){bodyN.kids.push(n);continue}
    unk.push(n);
  }
  arrSort(root,idx);arrSort({kids:unk},idx);
  return {root,unk};
}
// top of the PSD first, like the CSP layer palette (a folder sorts by its topmost part)
function arrTop(n,idx){if(n.t==='part')return Math.max(idx.get(n.key)??-1,...n.kids.map(k=>arrTop(k,idx)));return Math.max(-1,...n.kids.map(k=>arrTop(k,idx)))}
function arrSort(n,idx){n.kids.sort((a,b)=>arrTop(b,idx)-arrTop(a,idx));n.kids.forEach(k=>arrSort(k,idx))}
function arrOn(){return $('#rig').value==='arrange'}
// keep the hand-made tree when the parts are rebuilt with the same layers
function arrUpdate(list){
  for(const r of list)r.arrEye=false;
  const keys=new Set(list.map(r=>r.key));
  if(ARR){const had=new Set();const walk=n=>{if(n.t==='part')had.add(n.key);n.kids.forEach(walk)};walk(ARR.root);ARR.unk.forEach(walk);
    if(had.size===keys.size&&[...had].every(k=>keys.has(k))){const mark=(n,eye)=>{if(n.t==='part'&&eye){const r=list.find(x=>x.key===n.key);if(r)r.arrEye=true}n.kids.forEach(k=>mark(k,eye||(n.t==='folder'&&n.eye)))};mark(ARR.root,false);return}}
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
    if(n.t==='folder'&&n!==ARR.root){const k='@A'+n.id,f={key:k,name:n.name,parentKey:pk,depth,eye:n.eye,box:null,first:Infinity};nodes.set(k,f);pk=k}
    else if(n.t==='part'){if(on.has(n.key)){parentOfRow.set(n.key,pk);pk=n.key}}
    for(const c of n.kids)walk(c,pk,depth+(n.t==='folder'&&n!==ARR.root?1:0));
  };
  walk(ARR.root,null,0);for(const u of ARR.unk)walk(u,null,0);
  // folder box and order from the parts inside it
  for(const [k,p0] of parentOfRow){const r=byKey.get(k),c=r.crop;let p=p0;
    while(p){const f=nodes.get(p);if(f){f.box=f.box?[Math.min(f.box[0],c.x),Math.min(f.box[1],c.y),Math.max(f.box[2],c.x+c.w),Math.max(f.box[3],c.y+c.h)]:[c.x,c.y,c.x+c.w,c.y+c.h];
        f.first=Math.min(f.first,idx.get(k));p=f.parentKey}else p=parentOfRow.get(p)}}
  for(const [k,f] of nodes){if(!f.box){nodes.delete(k);continue}f.pivot=[(f.box[0]+f.box[2])/2,(f.box[1]+f.box[3])/2];f.ord=f.first-.5+f.depth*.001}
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
function arrRender(){
  const box=$('#arr');box.hidden=!arrOn()||!ARR;arrEditing();if(box.hidden)return;
  const byKey=new Map(rows.map(r=>[r.key,r]));
  const html=(n,lvl)=>{
    const r=n.t==='part'?byKey.get(n.key):null,clip=r&&r.clipOfKey,sel=ARR_SEL===n.id,has=n.kids.length>0;
    const icon=n.t==='folder'?'<span class="aic" aria-hidden="true">📁</span>':`<img class="aic" ${r?`src="${arrThumb(r)}"`:''} alt="">`;
    const tag=(n.t==='folder'&&n.eye?'<i>blinks</i>':'')+(clip?'<i>clipped</i>':'')+(r&&r.anim?'<i>mouth strip</i>':'')+(r&&r.append?'<i>appendage</i>':'')+(n.closed&&has?`<i class="off">${arrCount(n)}</i>`:'');
    const name=`<span class="an" data-ren="${n.id}" title="Double-click to rename">${esc(n.t==='folder'?n.name:(r?r.name:'?'))}</span>`;
    const eye=r?`<button class="aeye" data-eye="${n.id}" title="${r.on?'Used (click to leave it out)':'Left out (click to use)'}">${r.on?'👁':'—'}</button>`:'';
    return `<div class="arow${sel?' sel':''}${n.t==='folder'?' fold':''}${r&&!r.on?' offp':''}" data-id="${n.id}" style="--l:${lvl}"><button class="acar${has?'':' none'}" data-car="${n.id}" aria-label="Fold">${n.closed?'▸':'▾'}</button>${icon}${name}${tag}${eye}</div>`+(n.closed?'':n.kids.map(k=>html(k,lvl+1)).join(''));
  };
  const st=$('#atree').scrollTop;
  $('#atree').innerHTML='<div id="adrop"></div>'+(ARR.root.kids.map(k=>html(k,0)).join('')||'<p class="aempty">Drop parts here</p>');$('#atree').scrollTop=st;
  $('#aunkl').innerHTML=ARR.unk.map(k=>html(k,0)).join('');
  $('#aunk').classList.toggle('none',!ARR.unk.length);
  $('#aunkn').textContent=ARR.unk.length?'('+ARR.unk.length+')':'';
  arrPreview();
}
function arrCount(n){let c=0;const w=x=>{if(x.t==='part')c++;x.kids.forEach(w)};n.kids.forEach(w);return c}
// small picture of the part itself (the table thumbnail is the whole canvas)
function arrThumb(r){const img=r.img||(r.frames&&r.frames[0]&&r.frames[0].cv);if(!img)return '';if(r._at&&r._atImg===img)return r._at;r._atImg=img;return r._at=thumbUrl(img,48)}
function arrSubtreeKeys(n,out=new Set()){if(n.t==='part')out.add(n.key);n.kids.forEach(k=>arrSubtreeKeys(k,out));return out}
let APV=null;
function arrPreview(){
  const cv=$('#apv'),wr=$('#apvw');if(!wr||$('#arr').hidden||!W)return;
  const k=Math.min((wr.clientWidth||500)/W,(wr.clientHeight||600)/H);if(!(k>0))return;
  cv.width=Math.max(1,Math.round(W*k));cv.height=Math.max(1,Math.round(H*k));const x=cv.getContext('2d');x.imageSmoothingQuality='high';
  const f=ARR_SEL!=null?arrFind(ARR_SEL):null,hi=f?arrSubtreeKeys(f.n):null;
  APV={k};
  for(const r of rows){if(!r.on)continue;const img=r.img||(r.frames&&r.frames[0]&&r.frames[0].cv);if(!img)continue;
    x.globalAlpha=hi&&hi.size&&!hi.has(r.key)?.2:1;const c=r.crop;x.drawImage(img,c.x*k,c.y*k,img.width*k,img.height*k)}
  x.globalAlpha=1;
  // one outline around the picked part or folder
  if(hi&&hi.size){let b=null;for(const r of rows)if(hi.has(r.key)&&r.on){const c=r.crop;b=b?[Math.min(b[0],c.x),Math.min(b[1],c.y),Math.max(b[2],c.x+c.w),Math.max(b[3],c.y+c.h)]:[c.x,c.y,c.x+c.w,c.y+c.h]}
    if(b){x.strokeStyle='#9b7cf2';x.lineWidth=2;x.setLineDash([6,4]);x.strokeRect(b[0]*k+1,b[1]*k+1,(b[2]-b[0])*k-2,(b[3]-b[1])*k-2);x.setLineDash([])}}
}
(function arrWire(){
  const pick=id=>{ARR_SEL=id;arrRender();const el=document.querySelector(`.arow[data-id="${id}"]`);if(el)el.scrollIntoView({block:'nearest'})};
  const area=$('#arr');
  // ---- drag with the pointer: nothing in the list moves while dragging; a line (before/after) or a box (inside) shows where it goes
  let D=null;
  const ghost=$('#aghost');
  const where=(x,y)=>{const el=document.elementFromPoint(x,y);if(!el)return null;const row=el.closest('.arow'),unk=el.closest('#aunk'),tree=el.closest('#atree');
    if(row){const id=+row.dataset.id;if(id===D.id)return null;const b=row.getBoundingClientRect(),f=(y-b.top)/b.height;return {row,id,z:f<.3?'before':f>.7?'after':'inside'}}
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
    D={id:+row.dataset.id,sx:e.clientX,sy:e.clientY,x:e.clientX,y:e.clientY,on:false,pid:e.pointerId,touch:e.pointerType==='touch',t0:Date.now()}});
  addEventListener('pointermove',e=>{if(!D||e.pointerId!==D.pid)return;D.x=e.clientX;D.y=e.clientY;
    if(!D.on){if(Math.hypot(D.x-D.sx,D.y-D.sy)<6)return;if(D.touch&&Date.now()-D.t0<350){D=null;return}
      D.on=true;const f=arrFind(D.id);ghost.textContent=f?(f.n.t==='folder'?f.n.name:(rows.find(r=>r.key===f.n.key)||{}).name):'';ghost.style.display='block';
      document.querySelector(`.arow[data-id="${D.id}"]`)?.classList.add('dragging');if(!scrollT)scrollT=requestAnimationFrame(autoScroll)}
    e.preventDefault();ghost.style.left=(D.x+14)+'px';ghost.style.top=(D.y+10)+'px';
    clearMarks();document.querySelector(`.arow[data-id="${D.id}"]`)?.classList.add('dragging');D.t=where(D.x,D.y);show(D.t)},{passive:false});
  const end=e=>{if(!D||(e&&e.pointerId!==D.pid))return;const d=D;D=null;ghost.style.display='none';clearMarks();
    if(!d.on){if(e&&e.type==='pointerup'){const row=e.target.closest&&e.target.closest('.arow');if(row&&!e.target.closest('button'))pick(+row.dataset.id)}return}
    if(!e||e.type!=='pointerup'||!d.t)return;arrMove(d.id,d.t)};
  addEventListener('pointerup',end);addEventListener('pointercancel',end);
  addEventListener('keydown',e=>{if(e.key==='Escape'&&D){D=null;ghost.style.display='none';clearMarks()}});
  area.addEventListener('click',e=>{const car=e.target.closest('[data-car]');if(car){const f=arrFind(+car.dataset.car);if(f){f.n.closed=!f.n.closed;arrRender()}return}
    const eye=e.target.closest('[data-eye]');if(eye){const f=arrFind(+eye.dataset.eye),r=f&&rows.find(x=>x.key===f.n.key);if(r){r.on=!r.on;$('#count').textContent=countText();arrRender();arrCheckSoon()}}});
  area.addEventListener('dblclick',e=>{const s=e.target.closest('[data-ren]');if(!s)return;const f=arrFind(+s.dataset.ren);if(!f)return;
    const r=f.n.t==='part'?rows.find(x=>x.key===f.n.key):null;
    const inp=document.createElement('input');inp.value=r?r.name:f.n.name;inp.className='aren';s.replaceWith(inp);inp.focus();inp.select();
    let gone=false;const done=ok=>{if(gone)return;gone=true;const v=inp.value.trim();if(ok&&v){if(r){r.name=v;r.edited=true}else f.n.name=v}arrRender()};
    inp.addEventListener('keydown',ev=>{if(ev.key==='Enter')done(true);if(ev.key==='Escape')done(false)});inp.addEventListener('blur',()=>done(true))});
  $('#apv').addEventListener('click',e=>{if(!APV)return;const b=e.target.getBoundingClientRect(),k=APV.k,px=(e.clientX-b.left)*(e.target.width/b.width)/k,py=(e.clientY-b.top)*(e.target.height/b.height)/k;
    for(let i=rows.length-1;i>=0;i--){const r=rows[i];if(!r.on||!r.img)continue;const c=r.crop,lx=Math.floor(px-c.x),ly=Math.floor(py-c.y);
      if(lx<0||ly<0||lx>=r.img.width||ly>=r.img.height)continue;
      if(r.img.getContext('2d').getImageData(lx,ly,1,1).data[3]>20){const id=arrIdOf(r.key);if(id!=null){arrOpenTo(id);pick(id)}return}}
    ARR_SEL=null;arrRender()});
  $('#aNew').addEventListener('click',()=>{if(!ARR)return;const f=arrFolder('New Folder');const s=ARR_SEL!=null?arrFind(ARR_SEL):null;
    if(s&&!s.unk&&s.parent)s.parent.kids.splice(s.parent.kids.indexOf(s.n),0,f);else ARR.root.kids.unshift(f);pick(f.id)});
  $('#aDel').addEventListener('click',()=>{const s=ARR_SEL!=null?arrFind(ARR_SEL):null;if(!s||s.n.t!=='folder')return status('Pick a folder first. Its parts move up one level.');
    const list=s.unk?ARR.unk:s.parent.kids;list.splice(list.indexOf(s.n),1,...s.n.kids);ARR_SEL=null;arrMarkEyes();arrRender()});
  $('#aBlink').addEventListener('click',()=>{const s=ARR_SEL!=null?arrFind(ARR_SEL):null;if(!s||s.n.t!=='folder')return status('Pick a folder first.');s.n.eye=!s.n.eye;arrMarkEyes();arrRender()});
  $('#aAuto').addEventListener('click',()=>{if(!rows.length)return;ARR=arrAuto(rows);ARR_SEL=null;arrRender();arrCheckSoon()});
  $('#reopen').addEventListener('click',()=>{resetFlow();document.body.classList.remove('editing');$('#choose').hidden=true;status('');scrollTo(0,0)});
})();
function arrMove(id,t){
  const src=arrFind(id);if(!src)return;
  if(t.row){const tgt=arrFind(t.id);if(!tgt||arrContains(src.n,tgt.n))return status('A part cannot go inside itself.');
    const n=arrDetach(id);
    if(t.z==='inside'){tgt.n.kids.unshift(n);tgt.n.closed=false}
    else{const t2=arrFind(t.id),list=t2.unk?ARR.unk:t2.parent.kids,i=list.indexOf(t2.n);list.splice(t.z==='before'?i:i+1,0,n)}}
  else if(t.unk)ARR.unk.push(arrDetach(id));
  else if(t.end)ARR.root.kids.push(arrDetach(id));
  arrMarkEyes();ARR_SEL=id;arrRender();arrCheckSoon()}
// open the folds above a part so it can be seen
function arrOpenTo(id){const w=(n,path)=>{if(n.id===id){path.forEach(p=>p.closed=false);return true}return n.kids.some(k=>w(k,path.concat(n)))};w(ARR.root,[]);ARR.unk.forEach(u=>w(u,[]))}
function arrIdOf(key){let id=null;const w=n=>{if(n.t==='part'&&n.key===key)id=n.id;n.kids.forEach(w)};w(ARR.root);ARR.unk.forEach(w);return id}
// parts inside a blinking folder hide on blink in PNGTuber+ (no folders there)
function arrMarkEyes(){const byKey=new Map(rows.map(r=>[r.key,r]));for(const r of rows)r.arrEye=false;
  const w=(n,eye)=>{if(n.t==='part'&&eye){const r=byKey.get(n.key);if(r)r.arrEye=true}n.kids.forEach(k=>w(k,eye||(n.t==='folder'&&n.eye)))};w(ARR.root,false)}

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
  const unk=ARR?ARR.unk.length:0;
  if(unk)issues.unshift({kind:'unk',keys:[],text:unk+' part'+(unk>1?'s are':' is')+' not placed yet: drag '+(unk>1?'them':'it')+' from “Not recognised” into the tree, or leave '+(unk>1?'them':'it')+' there to export without a parent.'});
  $('#acheckh').textContent=issues.length?'Model check: '+issues.length+' thing'+(issues.length>1?'s':'')+' to look at':'Model check: nothing found ✓';
  if(issues.some(x=>x.kind==='dup'))$('#acheckd').open=true;
  out.innerHTML=issues.length?'<ul>'+issues.map((s,i)=>`<li class="k-${s.kind}" data-i="${i}">${esc(s.text)}</li>`).join('')+'</ul>':'';
  out.onclick=e=>{const li=e.target.closest('li');if(!li)return;const s=issues[+li.dataset.i];if(s&&s.keys[0]){const id=arrIdOf(s.keys[0]);if(id!=null){arrOpenTo(id);ARR_SEL=id;arrRender()}}};
}
