import struct, zlib, sys

W, H = 64, 48

def packbits_row(row):
    # simple literal-only packbits
    out = bytearray(); i = 0
    while i < len(row):
        chunk = row[i:i+128]; out.append(len(chunk)-1); out += chunk; i += 128
    return bytes(out)

def chan(data, w, h, comp):
    if comp == 0: return struct.pack('>H', 0) + data
    if comp == 1:
        rows = [packbits_row(data[y*w:(y+1)*w]) for y in range(h)]
        return struct.pack('>H', 1) + b''.join(struct.pack('>H', len(r)) for r in rows) + b''.join(rows)
    return struct.pack('>H', 2) + zlib.compress(data)

def pascal(name):
    b = name.encode('latin1', 'replace')[:255]
    s = bytes([len(b)]) + b
    return s + b'\0' * ((4 - len(s) % 4) % 4)

def luni(name):
    d = struct.pack('>I', len(name)) + name.encode('utf-16-be')
    if len(d) % 2: d += b'\0'
    return b'8BIMluni' + struct.pack('>I', len(d)) + d

def layer(name, rect=(0,0,0,0), rgba=None, blend=b'norm', opacity=255, clip=0, hidden=False, section=None, comp=1, mask=None):
    t,l,b,r = rect; w,h = r-l, b-t
    chans = []
    if rgba:
        for cid, plane in ((-1, rgba[3]), (0, rgba[0]), (1, rgba[1]), (2, rgba[2])):
            chans.append((cid, chan(plane, w, h, comp)))
    else:
        for cid in (-1,0,1,2): chans.append((cid, struct.pack('>H',0)))
    maskdata = b''
    if mask:
        (mt,ml,mb,mr), mdef, mplane = mask
        maskdata = struct.pack('>iiiiBB', mt,ml,mb,mr, mdef, 0) + b'\0\0'
        chans.append((-2, chan(mplane, mr-ml, mb-mt, 0)))
    rec = struct.pack('>iiiiH', t,l,b,r, len(chans))
    for cid, d in chans: rec += struct.pack('>hI', cid, len(d))
    rec += b'8BIM' + blend + bytes([opacity, clip, 2 if hidden else 0, 0])
    extra = struct.pack('>I', len(maskdata)) + maskdata + struct.pack('>I', 0) + pascal(name) + luni(name)
    if section is not None:
        extra += b'8BIMlsct' + struct.pack('>I', 4) + struct.pack('>I', section)
    rec += struct.pack('>I', len(extra)) + extra
    return rec, b''.join(d for _, d in chans)

def solid(rect, rgba):
    t,l,b,r = rect; n=(r-l)*(b-t)
    return [bytes([v])*n for v in rgba]

L = [
  layer('Paper', (0,0,H,W), solid((0,0,H,W),(255,255,255,255))),
  layer('</Layer group>', section=3),
  layer('kulit', (10,10,30,40), solid((10,10,30,40),(200,50,50,255))),
  layer('shade', (0,0,20,64), solid((0,0,20,64),(0,0,255,255)), blend=b'mul ', clip=1, opacity=128),
  layer('Kepala ✨', section=1, blend=b'pass', hidden=False),
  layer('Mulut buka', (30,20,40,30), solid((30,20,40,30),(0,200,0,255)), hidden=True,
        mask=((30,20,40,25), 0, bytes([255])*(5*10))),
  layer('Mata merem', (5,5,15,15), solid((5,5,15,15),(10,10,10,200)), comp=2),
]
recs = b''.join(r for r,_ in L); data = b''.join(d for _,d in L)
li = struct.pack('>h', len(L)) + recs + data
if len(li) % 2: li += b'\0'
lm = struct.pack('>I', len(li)) + li + struct.pack('>I', 0)
out = b'8BPS' + struct.pack('>H', 1) + b'\0'*6 + struct.pack('>HIIHH', 3, H, W, 8, 3)
out += struct.pack('>I', 0) + struct.pack('>I', 0) + struct.pack('>I', len(lm)) + lm
out += struct.pack('>H', 0) + b'\0' * (W*H*3)
open(sys.argv[1], 'wb').write(out)
