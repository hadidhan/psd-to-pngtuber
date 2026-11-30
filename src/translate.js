// ===== Offline name translation (Indonesian / Japanese CSP defaults -> English) =====
// Multi-word phrases are matched first. Paired body parts use the singular next to left/right/a number.
const PHRASES=[
  ['bulu mata','Eyelashes'],['air mata','Tears'],['kaus kaki','Socks'],['kaos kaki','Socks'],['sarung tangan','Gloves'],
  ['lengan baju','Sleeve'],['garis tepi','Lineart'],['line art','Lineart'],['putih mata','Eye White'],['bola mata','Eyeball'],
  ['anak rambut','Baby Hair'],['rambut depan','Hair Front'],['rambut belakang','Hair Back'],['rambut samping','Hair Side'],
  ['kacamata','Glasses'],['ikat rambut','Hair Tie'],['jepit rambut','Hair Clip'],['tutup kepala','Headwear'],
  ['latar belakang','Background'],['cahaya','Light'],['tanda tangan','Signature'],['ekspresi wajah','Expression']];
const PAIRS={mata:['Eyes','Eye'],telinga:['Ears','Ear'],kuping:['Ears','Ear'],tangan:['Hands','Hand'],lengan:['Arms','Arm'],
  kaki:['Legs','Leg'],sayap:['Wings','Wing'],tanduk:['Horns','Horn'],pipi:['Cheeks','Cheek'],alis:['Eyebrows','Eyebrow'],
  bahu:['Shoulders','Shoulder'],paha:['Thighs','Thigh'],lutut:['Knees','Knee'],sepatu:['Shoes','Shoe'],anting:['Earrings','Earring'],
  kuku:['Nails','Nail'],jari:['Fingers','Finger']};
const WORDS={
  // body & head
  kepala:'Head',wajah:'Face',muka:'Face',leher:'Neck',rambut:'Hair',poni:'Bangs',hidung:'Nose',mulut:'Mouth',bibir:'Lips',
  gigi:'Teeth',taring:'Fang',lidah:'Tongue',dagu:'Chin',dahi:'Forehead',jidat:'Forehead',badan:'Body',tubuh:'Body',dada:'Chest',
  perut:'Belly',pinggang:'Waist',pinggul:'Hips',betis:'Calf',telapak:'Palm',ekor:'Tail',bulu:'Fur',surai:'Mane',cakar:'Claw',
  moncong:'Snout',paruh:'Beak',sisik:'Scales',kumis:'Whiskers',jenggot:'Beard',
  // clothing & props
  baju:'Clothes',kemeja:'Shirt',kaos:'Shirt',kaus:'Shirt',jaket:'Jacket',mantel:'Coat',jubah:'Robe',rok:'Skirt',celana:'Pants',
  gaun:'Dress',topi:'Hat',tudung:'Hood',kerudung:'Hijab',jilbab:'Hijab',hijab:'Hijab',kalung:'Necklace',gelang:'Bracelet',
  cincin:'Ring',pita:'Ribbon',jepit:'Clip',mahkota:'Crown',syal:'Scarf',dasi:'Tie',kerah:'Collar',tas:'Bag',pedang:'Sword',
  tongkat:'Staff',sabuk:'Belt',ikat:'Tie',bando:'Headband',masker:'Mask',topeng:'Mask',aksesoris:'Accessory',aksesori:'Accessory',
  bunga:'Flower',daun:'Leaf',bintang:'Star',hati:'Heart',keringat:'Sweat',efek:'Effect',gelembung:'Bubble',api:'Fire',
  // expression & state
  ekspresi:'Expression',emosi:'Emotion',senyum:'Smile',tersenyum:'Smiling',marah:'Angry',sedih:'Sad',kaget:'Surprised',
  terkejut:'Surprised',senang:'Happy',bahagia:'Happy',malu:'Shy',nangis:'Crying',menangis:'Crying',tawa:'Laugh',tertawa:'Laughing',
  buka:'Open',terbuka:'Open',melek:'Open',tutup:'Closed',tertutup:'Closed',merem:'Closed',pejam:'Closed',terpejam:'Closed',
  mingkem:'Closed',mangap:'Open',bicara:'Talking',berbicara:'Talking',ngomong:'Talking',diam:'Idle',kedip:'Blink',berkedip:'Blinking',
  // position
  depan:'Front',belakang:'Back',samping:'Side',kiri:'Left',kanan:'Right',atas:'Top',bawah:'Bottom',tengah:'Middle',
  luar:'Outer',dalam:'Inner',ujung:'Tip',dasar:'Base',utama:'Main',
  // art terms
  lapisan:'Layer',warna:'Color',bayangan:'Shadow',bayang:'Shadow',arsiran:'Shading',sorotan:'Highlight',kilau:'Shine',
  sketsa:'Sketch',latar:'Background',kertas:'Paper',garis:'Line',lineart:'Lineart',kulit:'Skin',
  // colours
  putih:'White',hitam:'Black',merah:'Red',biru:'Blue',hijau:'Green',kuning:'Yellow',ungu:'Purple',coklat:'Brown',cokelat:'Brown',
  abu:'Gray','abu-abu':'Gray',oranye:'Orange',jingga:'Orange',emas:'Gold',perak:'Silver',
  // little words
  dan:'and',untuk:'for',yang:'',dengan:'with',
  // Clip Studio Paint defaults (Japanese UI)
  'レイヤー':'Layer','フォルダー':'Folder','用紙':'Paper','線画':'Lineart','下書き':'Sketch','影':'Shadow','目':'Eyes','口':'Mouth','髪':'Hair'};
