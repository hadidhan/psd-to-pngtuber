// ===== Auto-rig: parents, pivots (anchors) and simple motion =====
// Geometry is a low-res alpha grid per part; pivots are stored in full-canvas pixels.
function partGeo(cv){
  const k=Math.max(1,Math.ceil(Math.max(cv.width,cv.height)/256)),gw=Math.ceil(cv.width/k),gh=Math.ceil(cv.height/k);
  const g=document.createElement('canvas');g.width=gw;g.height=gh;const x=g.getContext('2d',{willReadFrequently:true});
  x.drawImage(cv,0,0,gw,gh);const a=x.getImageData(0,0,gw,gh).data;g.width=0;
  const m=new Uint8Array(gw*gh);let n=0,sx=0,sy=0,x0=gw,y0=gh,x1=-1,y1=-1;
  for(let y=0;y<gh;y++)for(let i=0;i<gw;i++){if(a[(y*gw+i)*4+3]>40){m[y*gw+i]=1;n++;sx+=i;sy+=y;if(i<x0)x0=i;if(i>x1)x1=i;if(y<y0)y0=y;if(y>y1)y1=y}}
  if(!n)return {k,gw,gh,m,n:0};
  return {k,gw,gh,m,n,cx:(sx/n+.5)*k,cy:(sy/n+.5)*k,box:[x0*k,y0*k,(x1+1)*k,(y1+1)*k]};
}
// centre of the band of a part's pixels nearest to a target point (a joint)
function attach(g,tx,ty){
  if(!g.n)return [tx,ty];
  const k=g.k;let best=Infinity;const d=new Float32Array(g.m.length);
  for(let i=0;i<g.m.length;i++){if(!g.m[i]){d[i]=Infinity;continue}
    const x=(i%g.gw+.5)*k-tx,y=(Math.floor(i/g.gw)+.5)*k-ty;d[i]=Math.hypot(x,y);if(d[i]<best)best=d[i]}
  const lim=best+3*k;let n=0,sx=0,sy=0;
  for(let i=0;i<d.length;i++)if(d[i]<=lim){n++;sx+=(i%g.gw+.5)*k;sy+=(Math.floor(i/g.gw)+.5)*k}
  return [sx/n,sy/n];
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
function autoRig(rows){
  const P=rows.filter(r=>r.geo&&r.geo.n);
  for(const r of rows){Object.assign(r,classify(r));r.parentKey=null;r.motion='rigid';r.pivot=null}
  const area=r=>r.geo&&r.geo.n?r.geo.n:0,big=a=>a.slice().sort((x,y)=>area(y)-area(x))[0];
  const of=c=>P.filter(r=>r.cat===c);
  const root=big(of('body'))||big(P.filter(r=>!['head','face','bg','hair'].includes(r.cat)))||big(P);
  if(!root)return;
  const head=big(of('head')),neck=big(of('neck'));
  const rg=root.geo,[bx0,by0,bx1,by1]=rg.box;
  root.cat='root';root.motion='breath';root.pivot=[(bx0+bx1)/2,by1];
  const center=g=>[g.cx,g.cy];
  const inHead=r=>head&&r.geo.n&&r.geo.cy<head.geo.box[3]&&r.geo.cx>head.geo.box[0]&&r.geo.cx<head.geo.box[2];
  if(neck&&neck!==root){neck.parentKey=root.key;neck.pivot=attach(neck.geo,...center(rg))}
  if(head&&head!==root){const par=neck&&neck!==root?neck:root;head.parentKey=par.key;head.pivot=attach(head.geo,...center(par.geo));head.motion='light'}
  const arms=of('arm'),hands=of('hand');
  for(const r of P){
    if(r===root||r===head||r===neck)continue;
    const H=head&&head!==r?head:root;
    switch(r.cat){
      case 'head':case 'face':case 'headwear':r.parentKey=H.key;break;
      case 'hair':r.parentKey=H.key;r.pivot=[(r.geo.box[0]+r.geo.box[2])/2,r.geo.box[1]];r.motion='sway';break;
      case 'ear':case 'horn':r.parentKey=H.key;r.pivot=attach(r.geo,...center(H.geo));r.motion=r.cat==='ear'?'light':'rigid';break;
      case 'dangle':{const p=inHead(r)?H:root;r.parentKey=p.key;r.pivot=[(r.geo.box[0]+r.geo.box[2])/2,r.geo.box[1]];r.motion='light';break}
      case 'arm':r.parentKey=root.key;r.pivot=attach(r.geo,rg.cx,by0+(by1-by0)*.2);r.motion='light';break;
      case 'hand':{const a=arms.filter(x=>x.side===r.side||!r.side||!x.side).sort((x,y)=>dist(x,r)-dist(y,r))[0];
        const p=a||root;r.parentKey=p.key;r.pivot=attach(r.geo,...(a?center(a.geo):center(rg)));r.motion='light';break}
      case 'leg':r.parentKey=root.key;r.pivot=attach(r.geo,...center(rg));break;
      case 'tail':case 'wing':r.parentKey=root.key;r.pivot=attach(r.geo,...center(rg));r.motion='sway';break;
      case 'prop':{const h=hands.slice().sort((x,y)=>dist(x,r)-dist(y,r))[0];r.parentKey=(h||root).key;break}
      case 'bg':break;
      default:r.parentKey=(inHead(r)?H:root).key;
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
