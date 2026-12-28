import fs,{promises as f} from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {assert,uid,usableName,type Asset} from '../core/model'
import {rankSongs} from '../core/scoring'
import {planMusic,type MusicAction,type Song,type MusicList} from '../core/music'
import {cfg,Serial,atomic,readJson,isWithin,localPath,exists,shortHash,uniquePath,publish} from './system'
import {audioExt,ext,type Projects} from './projects'
import {probe,proxy,mediaFile,listFiles} from './media'
import {readMusicZip} from './music-zip'

type Entry={song:Song;file:string;stamp:string;hash?:string;probe?:Promise<Asset>;proxy?:Promise<string>}
type Counts={skipped:number;duplicate:number;added?:number}
const collator=new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'})
const same=(x:string,y:string)=>path.relative(x,y)===''
const signature=(st:fs.Stats)=>[st.size,st.mtimeMs,st.ctimeMs,st.ino].join('/')
async function digest(file:string){
 const hash=createHash('sha256')
 for await(const block of fs.createReadStream(file))hash.update(block)
 return hash.digest('hex')
}
async function matching(file:string,peers:Entry[]){
 if(!peers.length)return false
 const hash=await digest(file)
 for(const other of peers){
  other.hash??=await digest(other.file)
  if(hash===other.hash)return true
 }
 return false
}
async function ensureDirectory(dir:string){
 await f.mkdir(dir,{recursive:true})
 const st=await f.lstat(dir)
 assert(st.isDirectory()&&!st.isSymbolicLink()&&same(await f.realpath(dir),dir),'音乐库不能指向其他目录，请检查文件夹')
 return dir
}

/** Directory-backed library, deliberately independent from the active project and agent grants.
 * Only native picks and OS drops add files. Copied AI tasks get opaque IDs, never paths. */
