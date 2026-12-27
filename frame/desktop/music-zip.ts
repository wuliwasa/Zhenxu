import path from 'node:path'
import {promises as f} from 'node:fs'
import {assert,usableName} from '../core/model'
import {audioExt,ext} from './projects'
import {cfg,makeTemp,discardTemp,isWithin,localPath,run} from './system'

// Embedded Python is isolated from the archive and its containing directory. No
// entry name is used as an extraction path. A fresh directory holds numbered
// audio files only; the original display names travel separately via JSON.
const unpack=String.raw`
import sys, zipfile, stat, json, shutil
from pathlib import Path, PureWindowsPath
source, target, allowed = sys.argv[1:]
target = Path(target)
allowed = set(allowed.split(','))
def check(ok, text):
    if not ok: raise SystemExit(text)
def filename(item):
    name = item.orig_filename
    if not item.flag_bits & 0x800:
        raw = name.encode('cp437')
        for encoding in ('utf-8', 'gb18030'):
            try: name = raw.decode(encoding); break
            except UnicodeError: pass
    name = name.replace('\\', '/')
    mode = stat.S_IFMT(item.external_attr >> 16)
    check(mode in (0,stat.S_IFREG,stat.S_IFDIR) and not item.external_attr & 0x400, 'ZIP 中含链接或特殊文件，请重新打包')
    parts = name.rstrip('/').split('/')
    check(not any(c in name for c in ':\0') and all(p and p not in ('.','..') and p==p.rstrip(' .') and not PureWindowsPath(p).is_reserved() for p in parts), 'ZIP 中含不安全的文件路径，请重新打包')
    if item.is_dir() or any(p.startswith('.') or p=='__MACOSX' for p in parts): return ''
    return parts[-1]
def read():
    with open(source,'rb') as stream:
        # Check the central directory before Python allocates the entries.
        eocd = zipfile._EndRecData(stream)
        check(eocd and eocd[zipfile._ECD_SIZE] <= 16*1024**2 and eocd[zipfile._ECD_ENTRIES_TOTAL]<=10000, 'ZIP 目录异常或条目超过 10000 个')
        with zipfile.ZipFile(stream) as z:
            entries = z.infolist()
            check(len(entries)<=10000, 'ZIP 条目超过 10000 个，请分批导入')
            tracks, total = [], 0
            for item in entries:
                name = filename(item)
                suffix = Path(name).suffix.lower()
                if not name or suffix[1:] not in allowed: continue
                check(not item.flag_bits & 1, '请先解密 ZIP 再导入')
                check(item.compress_type in (zipfile.ZIP_STORED,zipfile.ZIP_DEFLATED), '请使用标准 ZIP 压缩方式')
                total += item.file_size
                check(item.file_size<=512*1024**2 and total<=4*1024**3 and len(tracks)<2000, 'ZIP 限 2000 首、单首 512 MB、解压后合计 4 GB，请分包导入')
                tracks.append((item,name,suffix))
            check(tracks, 'ZIP 中没有支持的音频文件')
            check(shutil.disk_usage(target).free>total*2+16*1024**2, '磁盘空间不足，请先腾出配乐临时文件及入库空间')
            names=[]
            for index,(item,name,suffix) in enumerate(tracks):
                out = target/(str(index)+suffix)
                with z.open(item) as src, out.open('xb') as dst:
                    count=0
                    while True:
                        block=src.read(1024**2)
                        if not block: break
                        count+=len(block)
                        check(count<=item.file_size, 'ZIP 音频长度异常，已停止导入')
                        dst.write(block)
                    check(count==item.file_size, 'ZIP 音频不完整，请检查压缩包')
                names.append([out.name,name])
            print(json.dumps(names))
try: read()
except (zipfile.BadZipFile, UnicodeError, RuntimeError, ValueError, EOFError):
    sys.exit('ZIP 无法读取，请确认压缩包完整、没有加密且文件名编码正确')
except OSError: sys.exit('无法读取压缩包或写入临时文件，请检查可用空间及访问权限')
`

export async function readMusicZip<T>(zip:string,consume:(files:string[],group:string,names:Map<string,string>)=>Promise<T>){
 const source=localPath(zip)
 const st=await f.lstat(source)
 assert(ext(source)==='zip'&&st.isFile()&&!st.isSymbolicLink()&&!path.relative(source,await f.realpath(source)),'请选取本地 ZIP 文件')
 assert(st.size>0&&st.size<=4*1024**3,'ZIP 文件不能超过 4 GB，请分包导入')
 const group=usableName(path.parse(source).name.replace(/^[. ]+/,''))
 assert(!/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(group),'请重新命名 ZIP 文件')
 const tmp=await makeTemp()
 try{
  assert(!path.relative(tmp,await f.realpath(tmp))&&isWithin(cfg.tmp,tmp),'无法使用本机临时目录')
  const result=await run(path.join(cfg.speech,'python.exe'),['-I','-B','-X','utf8','-c',unpack,source,tmp,audioExt.join(',')],{timeout:300000,max:16*1024**2,quiet:true})
  const names=new Map<string,string>()
  for(const [key,title] of JSON.parse(result.stdout.toString('utf8'))){
   assert(/^\d+\.[a-z0-9]+$/.test(key)&&audioExt.includes(ext(key))&&ext(key)===ext(title)&&title===path.basename(title),'压缩包内音频名称无效')
   names.set(path.join(tmp,key),usableName(path.parse(title).name))
  }
  return await consume([...names.keys()],group,names)
 }finally{await discardTemp(tmp)}
}
