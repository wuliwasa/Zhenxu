"""Prepare only the explicitly named, full-hash checked first-lesson project.
The fixed offsets are compiled into the application. No untrusted archives are accepted.
"""
import hashlib, struct, json, sys, zipfile
from pathlib import Path, PureWindowsPath
from datetime import datetime
root=Path(__file__).resolve().parents[1]
base=Path(sys.argv[1]).resolve()
readme=Path(sys.argv[2]).resolve()
dest=root.parent/'deps/first-lesson.zip'
index=root/'assets/study.json'
pname='拾光.zxproj'
project=json.loads((base/pname).read_text('utf-8-sig'))
manifest=json.loads((base/'素材校验.json').read_text('utf-8-sig'))
items=[(m['file'].replace('\\','/'),m['bytes'],m['sha256']) for m in manifest['files']]
if len(items)!=16 or sum(1 for k,_,_ in items if k.endswith('.mp4'))!=9 or sum(1 for k,_,_ in items if k.endswith('.wav'))!=7:raise ValueError('Wrong sample')
if len(project['sequences'])!=2 or len(project['media'])!=16 or set(m['path'].replace('\\','/') for m in project['media'])!={a for a,b,c in items}:raise ValueError('Foreign media')
if any(p in json.dumps(project,ensure_ascii=False) for p in ['C:\\','D:\\','E:\\','http://','https://']):raise ValueError('External path')
def sha(b):return hashlib.sha256(b).hexdigest()
rows=[]
with zipfile.ZipFile(dest,'x',compression=zipfile.ZIP_STORED) as z:
 def entry(name,data,stamp):
  local=datetime.fromtimestamp(stamp/1000)
  n='拾光/'+name
  info=zipfile.ZipInfo(n,local.timetuple()[:6]);info.create_system=0
  ticks=116444736000000000+int(stamp*10000)
  info.extra=struct.pack('<HHIHHQQQ',10,32,0,1,24,ticks,ticks,ticks)
  info.external_attr=32
  z.writestr(info,data)
  rows.append({'file':name,'offset':info.header_offset+30+len(n.encode('utf8'))+len(info.extra),'size':len(data),'hash':sha(data)})
 for k,size,h in items:
  name=PureWindowsPath(k)
  if name.parts[0]!='素材' or len(name.parts)!=2 or ':' in k or '..' in k:raise ValueError('Not sample')
  path=base/k
  data=path.read_bytes()
  if len(data)!=size or sha(data)!=h:raise ValueError('Incorrect media')
  source=next(m for m in project['media'] if m['path'].replace('\\','/')==k)
  entry(k,data,source['stamp'])
 for name,path in [('操作说明.txt',readme),('素材校验.json',base/'素材校验.json'),(pname,base/pname)]:entry(name,path.read_bytes(),int(path.stat().st_mtime*1000))
blob=dest.read_bytes()
with zipfile.ZipFile(dest) as z:
 assert z.testzip() is None
 for r in rows:assert sha(blob[r['offset']:r['offset']+r['size']])==r['hash']
with index.open('x',encoding='utf8') as f:json.dump({'sha256':sha(blob),'size':len(blob),'files':rows},f,ensure_ascii=False,indent=1)
print(len(blob),sha(blob),len(rows))
