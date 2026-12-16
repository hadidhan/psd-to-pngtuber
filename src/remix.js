// ===== PNGTube Remix (.pngRemix) writer: Godot 4 binary Variant, same layout as Remix 1.4.5 =====
const GDT={Vector2:[5,2],Vector2i:[6,2],Rect2:[7,4],Rect2i:[8,4],Vector3:[9,3],Vector3i:[10,3],Transform2D:[11,6],Vector4:[12,4],Vector4i:[13,4],Plane:[14,4],Quaternion:[15,4],AABB:[16,6],Basis:[17,9],Transform3D:[18,12],Projection:[19,16],Color:[20,4]};
const GDN=Object.fromEntries(Object.entries(GDT).map(([k,v])=>[v[0],[k,v[1]]]));
// reader: the same tagged values the writer takes, so a file read and written back is byte-for-byte the same
function gdDecode(buf){
  const dv=new DataView(buf),u8=new Uint8Array(buf);let p=4;
  const u32=()=>{const v=dv.getUint32(p,true);p+=4;return v};
  const str=()=>{const n=u32();const s=new TextDecoder().decode(u8.subarray(p,p+n));p+=n+((4-n%4)%4);return s};
  const rd=()=>{
    const h=u32(),t=h&255,f64=!!(h&(1<<16));
    switch(t){
      case 0:return null;case 1:return !!u32();
      case 2:if(f64){const v=dv.getBigInt64(p,true);p+=8;return ['i',Number(v)]}{const v=dv.getInt32(p,true);p+=4;return ['i',v]}
      case 3:if(f64){const v=dv.getFloat64(p,true);p+=8;return ['f',v]}{const v=dv.getFloat32(p,true);p+=4;return ['f',v]}
      case 4:return ['s',str()];case 21:return ['sn',str()];
      case 24:{if(f64)throw new Error('object ids are not supported');const c=str();if(!c)return ['obj',null];const n=u32(),pr=[];for(let i=0;i<n;i++){const k=str();pr.push([k,rd()])}return ['obj',[c,pr]]}
      case 27:{if((h>>16)&15&~1)throw new Error('typed dictionaries are not supported');const n=u32()&0x7fffffff,out=[];for(let i=0;i<n;i++){const k=rd();out.push([k,rd()])}return ['dict',out]}
      case 28:{if((h>>16)&3)throw new Error('typed arrays are not supported');const n=u32()&0x7fffffff,out=[];for(let i=0;i<n;i++)out.push(rd());return ['arr',out]}
      case 29:{const n=u32();const v=u8.slice(p,p+n);p+=n+((4-n%4)%4);return ['bytes',v]}
      case 34:{const n=u32(),a=[];for(let i=0;i<n;i++)a.push(str());return ['packed',[34,a]]}
      case 30:case 31:case 32:case 33:case 35:case 36:case 37:case 38:{
        const n=u32(),k=t>=35?{35:2,36:3,37:4,38:4}[t]:1,a=[];
        for(let i=0;i<n*k;i++){if(t===30){a.push(dv.getInt32(p,true));p+=4}else if(t===31){a.push(Number(dv.getBigInt64(p,true)));p+=8}
          else if(t===33){a.push(dv.getFloat64(p,true));p+=8}else{a.push(dv.getFloat32(p,true));p+=4}}
        return ['packed',[t,a]]}
      default:{const g=GDN[t];if(!g)throw new Error('unknown value type '+t);const a=[];
        for(let i=0;i<g[1];i++){if(f64){a.push(dv.getFloat64(p,true));p+=8}else if(g[0].endsWith('i')){a.push(dv.getInt32(p,true));p+=4}else{a.push(dv.getFloat32(p,true));p+=4}}
        return f64?[g[0],a,'d']:[g[0],a]}
    }
  };
  return rd();
}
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
      case 'obj':{u32(24);if(!v){str('');return}const [cls,props]=v;str(cls);u32(props.length);for(const [pn,pv] of props){str(pn);enc(pv)}return}
      case 'packed':{const [t,arr]=v;u32(t);u32(t===29?arr.length:(t>=35?arr.length/({35:2,36:3,37:4,38:4}[t]):arr.length));
        if(t===34){arr.forEach(str);return}
        const sz={30:4,31:8,32:4,33:8,35:4,36:4,37:4,38:4}[t],b=new Uint8Array(arr.length*sz),dv=new DataView(b.buffer);
        arr.forEach((x,i)=>{if(t===30)dv.setInt32(i*4,x,true);else if(t===31)dv.setBigInt64(i*8,BigInt(x),true);else if(t===33)dv.setFloat64(i*8,x,true);else dv.setFloat32(i*4,x,true)});push(b);return}
      default:{const g=GDT[k];if(!g)throw new Error('cannot write '+k);
        if(t[2]==='d'){u32(g[0]|1<<16);const b=new Uint8Array(8*g[1]),dv=new DataView(b.buffer);v.forEach((x,i)=>dv.setFloat64(i*8,x,true));push(b);return}
        u32(g[0]);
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
function makeRemix(nodes,opt={}){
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
    const ov=Object.assign({position:V2(A[0]-PC[0],A[1]-PC[1]),offset:V2(C[0]-A[0],C[1]-A[1]),z_index:I(opt.relZ?(n.p&&n.p.clipKids?0:n.abs-(n.p?n.p.abs:0)):0)},n.state||{});  // z order is left to the artist; the tree keeps the PSD order
    for(const [k,v] of Object.entries(ov))dset(st,k,v);
    // keys the template does not have (appendage settings) are added
    if(n.extra)for(const [k,v] of Object.entries(n.extra)){const e=st[1].find(([kk])=>kk[1]===k);if(e)e[1]=v;else st[1].push([['sn',k],v])}
    if(n.type)dset(s,'sprite_type',['s',n.type]);
    dset(s,'sprite_name',['s',n.name]);dset(s,'sprite_id',F(n.sid));dset(s,'parent_id',F(n.p?n.p.sid:0));
    dset(s,'image_id',I(n.png?n.iid:0));
    sprites.push(s);
    if(n.png){const im=clone(REMIX_T.image);dset(im,'runtime_texture',['bytes',n.png]);dset(im,'image_name',['s',n.name]);
      dset(im,'offset',V2(C[0],C[1]));dset(im,'id',I(n.iid));images.push(im)}
  }
  // his models bounce while talking: mouth closed / open animation "Bouncy"
  let settings=REMIX_T.settings;if(opt.bouncy){settings=clone(settings);const s0=dget(settings,'states')[1][0];dset(s0,'mouth_closed',['i',1]);dset(s0,'mouth_open',['i',1]);dset(s0,'current_mc_anim',['s','Bouncy']);dset(s0,'current_mo_anim',['s','Bouncy'])}
  const vals={version:REMIX_T.version,sprites_array:['arr',sprites],settings_dict:settings,input_array:REMIX_T.input,image_manager_data:['arr',images]};
  return gdEncode(['dict',REMIX_T.rootkeys.map(k=>[k,vals[k[1]]])]);
}
