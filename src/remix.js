// ===== PNGTube Remix (.pngRemix) writer: Godot 4 binary Variant, same layout as Remix 1.4.5 =====
const GDT={Vector2:[5,2],Rect2:[7,4],Vector3:[9,3],Color:[20,4],Vector2i:[6,2]};
function gdEncode(root){
  const parts=[];let size=0;
  const push=u=>{parts.push(u);size+=u.length};
  const u32=v=>{const b=new Uint8Array(4);new DataView(b.buffer).setUint32(0,v>>>0,true);push(b)};
  const str=s=>{const e=new TextEncoder().encode(s);u32(e.length);push(e);const pad=(4-e.length%4)%4;if(pad)push(new Uint8Array(pad))};
  const enc=t=>{
    if(t===null||t===undefined){u32(0);return}
    if(t===true||t===false){u32(1);u32(t?1:0);return}
    const [k,v]=t;
    switch(k){
      case 'i':if(v>=-2147483648&&v<2147483648){u32(2);const b=new Uint8Array(4);new DataView(b.buffer).setInt32(0,v,true);push(b)}
        else{u32(2|1<<16);const b=new Uint8Array(8);new DataView(b.buffer).setBigInt64(0,BigInt(Math.round(v)),true);push(b)}return;
      case 'f':if(Math.fround(v)===v){u32(3);const b=new Uint8Array(4);new DataView(b.buffer).setFloat32(0,v,true);push(b)}
        else{u32(3|1<<16);const b=new Uint8Array(8);new DataView(b.buffer).setFloat64(0,v,true);push(b)}return;
      case 's':u32(4);str(v);return;
      case 'sn':u32(21);str(v);return;
      case 'bytes':u32(29);u32(v.length);push(v);{const pad=(4-v.length%4)%4;if(pad)push(new Uint8Array(pad))}return;
      case 'arr':u32(28);u32(v.length);v.forEach(enc);return;
      case 'dict':u32(27);u32(v.length);for(const [a,b] of v){enc(a);enc(b)}return;
      default:{const g=GDT[k];if(!g)throw new Error('cannot write '+k);u32(g[0]);
        const b=new Uint8Array(4*g[1]),dv=new DataView(b.buffer);v.forEach((x,i)=>k.endsWith('i')?dv.setInt32(i*4,x,true):dv.setFloat32(i*4,x,true));push(b)}
    }
  };
  enc(root);
  const head=new Uint8Array(4);new DataView(head.buffer).setUint32(0,size,true);
  return new Blob([head,...parts],{type:'application/octet-stream'});
}
const clone=t=>JSON.parse(JSON.stringify(t));
function dset(d,key,val){const e=d[1].find(([k])=>k&&k[1]===key);if(!e)throw new Error('no key '+key);e[1]=val}
function dget(d,key){return d[1].find(([k])=>k&&k[1]===key)[1]}
const F=x=>['f',x],I=x=>['i',Math.round(x)],V2=(x,y)=>['Vector2',[x,y]];
function rid(used){let id;do{id=Math.floor(Math.random()*4e9)+1e8}while(used.has(id));used.add(id);return id}
// nodes: [{key,name,parentKey,anchor:[x,y],center:[x,y],png?,folder?,state:{...overrides}}], anchor/center in world px
function makeRemix(nodes){
  const used=new Set(),byKey=new Map(nodes.map(n=>[n.key,n]));
  // children of a clipping sprite keep z 0 so the clip still applies to them
  for(const n of nodes)n.clipKids=!!(n.state&&n.state.clip);
  for(const n of nodes){n.sid=rid(used);if(n.png)n.iid=rid(used)}
  // abs depth order -> relative z (Godot z_index is relative to the parent)
  const kids=new Map();for(const n of nodes){const p=byKey.get(n.parentKey)||null;n.p=p;if(!kids.has(p))kids.set(p,[]);kids.get(p).push(n)}
  const order=[];const walk=p=>{for(const n of (kids.get(p)||[]).sort((a,b)=>a.abs-b.abs)){order.push(n);walk(n)}};walk(null);
  const sprites=[],images=[];
  for(const n of order){
    const s=clone(REMIX_T.sprite),st=dget(s,'states')[1][0];
    const C=n.center,A=n.anchor,PC=n.p?n.p.center:[0,0];
    const ov=Object.assign({position:V2(A[0]-PC[0],A[1]-PC[1]),offset:V2(C[0]-A[0],C[1]-A[1]),z_index:I(0)},n.state||{});  // z order is left to the artist; the tree keeps the PSD order
    for(const [k,v] of Object.entries(ov))dset(st,k,v);
    dset(s,'sprite_name',['s',n.name]);dset(s,'sprite_id',F(n.sid));dset(s,'parent_id',F(n.p?n.p.sid:0));
    dset(s,'image_id',I(n.png?n.iid:0));
    sprites.push(s);
    if(n.png){const im=clone(REMIX_T.image);dset(im,'runtime_texture',['bytes',n.png]);dset(im,'image_name',['s',n.name]);
      dset(im,'offset',V2(C[0],C[1]));dset(im,'id',I(n.iid));images.push(im)}
  }
  const vals={version:REMIX_T.version,sprites_array:['arr',sprites],settings_dict:REMIX_T.settings,input_array:REMIX_T.input,image_manager_data:['arr',images]};
  return gdEncode(['dict',REMIX_T.rootkeys.map(k=>[k,vals[k[1]]])]);
}
