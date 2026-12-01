// ===== Auto-rig: parents, pivots (anchors) and simple motion =====
// Geometry is a low-res alpha grid per part; pivots are stored in full-canvas pixels.
function partGeo(cv){
  const k=Math.max(1,Math.ceil(Math.max(cv.width,cv.height)/768)),gw=Math.ceil(cv.width/k),gh=Math.ceil(cv.height/k);
  const g=document.createElement('canvas');g.width=gw;g.height=gh;const x=g.getContext('2d',{willReadFrequently:true});
  x.drawImage(cv,0,0,gw,gh);const a=x.getImageData(0,0,gw,gh).data;g.width=0;
  const m=new Uint8Array(gw*gh);let n=0,sx=0,sy=0,x0=gw,y0=gh,x1=-1,y1=-1;
  for(let y=0;y<gh;y++)for(let i=0;i<gw;i++){if(a[(y*gw+i)*4+3]>96){m[y*gw+i]=1;n++;sx+=i;sy+=y;if(i<x0)x0=i;if(i>x1)x1=i;if(y<y0)y0=y;if(y>y1)y1=y}}
  if(!n)return {k,gw,gh,m,n:0};
  return {k,gw,gh,m,n,cx:(sx/n+.5)*k,cy:(sy/n+.5)*k,box:[x0*k,y0*k,(x1+1)*k,(y1+1)*k],gb:[x0,y0,x1,y1]};
}
// cells of g that lie on or right next to the pixels of p (where the two parts meet)
function contact(g,p){
  if(!p||!p.n)return null;const R=2,out=[];const [x0,y0,x1,y1]=g.gb;
  for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){const i=y*g.gw+x;if(!g.m[i])continue;
    let hit=false;for(let dy=-R;dy<=R&&!hit;dy++){const yy=y+dy;if(yy<0||yy>=p.gh)continue;
      for(let dx=-R;dx<=R;dx++){const xx=x+dx;if(xx>=0&&xx<p.gw&&p.m[yy*p.gw+xx]){hit=true;break}}}
    if(hit)out.push(i)}
  return out.length>=3?out:null;
}
function cellsOf(g){const out=[];const [x0,y0,x1,y1]=g.gb;for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){const i=y*g.gw+x;if(g.m[i])out.push(i)}return out}
// snap a point to the nearest opaque cell from a list, returned as that cell's centre in px
function snap(g,cells,px,py){let best=Infinity,bi=cells[0];
  for(const i of cells){const x=(i%g.gw+.5)*g.k-px,y=(Math.floor(i/g.gw)+.5)*g.k-py,d=x*x+y*y;if(d<best){best=d;bi=i}}
  return [(bi%g.gw)*g.k+Math.floor(g.k/2),Math.floor(bi/g.gw)*g.k+Math.floor(g.k/2)]}
// joint: where the part meets its parent, closest to a target point, always on the part's own pixels
function attach(g,tx,ty,parent){
  if(!g.n)return [tx,ty];
  const cells=contact(g,parent)||cellsOf(g);const k=g.k;
  let best=Infinity;const d=cells.map(i=>{const v=Math.hypot((i%g.gw+.5)*k-tx,(Math.floor(i/g.gw)+.5)*k-ty);if(v<best)best=v;return v});
  const lim=best+3*k;let n=0,sx=0,sy=0;
  cells.forEach((i,j)=>{if(d[j]<=lim){n++;sx+=(i%g.gw+.5)*k;sy+=(Math.floor(i/g.gw)+.5)*k}});
  return snap(g,cells,sx/n,sy/n);
}
// middle of the top (or bottom) edge of the part, on its pixels
function edge(g,bottom){
  if(!g.n)return [0,0];const [x0,y0,x1,y1]=g.gb,band=3,cells=[];
  for(let y=bottom?y1-band:y0;y<=(bottom?y1:y0+band);y++)for(let x=x0;x<=x1;x++){const i=y*g.gw+x;if(y>=0&&y<g.gh&&g.m[i])cells.push(i)}
  let sx=0,sy=0;for(const i of cells){sx+=(i%g.gw+.5)*g.k;sy+=(Math.floor(i/g.gw)+.5)*g.k}
  return snap(g,cells,sx/cells.length,sy/cells.length);
}
const CAT=[
  ['neck',/\bneck\b/],
  ['headwear',/\b(hat|cap|crown|headband|headwear|bandana|hood|helmet|glasses|goggles|mask|veil|hijab|tiara|halo)\b/],
  ['hand',/\b(hands?|fingers?|fist|palm|gloves?|claws?|paws?)\b/],
  ['arm',/\b(arms?|sleeves?|shoulders?|elbows?|forearms?|cuffs?)\b/],
  ['leg',/\b(legs?|feet|foot|thighs?|knees?|calf|calves|shoes?|boots?|socks?)\b/],
  ['tail',/\btails?\b/],
  ['wing',/\bwings?\b/],
  ['ear',/\b(ears?|antennae?)\b/],
  ['horn',/\b(horns?|antlers?)\b/],
  ['hair',/\b(hair|bangs|fringe|ahoge|ponytail|braids?|buns?|pigtails?|mane|locks?)\b/],
  ['face',/\b(eyes?|mouth|eyebrows?|eyelashes|nose|cheeks?|blush|iris(es)?|pupils?|teeth|tongue|lips|fangs?|whiskers|expression|tears|sweat|scar|eye white)\b/],
  ['dangle',/\b(earrings?|ribbons?|scarf|ties?|sash|cape|cloak|chains?|tassels?|straps?|charms?|pendant|necklace|bow)\b/],
  ['prop',/\b(sword|staff|book|weapon|gun|cup|mic|microphone|wand|sabre|saber|cutlass|knife|dagger|shield|pipe|phone|hook)\b/],
  ['body',/\b(body|torso|chest|belly)\b/],
  ['cloth',/\b(shirt|coat|jacket|pants|trousers|skirt|belt|waist|dress|clothes|vest|apron|pouch|bag|robe|collar|holster|outfit)\b/]];