const SIDE=/^(kiri|kanan|left|right|l|r|\d+)$/i;
function titleWord(w){return /^[a-z]/.test(w)?w[0].toUpperCase()+w.slice(1):w}
function translateName(name){
  let s=' '+String(name||'').toLowerCase().replace(/[_]+/g,' ').replace(/\s+/g,' ').trim()+' ';
  for(const [a,b] of PHRASES)s=s.split(' '+a+' ').join(' \u0001'+b.replace(/ /g,'\u0002')+' ');
  const toks=s.trim().split(' ').filter(Boolean);
  const out=toks.map((t,i)=>{
    if(t[0]==='\u0001')return t.slice(1).replace(/\u0002/g,' ');
    const m=t.match(/^([^\p{L}\p{N}]*)([\p{L}\p{N}\-ー]+?)([^\p{L}\p{N}]*)$/u);
    const pre=m?m[1]:'',w=m?m[2]:t,post=m?m[3]:'';
    let tr;
    if(PAIRS[w]){const nb=(toks[i+1]||'')+' '+(toks[i-1]||'');tr=SIDE.test(toks[i+1]||'')||SIDE.test(toks[i-1]||'')?PAIRS[w][1]:PAIRS[w][0]}
    else if(w in WORDS)tr=WORDS[w];
    else if(/^(\p{Script=Han}|\p{Script=Katakana}|\p{Script=Hiragana})+\d*$/u.test(w)){const k=w.replace(/\d+$/,'');tr=(WORDS[k]||k)+w.slice(k.length)}
    else tr=w;
    return tr?pre+tr+post:'';
  }).filter(Boolean);
  // part first, then qualifier: "Bayangan rambut" -> "Hair Shadow"
  const ART=/^(Shadow|Shading|Highlight|Shine|Lineart|Line|Color|Sketch|Base|Light)$/i;
  if(out.length>1&&ART.test(out[0])&&toks[0][0]!=='\u0001')out.push(out.shift());
  // keep the user's own capitalisation where they used capitals; title-case the rest
  const origToks=String(name||'').replace(/[_]+/g,' ').trim().split(/\s+/);
  const SMALL=/^(and|for|with|of)$/;
  const res=out.map((w,i)=>{if(i&&SMALL.test(w))return w;const o=origToks.find(x=>x.toLowerCase()===w.toLowerCase());
    const mixed=o&&o!==o.toLowerCase()&&(o!==o.toUpperCase()||o.length<=2);
    return mixed?o:w.toLowerCase().split(' ').map(titleWord).join(' ')}).join(' ');
  return res.replace(/\s+/g,' ').trim()||String(name||'');
}
if(typeof module!=='undefined')module.exports={translateName};
