"""Make and fully recheck a ZIP64 offline copy from the immutable distribution manifest."""
import hashlib
import json
import os
import shutil
import sys
import uuid
import zipfile
from pathlib import Path, PureWindowsPath

ROOT = Path(__file__).resolve().parents[2] / 'release' / '帧序'
MANIFEST = '安装文件校验.json'
CHUNK = 1024 * 1024
DENY = {'缓存', '数据', '工程', '导出', '.env', 'debug.log', '.git', '__pycache__'}
ALLOW_ROOT = {'resources','locales','源码','许可'}

def included():
    stamp = (ROOT / MANIFEST).read_bytes()
    doc = json.loads(stamp.decode('utf-8-sig'))
    lesson=json.loads((ROOT/'源码'/'assets'/'study.json').read_text('utf8'))
    if lesson['sha256']!='1e84f92a7f5d6db62744f67ed197982fcff9f3208d534c8bf3251beea5fe43c9':raise ValueError('Unexpected first lesson')
    files = {}
    seen = set()
    for relative, size, digest in doc['sha256']:
        path = PureWindowsPath(relative)
        if (path.anchor or path.as_posix().casefold() in seen or '..' in path.parts or
                ':' in relative or DENY.intersection(path.parts) or
                any(part.endswith((' ','.')) for part in path.parts) or
                len(path.parts)>1 and path.parts[0] not in ALLOW_ROOT or
                path.suffix.lower() in {'.zxproj','.zxpack','.db','.log','.mov','.mp4','.mp3','.wav','.psd'} or
                path.suffix.lower()=='.zip' and path.as_posix()!='resources/engines/speech/python312.zip' and
                not (path.as_posix()=='resources/engines/first-lesson.zip' and digest==lesson['sha256'] and size==lesson['size'])):
            raise ValueError('Unexpected path ' + relative)
        f = ROOT.joinpath(*path.parts)
        if f.is_symlink() or not f.is_file() or not f.resolve().is_relative_to(ROOT.resolve()) or f.stat().st_size!=size:
            raise ValueError('Invalid file '+relative)
        files[path.as_posix()] = (size, digest)
        seen.add(path.as_posix().casefold())
    if sum(z[0] for z in files.values())!=doc['size'] or not {'帧序.exe','zx-agent.exe','resources/app.asar'}<=files.keys():
        raise ValueError('Manifest incomplete')
    files[MANIFEST] = (len(stamp), hashlib.sha256(stamp).hexdigest())
    return doc,files

def encode(target,files):
    with zipfile.ZipFile(target,'x',allowZip64=True) as z:
        for name,(size,digest) in files.items():
            f = ROOT/name
            info = zipfile.ZipInfo.from_file(f,'帧序/'+name)
            info.compress_type = zipfile.ZIP_STORED if size>192*1024*1024 or f.suffix.lower() in {'.gguf','.onnx','.png','.jpg','.xz','.gz'} else zipfile.ZIP_DEFLATED
            sha = hashlib.sha256()
            with f.open('rb') as source, z.open(info,'w',force_zip64=size>=2**30) as out:
                while chunk:=source.read(CHUNK):
                    sha.update(chunk)
                    out.write(chunk)
            if sha.hexdigest()!=digest:
                raise ValueError('File changed while archiving '+name)

def verify(target, files):
    with zipfile.ZipFile(target,'r',allowZip64=True) as z:
        if z.namelist()!=['帧序/'+n for n in files]:
            raise ValueError('File list mismatch')
        for name,(size,digest) in files.items():
            item = z.getinfo('帧序/'+name)
            if item.file_size!=size:
                raise ValueError('Bad size '+name)
            sha = hashlib.sha256()
            with z.open(item) as stream:
                while chunk:=stream.read(CHUNK):
                    sha.update(chunk)
            if sha.hexdigest()!=digest:
                raise ValueError('Payload mismatch '+name)

def main():
    if len(sys.argv)!=2:
        raise SystemExit('Pass an output .zip file path')
    doc,files=included()
    target=Path(sys.argv[1]).resolve()
    if target.suffix.lower()!='.zip' or target.is_relative_to(ROOT.resolve()) or target.exists():
        raise ValueError('Choose a new .zip file outside the release folder')
    if shutil.disk_usage(target.parent).free<doc['size']+512*1024*1024:
        raise ValueError('Free disk space first')
    stage=target.with_name('zx-package-'+uuid.uuid4().hex+'.partial')
    try:
        encode(stage,files)
        print('Checking ZIP content',len(files),flush=True)
        verify(stage,files)
        if target.exists(): raise FileExistsError(target)
        stage.rename(target)
        print(doc['version'],len(files),'entries',target.stat().st_size,'bytes')
    finally:
        stage.unlink(missing_ok=True)
if __name__=='__main__':main()