const BG=/\b(paper|background|bg|backdrop)\b/;
function classify(r){
  const n=(translateName(r.orig)+' '+r.orig).toLowerCase().replace(/[_\-]+/g,' ');
  const first=translateName(r.orig).toLowerCase().split(/\s+/)[0];
  const side=/\b(left|kiri|l)\b/.test(n)?1:/\b(right|kanan|r)\b/.test(n)?-1:0;
  if(BG.test(n))return {cat:'bg',side};
  if(first==='head'||first==='face')return {cat:'head',side};
  if(r.talk||r.blink)return {cat:'face',side};
  for(const [c,rx] of CAT)if(rx.test(n))return {cat:c,side};
  return {cat:'other',side};
}
function autoRig(rows,folderMode){
  for(const r of rows){Object.assign(r,classify(r));r.parentKey=null;r.motion='rigid';r.pivot=null;r.isMainHead=false}
  // Remix eye folders: fixed inner structure (sclera clips the pupil), anchors at each part's own centre
  const folders=new Map();
  for(const r of rows)if(r.eyeFolder){const F=r.eyeFolder;if(!folders.has(F.id))folders.set(F.id,{...F,parentKey:null,joints:r.joints||[]});
    if(r.geo&&r.geo.n)r.pivot=attach(r.geo,r.geo.cx,r.geo.cy,null)}
  for(const r of rows)if(r.eyeFolder){const sc=rows.find(x=>x.eyeFolder&&x.eyeFolder.id===r.eyeFolder.id&&x.eyeRole==='sclera');
    r.parentKey=r.eyeRole==='pupil'&&sc?sc.key:'@'+r.eyeFolder.id}
  globalThis.__eyeFolders=folders;
  const P=rows.filter(r=>r.geo&&r.geo.n&&!r.eyeFolder);
  if(!P.length)return;
  const area=r=>r.geo&&r.geo.n?r.geo.n:0,big=a=>a.slice().sort((x,y)=>area(y)-area(x))[0];
  const of=c=>P.filter(r=>r.cat===c);
  const byKey=new Map(rows.map(r=>[r.key,r]));
  // ---- parents ----
  let root=big(of('body'))||big(P.filter(r=>!['head','face','bg','hair'].includes(r.cat)))||big(P);
  const head=big(of('head')),neck=big(of('neck'));
  const inHead=r=>head&&r.geo.n&&r.geo.cy<head.geo.box[3]&&r.geo.cx>head.geo.box[0]&&r.geo.cx<head.geo.box[2];
  const arms=of('arm'),hands=of('hand');
  const nameParent=r=>{
    if(r===root)return null;
    if(r===neck)return root;
    if(r===head)return neck&&neck!==root?neck:root;
    const H=head&&head!==r?head:root;
    switch(r.cat){
      case 'head':case 'face':case 'headwear':case 'hair':case 'ear':case 'horn':return H;
      case 'dangle':return inHead(r)?H:root;
      case 'hand':return arms.filter(x=>x.side===r.side||!r.side||!x.side).sort((x,y)=>dist(x,r)-dist(y,r))[0]||root;
      case 'prop':return hands.slice().sort((x,y)=>dist(x,r)-dist(y,r))[0]||root;
      case 'bg':return null;
      case 'other':return inHead(r)?H:root;
      default:return root;
    }
  };
  const parent=new Map();
  if(folderMode){
    // base of each joint folder: the layer named "base" or like the folder.
    // A folder without a base is only a group (e.g. "Ears" holding Left and Right): its parts hang from the base above it.
    const baseOf=new Map();
    for(const r of P)if(r.joints&&r.joints.length){const J=r.joints[r.joints.length-1];if(r.isBase&&!baseOf.has(J.id))baseOf.set(J.id,r)}
    const baseUp=(joints,skipSelf)=>{for(let i=joints.length-1;i>=0;i--){const b=baseOf.get(joints[i].id);if(b&&b!==skipSelf)return b}return null};
    const tops=[];
    for(const r of P){
      if(!r.joints||!r.joints.length){parent.set(r,undefined);continue}
      const J=r.joints[r.joints.length-1],mine=baseOf.get(J.id);
      const p=mine===r?baseUp(r.joints.slice(0,-1)):(mine||baseUp(r.joints.slice(0,-1)));
      parent.set(r,p||null);if(!p)tops.push(r);
    }
    if(tops.length)root=big(tops);
    for(const F of folders.values())F.parentKey=(baseUp(F.joints)||{}).key||null;
    // parts outside every folder fall back to the name rules
    for(const r of P)if(parent.get(r)===undefined)parent.set(r,r===root?null:nameParent(r));
    // parts with no base anywhere above them use the name rules too (head parts to the head, the rest to the body)
    for(const r of tops)if(r!==root&&parent.get(r)===null&&r.cat!=='bg')parent.set(r,nameParent(r)||root);
  } else for(const r of P)parent.set(r,nameParent(r));
  for(const r of P){const p=parent.get(r);r.parentKey=p?p.key:null}
  for(const F of folders.values())if(!F.parentKey)F.parentKey=((head&&head!==root?head:root)||{}).key||null;
  if(head)head.isMainHead=true;
  const hasKids=new Set(P.map(r=>r.parentKey).filter(Boolean));
  // ---- anchors + motion (parents first, so a child can aim at its parent's joint) ----
  const depth=r=>{let d=0,q=byKey.get(r.parentKey);while(q&&d<99){d++;q=byKey.get(q.parentKey)}return d};
  for(const r of P.slice().sort((a,b)=>depth(a)-depth(b))){
    const p=byKey.get(r.parentKey),g=r.geo,pg=p&&p.geo;
    if(!p){r.pivot=r.cat==='bg'?null:edge(g,true);r.motion=r===root?'breath':'rigid';continue}
    const toward=()=>attach(g,pg.cx,pg.cy,pg);
    switch(r.cat){
      case 'hair':r.pivot=edge(g,false);r.motion='sway';break;
      case 'dangle':r.pivot=edge(g,false);r.motion='light';break;
      case 'arm':{const[,by0,,by1]=pg.box;r.pivot=attach(g,pg.cx,by0+(by1-by0)*.2,pg);r.motion='light';break}
      case 'hand':r.pivot=attach(g,...(p.pivot||[pg.cx,pg.cy]),pg);r.motion='light';break;
      case 'head':r.pivot=toward();if(r===head)r.motion='light';break;
      case 'neck':case 'leg':r.pivot=toward();break;
      case 'ear':r.pivot=toward();r.motion='light';break;
      case 'horn':r.pivot=toward();break;
      case 'tail':case 'wing':r.pivot=toward();r.motion='sway';break;
      default:r.pivot=toward();
    }
  }
}
function dist(a,b){return Math.hypot(a.geo.cx-b.geo.cx,a.geo.cy-b.geo.cy)}
// global pivot in full-canvas px (rigid parts share their parent's pivot)
function pivotOf(r,byKey,seen=new Set()){
  if(r.pivot)return r.pivot;
  const p=byKey.get(r.parentKey);
  if(p&&!seen.has(p.key)){seen.add(r.key);return pivotOf(p,byKey,seen)}
  return [W/2,H/2];
}
const MOTION={rigid:{},light:{rot:1},sway:{rot:2},breath:{stretch:.25,breath:true}};