export class MusicLibrary{
 private readonly serial=new Serial()
 private readonly entries=new Map<string,Entry>()
 private readonly stars=path.join(cfg.data,'配乐收藏.json')
 readonly dir=path.join(cfg.root,'音乐库')
 folder(){return ensureDirectory(this.dir)}
 private loaded=false
 private loading?:Promise<number>
 get count(){return this.entries.size}
 async prepare(){
  if(this.loaded)return this.count
  return this.loading??=this.refresh().then(x=>x.songs.length).finally(()=>{this.loading=undefined})
 }
 browse(hint:string,query='',duration=0){
  return rankSongs(Array.from(this.entries.values(),e=>e.song),hint,query,duration)
 }
 async source(id:string){
  const e=await this.entry(id),a=await this.read(e)
  await this.entry(id)
  return {...a,id:uid(),tag:'配乐',name:/配乐|BGM/i.test(a.name)?a.name:'BGM · '+a.name}
 }
 async best(hint:string,duration:number,rotation=0){
   const songs=this.browse(hint,'',duration)
   for(let i=0;i<Math.min(songs.length,12);i++){
     const song=songs[(i+rotation)%songs.length]
     try{return await this.source(song.id)}catch{}
   }
   throw Error('曲库里没有可读的配乐，请拖入音乐文件夹或刷新曲库')
 }
 private async readStars(){
  const saved=await readJson<unknown>(this.stars,[])
  return new Set<string>(Array.isArray(saved)?saved.filter(k=>typeof k==='string'&&/^[a-f0-9]{24}$/.test(k)):[])
 }
 private async entry(id:string){
  const e=this.entries.get(id)
  assert(e,'配乐已移动，请刷新音乐库')
  const stat=await f.lstat(e.file).catch(()=>undefined)
  assert(stat?.isFile()&&!stat.isSymbolicLink()&&signature(stat)===e.stamp&&isWithin(this.dir,e.file)&&same(await f.realpath(e.file),e.file),'配乐已变化，请刷新音乐库')
  return e
 }
 private async scan(){
  const dir=await this.folder()
  const stars=await this.readStars()
  const next=new Map<string,Entry>(),bySize=new Map<number,Entry[]>()
  const counts:Counts={skipped:0,duplicate:0}
  const folders=[dir]
  // Enumerate only local files. Probe metadata lazily as rows become visible.
  while(folders.length){
   const folder=folders.pop()!
   const files=await f.readdir(folder,{withFileTypes:true}).catch(()=>{counts.skipped++;return []})
   for(const item of files){
    if(item.name.startsWith('.')||item.isSymbolicLink())continue
    const file=path.join(folder,item.name)
    if(item.isDirectory()){folders.push(file);continue}
    if(!item.isFile()||!audioExt.includes(ext(file)))continue
    try{
     const st=await f.lstat(file)
     if(!st.isFile()||st.isSymbolicLink()||!st.size||!same(await f.realpath(file),file)){counts.skipped++;continue}
     const rel=path.relative(dir,file).toLowerCase(),stamp=signature(st),id=shortHash('music/'+rel+'/'+stamp)
     const peers=bySize.get(st.size)||[]
     if(await matching(file,peers)){counts.duplicate++;continue}
     const prior=this.entries.get(id)
     const song:Song={id,title:path.parse(file).name,group:path.relative(dir,folder),ext:ext(file),added:st.birthtimeMs,star:stars.has(shortHash(rel)),seconds:prior?.song.seconds}
     const e:Entry=prior||{song,file,stamp}
     e.song=song;e.file=file
     next.set(id,e);peers.push(e);bySize.set(st.size,peers)
    }catch{counts.skipped++}
   }
  }
  this.entries.clear()
  for(const [key,value] of next)this.entries.set(key,value)
  this.loaded=true
  return {counts,bySize}
 }
 private list(counts:Counts):MusicList{
  return {...counts,songs:Array.from(this.entries.values(),x=>({...x.song})).sort((a,b)=>collator.compare(a.title,b.title))}
 }
 refresh(){return this.serial.do(async()=>this.list((await this.scan()).counts))}
 star(id:string,want:boolean){
  return this.serial.do(async()=>{
   const e=await this.entry(id)
   const key=shortHash(path.relative(this.dir,e.file).toLowerCase())
   const set=await this.readStars()
   if(want)set.add(key);else set.delete(key)
   await atomic(this.stars,JSON.stringify([...set]))
   return e.song.star=want
  })
 }
 /** Files are copied, never moved. Preserve folder groupings for future searches. */
 zip(file:string){
  return this.serial.do(()=>readMusicZip(file,(files,group,names)=>this.copy(files,undefined,{group,names})))
 }
 async onlyAudioFolders(paths:string[]){
  if(!paths.length||paths.length>128)return false
  for(const raw of paths){
   const dir=localPath(raw)
   const st=await f.lstat(dir).catch(()=>null)
   if(!st?.isDirectory()||st.isSymbolicLink()||/^(?:配音|解说|对白|人声|旁白|音效|录音|同期声|voice|sfx|foley|narration)/i.test(path.basename(dir)))return false
  }
  const files=await listFiles(paths)
  const voice=/(?:^|[\\/])(?:配音|解说|对白|人声|旁白|音效|录音|同期声|voices?|sfx|foley|narration)[ _\-.\\/0-9]/i
  return files.some(v=>audioExt.includes(ext(v)))&&files.every(v=>
    audioExt.includes(ext(v))?!voice.test(v):/^(?:cover|album|front|folder|封面|专辑封面)\.(?:jpg|jpeg|png|webp)$/i.test(path.basename(v)))
 }
 add(paths:string[],directory:boolean){
  return this.serial.do(async()=>{
   const files=(await listFiles(paths)).filter(file=>audioExt.includes(ext(file)))
   const folders:string[]=[]
   if(directory)for(const raw of paths){
     const base=localPath(raw)
     const st=await f.lstat(base).catch(()=>null)
     if(st?.isDirectory()&&!st.isSymbolicLink())folders.push(base)
   }
   return this.copy(files,folders)
  })
 }
 private async copy(files:string[],bases?:string[],archive?:{group:string;names:Map<string,string>}){
   assert(files.length,'没有找到可加入音乐库的音频文件')
   const {bySize}=await this.scan()
   let added=0,duplicate=0,skipped=0
   for(const file of files){
    try{
     if(isWithin(this.dir,file)){duplicate++;continue}
     const st=await f.lstat(file)
     if(!st.isFile()||st.isSymbolicLink()||!same(await f.realpath(file),file)){skipped++;continue}
     const peers=bySize.get(st.size)||[]
     if(await matching(file,peers)){duplicate++;continue}
     const a=await probe(file)
     if(a.kind!=='audio'||!a.audio){skipped++;continue}
     const base=bases?.find(dir=>isWithin(dir,file))
     let group=this.dir
     if(archive){
      const folder=path.join(this.dir,archive.group)
      assert(isWithin(this.dir,folder),'文件夹名称不可用')
      group=await ensureDirectory(folder)
     }else if(base){
      assert(isWithin(base,file),'所选目录已变化')
      for(const part of path.relative(path.dirname(base),path.dirname(file)).split(path.sep)){
       const folder=path.join(group,usableName(part))
       assert(isWithin(this.dir,folder),'文件夹名称不可用')
       group=await ensureDirectory(folder)
      }
     }
     const dest=await uniquePath(group,archive?.names.get(file)||path.parse(file).name,path.extname(file))
     assert(isWithin(this.dir,dest),'无效的音乐库位置')
     const stage=path.join(group,'.zx-music-'+uid()+'.tmp')
     await f.copyFile(file,stage,fs.constants.COPYFILE_EXCL)
     try{
      assert((await f.stat(stage)).size===st.size&&signature(await f.lstat(file))===signature(st),'复制期间音频发生变化')
      await publish(stage,dest)
     }finally{await f.unlink(stage).catch(()=>{})}
     const copy=await f.lstat(dest)
     assert(copy.size===st.size,'音频复制不完整')
     const id=shortHash('music/'+path.relative(this.dir,dest).toLowerCase()+'/'+signature(copy))
     const song:Song={id,title:path.parse(dest).name,group:path.relative(this.dir,group),ext:ext(dest),star:false,added:copy.birthtimeMs,seconds:a.duration}
     const e:Entry={file:dest,stamp:signature(copy),song}
     this.entries.set(id,e);peers.push(e);bySize.set(st.size,peers);added++
    }catch{skipped++}
   }
   return this.list({added,duplicate,skipped})
 }
 private async read(e:Entry){
  e.probe??=probe(e.file).then(a=>{
    assert(a.kind==='audio'&&a.audio,'这个文件没有可用的音频')
    e.song.seconds=a.duration
    return a
  }).catch(err=>{e.probe=undefined;throw err})
  return e.probe
 }
 async duration(id:string){return (await this.read(await this.entry(id))).duration}
 async preview(id:string,fallback:boolean){
  const e=await this.entry(id),a=await this.read(e)
  if(!fallback)return e.file
  const dest=mediaFile(a,'proxy')
  if(await exists(dest))return dest
  e.proxy??=proxy(a,()=>{}).then(()=>dest).finally(()=>{e.proxy=undefined})
  return e.proxy
 }
 async place(repo:Projects,x:MusicAction){
  const epoch=repo.epoch
  const e=await this.entry(x.id),a=await this.read(e)
  const source={...a,id:uid(),tag:['配乐',e.song.group].filter(Boolean).join(' · ').slice(0,200)}
  await this.entry(x.id)
  const p=repo.require()
  assert(epoch===repo.epoch,'已切换工程，请重新选择配乐')
  const plan=planMusic(p,source,x)
  const label=(x.material?'导入配乐素材 · ':'添加配乐 · ')+e.song.title
  const result=plan.ops.length?await repo.edit(plan.ops,label,p.revision,'本机',true,p.id):undefined
  return {clip:result?.ids.at(-1),asset:plan.asset,len:plan.len,created:plan.created,track:plan.track}
 }
}
