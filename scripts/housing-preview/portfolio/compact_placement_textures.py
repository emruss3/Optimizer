"""Bound planner texture sizes to 384 px, retaining UVs and rebuilding embedded GLB offsets.

Run on newly exported building-only GLBs. RGB images become JPEG and images with
actual transparency stay PNG. Geometry, transforms and indices are unmodified.
"""
from pathlib import Path
from PIL import Image
from io import BytesIO
import json,struct,sys
for p in Path(sys.argv[1]).glob('*.glb'):
 data=p.read_bytes()
 n=struct.unpack_from('<I',data,12)[0]
 j=json.loads(data[20:20+n]); b=data[28+n:]
 imgs={im['bufferView']:im for im in j.get('images',[])}
 chunks=[]; size=0
 for i,v in enumerate(j['bufferViews']):
  k=v.get('byteOffset',0)
  buf=b[k:k+v['byteLength']]
  if i in imgs:
   im=Image.open(BytesIO(buf)); im.thumbnail((384,384),Image.Resampling.LANCZOS)
   out=BytesIO()
   if im.mode=='RGBA' and im.getchannel('A').getextrema()[0]!=255:
    im.save(out,format='PNG',optimize=True)
    imgs[i]['mimeType']='image/png'
   else:
    im.convert('RGB').save(out,format='JPEG',quality=86,subsampling=0,optimize=True)
    imgs[i]['mimeType']='image/jpeg'
   buf=out.getvalue()
  v['byteOffset']=size;v['byteLength']=len(buf)
  piece=buf+b'\0'*((-len(buf))%4);chunks.append(piece);size+=len(piece)
 j['buffers'][0]['byteLength']=size
 t=json.dumps(j,separators=(',',':')).encode()
 t+=b' '*((-len(t))%4)
 p.write_bytes(struct.pack('<4sII I4s',b'glTF',2,28+len(t)+size,len(t),b'JSON')+t+struct.pack('<I4s',size,b'BIN\0')+b''.join(chunks))
 print(p,p.stat().st_size)
