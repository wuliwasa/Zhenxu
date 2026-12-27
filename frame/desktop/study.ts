/** Read the trusted film shipped with this build, never user-supplied archive names.
 * Entry offsets for this stored ZIP are generated in tools/study.py. */
import {promises as fs} from 'node:fs'
import {createHash} from 'node:crypto'
import path from 'node:path'
import {assert,now,uid,type Project} from '../core/model'
import {validate} from '../core/edit'
import {cfg,makeTemp,discardTemp,localPath,uniquePath} from './system'
import {digest} from './distribution'
import index from '../assets/study.json'
import reel from '../assets/reel.json'
import {gunzip} from 'node:zlib'
import {promisify} from 'node:util'
import {bindScene,readScene,type Recording} from './record'
import {saveRecord,storeFolder,putStill} from './journal-files'
export const studyPick=reel.pick
type Reel={schema:1;source:string;pick:string;records:Recording[];photos:{id:string;i:number;pic:string}[]}
/** Only pair the signed-off teaching material with its exact original film.
 * Rebind the actual committed step instead of applying operations a second time. */
async function addReel(folder:string,p:Project){
 const file=path.join(__dirname,'study-reel.gz')
 const archive=await fs.readFile(file)
 assert(archive.length===reel.bytes&&createHash('sha256').update(archive).digest('hex')===reel.sha256,'示例回放校验失败，请检查安装文件。')
 const raw=await promisify(gunzip)(archive,{maxOutputLength:24*1024**2})
 const data:Reel=JSON.parse(raw.toString('utf8'))
 assert(data.schema===1&&data.source===index.sha256&&data.pick===studyPick&&data.records.length===reel.records&&data.photos.length===reel.steps,'示例回放与当前素材不匹配。')
 const select=data.records.find(t=>t.detail.card.id===data.pick)
 assert(select?.detail.card.state==='done','缺少直剪完成版本。')
 const {s,luts}=bindScene(p,readScene(select,select.frames.length-1),true)
 p.sequences.push(s);p.active=s.id;p.luts={...p.luts,...luts};p.label='从《拾光手记》直剪实录创建'
 const dir=storeFolder(path.join(folder,p.name+'.zxproj'),p.id)
 for(const r of data.records){
   r.detail.card.project=p.id
   r.detail.origin='《拾光手记》直剪实录'
   await saveRecord(dir,r)
 }
 for(const photo of data.photos)await putStill(dir,photo.id,photo.i,Buffer.from(photo.pic,'base64'))
 const lines=['拾光手记  /  帧序直剪实录','',
 '本工程源于《拾光》，保留初剪和精剪两条时间线。进入「03 · 拾光手记」可继续剪辑。','',
 '在帧序中按 Ctrl + J 打开剪辑回放。选择「收紧两个细节镜头」已完成的一批，逐步回看。点「回放全过程」可连续播放同一次连接下的 6 批操作。',
 '「执行记录」保留实际取样和成片抽帧。上、下键切换步骤，左、右键逐帧查看。用「前后对照」观察修改效果。',
 '点「恢复为新时间线」可以保留本步状态继续修改。回放中的版本号属于源工程，本副本单独保存。','',
 '请一起保留素材和 .帧序过程 目录。转给同事时，可用「打包工程和素材」并勾选携带剪辑记录。']
 await fs.writeFile(path.join(folder,'操作说明.txt'),'\uFEFF'+lines.join('\r\n'),{flag:'wx'})
}

export async function studyProject(root:string,archive=path.join(cfg.tools,'first-lesson.zip'),trace=false){
 const parent=localPath(root)
 const st=await fs.lstat(archive).catch(()=>null)
 assert(st?.isFile()&&!st.isSymbolicLink()&&st.size===index.size,'找不到完整的《拾光》示例，请检查安装。')
 await fs.mkdir(parent,{recursive:true})
 const stats=await fs.statfs(parent)
 assert(stats.bavail*stats.bsize>index.size+128*1024**2,'当前工程目录空间不足，请预留至少 200 MB。')
 assert(await digest(archive)===index.sha256,'《拾光》示例文件与安装清单不符，请检查安装。')
 const temp=await makeTemp(parent)
 let moved=false
 try{
    const result=await uniquePath(parent,trace?'拾光手记':'拾光')
    const dir=path.join(temp,'素材')
    await fs.mkdir(dir)
    let doc:Project|undefined
    const fd=await fs.open(archive,'r')
    try{
       for(const file of index.files){
          assert(/^(?:素材\/[^/\\:]+\.(?:mp4|wav)|操作说明\.txt|素材校验\.json|拾光\.zxproj)$/.test(file.file),'内置素材记录不正确')
          const target=path.join(temp,file.file)
          const buf=Buffer.allocUnsafe(file.size)
          let got=0
          while(got<file.size){
            const n=await fd.read(buf,got,file.size-got,file.offset+got)
            assert(n.bytesRead>0,'示例不完整，无法读取。')
            got+=n.bytesRead
          }
          assert(createHash('sha256').update(buf).digest('hex')===file.hash,'素材校验失败 · '+file.file)
          if(file.file==='拾光.zxproj')doc=validate(JSON.parse(buf.toString('utf8').replace(/^\uFEFF/,'')))
          else if(!trace||file.file!=='操作说明.txt')await fs.writeFile(target,buf,{flag:'wx'})
       }
    }finally{await fd.close()}
    assert(doc&&doc.media.length===16,'示例工程素材不完整。')
    const p=doc
    p.id=uid();p.name=path.basename(result);p.created=p.modified=now();p.label='从《拾光》创建'
    for(const a of p.media){
       const file=path.join(temp,a.path)
       const info=index.files.find(t=>t.file===a.path.replaceAll('\\','/'))
       assert(path.dirname(file)===dir&&info?.size===a.size,'素材目录不符。')
       const stat=await fs.stat(file)
       a.stamp=stat.mtimeMs
       a.packedSHA=info.hash
    }
    if(trace)await addReel(temp,p)
    const final=p.name+'.zxproj'
    await fs.writeFile(path.join(temp,final),JSON.stringify(validate(p)),{flag:'wx'})
    await fs.rename(temp,result);moved=true
    return path.join(result,final)
 }finally{if(!moved)await discardTemp(temp)}
}
