import {promises as fs} from 'node:fs'
import path from 'node:path'
import {assert} from '../core/model'
import {allowedMedia,audioExt,videoExt,imageExt,ext} from './projects'
import {isWithin,localPath,shortHash} from './system'

export type EpisodeSource={name:string;folder:string;files:string[];script?:string;music?:string;issue?:string;fingerprint:string;withoutMusic?:string}
type Listing={dirs:string[];files:string[];project:boolean}
type Stamp={file:string;identity:string;size:number}
type Budget={entries:number;dirs:number;files:number}
const budget=():Budget=>({entries:0,dirs:0,files:0})
const collator=new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'})
const order=(a:string,b:string)=>collator.compare(a,b)||(a<b?-1:a>b?1:0)
const scripts=['txt','md','csv','tsv','srt','xlsx','docx']
const types=new Set([...allowedMedia,...scripts])
const picture=(file:string)=>videoExt.includes(ext(file))||imageExt.includes(ext(file))
const ignore=/^(?:分集剪辑-|\.|~\$|\$RECYCLE\.BIN$|System Volume Information$|__MACOSX$|(?:node_modules|cache|temp|tmp|render[s]?|output[s]?|export[s]?|archive|preview[s]?|prox(?:y|ies)|autosave|备份|代理|代理文件|工程|工程文件|帧序工程|缓存|临时|渲染缓存|预览|导出|输出|成片|交付|已剪辑|废片|审片|成片输出|批量导出)(?:$|[ _-]))/i
const musicDir=/^(?:(?:共享|公共|共用|常用)[ _-]*)?(?:BGM|配乐|背景音乐|音乐|music|soundtrack)(?:库|素材)?$/i
const groupDir=/^(?:原始素材|原片|原素材|原视频|源视频|素材|视频|画面|镜头|分镜|图片|图像|静帧|插镜|补镜|剧本|脚本|对白|台词|配音|音轨|声音|音频|旁白|字幕|音效|配音旁白|music|videos?|clips?|shots?|media|images?|stills?|audios?|voices?|sfx|scripts?|subtitles?)(?:素材|文件|文档|视频)?$/i
const narration=/配音|旁白|解说|人声|对白|台词|同期声|原声|录音|音效|拟音|voice|narrat|dialog|foley|sfx/i
const musicName=/BGM|配乐|背景音乐|(?:^|[ _.()-])(?:music|soundtrack)(?:$|[ _.()\d-])/i
const namedScript=/剧本|脚本|台本|分镜|对白|台词|文案|storyboard|script/i
const metadata=/^(?:read[ _-]?me|license|credits?|notes?|manifest|说明|素材说明|使用说明|授权|版权|清单|日志|备注|文件列表|导出报告|使用须知)(?:$|[ _.-])/i
const episodeName=/第\s*(\d+|[一二三四五六七八九十百零〇两]+)\s*集|(?:^|[_. -])(?:S\d+)?EP?[ _. -]?(\d+)/i
const key=(name:string)=>{
 const m=episodeName.exec(name.normalize('NFKC')),value=m?.[1]||m?.[2]
 if(!value)return
 if(/^\d+$/.test(value))return value.replace(/^0+(?=\d)/,'')
 let count=0,block=0
 for(const ch of value.replaceAll('两','二').replaceAll('〇','零')){
   if(ch==='十'||ch==='百'){count+=(block||1)*(ch==='十'?10:100);block=0}
   else block=block*10+'零一二三四五六七八九'.indexOf(ch)
 }
 return String(count+block)
}
const dedicated=(root:string,file:string)=>path.relative(root,path.dirname(file)).split(path.sep).some(dir=>musicDir.test(dir))
const isMusic=(root:string,file:string)=>{
 const name=path.parse(file).name
 return audioExt.includes(ext(file))&&!narration.test(name)&&(dedicated(root,file)||musicName.test(name))
}
const error=(e:unknown)=>e instanceof Error&&!(e as NodeJS.ErrnoException).code?e.message:'读取失败，请检查素材是否仍在原处以及文件夹权限。'
class TooLarge extends Error{}
async function directory(dir:string){
 const stat=await fs.lstat(dir)
 assert(stat.isDirectory()&&!stat.isSymbolicLink()&&!path.relative(dir,await fs.realpath(dir)),'请选择本机原始目录，不支持链接或重定向目录。')
}
async function rootPath(root:string){
 const dir=path.resolve(localPath(root))
 assert(path.parse(dir).root!==dir&&!ignore.test(path.basename(dir)),'请选中具体的素材文件夹，避开盘符根目录、缓存与输出目录。')
 await directory(dir)
 return dir
}
async function stamp(file:string):Promise<Stamp>{
 const st=await fs.lstat(file,{bigint:true})
 assert(st.isFile()&&!st.isSymbolicLink()&&!path.relative(file,await fs.realpath(file)),'发现变动或链接，请重新扫描。')
 assert(st.size>0n,'空文件，请检查 '+path.basename(file))
 return {file,identity:[st.dev,st.ino,st.size,st.mtimeNs,st.ctimeNs].join('/'),size:Number(st.size)}
}
// Count entries while enumerating. Never follow directory links or enumerate
// subfolders of an existing project, even if they contain a collected media set.
async function list(folder:string,b:Budget):Promise<Listing>{
 if(++b.dirs>4096)throw new TooLarge('文件夹超过 4096 个，请分批选择。')
 await directory(folder)
 const dirs:string[]=[],files:string[]=[]
 for await(const entry of await fs.opendir(folder)){
   if(++b.entries>50000)throw new TooLarge('扫描范围超过 50000 个条目，请缩小选择范围。')
   const name=entry.name
   if(name.startsWith('.')||name.startsWith('~$')||entry.isSymbolicLink())continue
   const file=path.join(folder,name)
   if(entry.isDirectory()){if(!ignore.test(name))dirs.push(file);continue}
   if(!entry.isFile())continue
   const type=ext(file)
   if(type==='zxproj')return {dirs:[],files:[],project:true}
   if(!types.has(type)||scripts.includes(type)&&metadata.test(path.parse(name).name))continue
   if(++b.files>20000)throw new TooLarge('可用文件超过 20000 份，请分批选择。')
   files.push(file)
 }
 return {dirs:dirs.sort(order),files:files.sort(order),project:false}
}
async function gather(folder:string,b:Budget,head:Listing,shared=false){
 const files:string[]=[]
 async function walk(node:Listing,depth:number){
   assert(depth<=8,'目录层级过深，请把本集素材放在八层目录内。')
   for(const file of node.files){
     if(shared&&!isMusic(folder,file))continue
     if(!audioExt.includes(ext(file))&&dedicated(folder,file))continue
     files.push(file)
     assert(files.length<=1000,shared?'共享音乐过多，请控制在 1000 首以内。':'本集素材超过 1000 份，请精简后再扫描。')
   }
   for(const child of node.dirs){
     if(shared&&!depth&&!musicDir.test(path.basename(child)))continue
     const info=await list(child,b)
     if(info.project)continue
     if(!shared&&!musicDir.test(path.basename(child))&&!dedicated(folder,child)&&key(path.basename(child)))throw Error('发现嵌套的分集目录，请选择各集共同的上层文件夹。')
     await walk(info,depth+1)
   }
 }
 await walk(head,0)
 return files.sort(order)
}
function chooseScript(folder:string,files:string[]){
 const rank=(file:string)=>namedScript.test(path.parse(file).name)?3:namedScript.test(path.relative(folder,path.dirname(file)))?2:ext(file)==='srt'?0:1
 const options=files.filter(f=>scripts.includes(ext(f))).sort((a,b)=>rank(b)-rank(a))
 assert(options.length<2||rank(options[0])>rank(options[1]),'找到多份剧本候选，请只保留一份，或将要用的文件命名为「剧本」。')
 return options[0] as string|undefined
}
function invalid(folder:string,issue:string):EpisodeSource{
 return {name:path.basename(folder),folder,files:[],issue,fingerprint:''}
}
async function episode(folder:string,b:Budget,head:Listing,shared?:string,skipMusic=false):Promise<EpisodeSource>{
 const name=path.basename(folder)
 const collected=await gather(folder,b,head)
 const music=skipMusic?undefined:collected.find(file=>isMusic(folder,file))||shared
 const script=chooseScript(folder,collected)
 const files=collected.filter(file=>!scripts.includes(ext(file))&&!isMusic(folder,file))
 assert(files.some(picture),'没有找到视频或图片，请补入本集画面。')
 const ids=new Set([key(name),...files.filter(file=>picture(file)||narration.test(path.basename(file))).map(file=>key(path.parse(file).name)),script&&key(path.parse(script).name)].filter(Boolean))
 assert(ids.size<2,'集号不一致，请确认剧本和画面属于同一集。')
 // Only the chosen BGM is pinned. A new episode or a changed global playlist
 // must not shift the music assigned to an existing queued episode.
 const inputs=[...files,...(script?[script]:[]),...(music?[music]:[])]
 const signatures:Stamp[]=[]
 for(let i=0;i<inputs.length;i+=12)signatures.push(...await Promise.all(inputs.slice(i,i+12).map(stamp)))
 assert(!script||signatures[files.length].size<(['xlsx','docx'].includes(ext(script))?32:8)*1024**2,'剧本文件过大，请拆成单集文档。')
 const fingerprint=shortHash(JSON.stringify([folder,signatures]))
 return {name,folder,files,script,music,fingerprint,withoutMusic:music?shortHash(JSON.stringify([folder,signatures.slice(0,-1)])):fingerprint}
}
const episodes=(head:Listing)=>head.dirs.filter(d=>!musicDir.test(path.basename(d))&&!groupDir.test(path.basename(d)))
export async function scanSeries(root:string):Promise<EpisodeSource[]>{
 const base=await rootPath(root),b=budget(),top=await list(base,b)
 assert(!top.project,'所选目录含帧序工程，请选择剪辑前的原始素材目录。')
 const folders=episodes(top)
 assert(folders.length<=300,'单批最多 300 集，请分批选择。')
 if(!folders.length){
   try{return [await episode(base,b,top)]}
   catch(e){if(e instanceof TooLarge)throw e;return [invalid(base,error(e))]}
 }
 const shared=await gather(base,b,top,true),out:EpisodeSource[]=[]
 for(const folder of folders){
   try{
     const head=await list(folder,b)
     if(head.project)continue
     out.push(await episode(folder,b,head,shared.length?shared[out.length%shared.length]:undefined))
   }catch(e){
     if(e instanceof TooLarge)throw e
     out.push(invalid(folder,error(e)))
   }
 }
 if(top.files.some(file=>videoExt.includes(ext(file))||scripts.includes(ext(file))&&namedScript.test(path.parse(file).name))||
    top.dirs.some(dir=>groupDir.test(path.basename(dir))&&!musicDir.test(path.basename(dir)))){
   assert(out.length<300,'本批已有 300 集，请先将根目录散放的素材归入各集。')
   out.push(invalid(base,'根目录也有单独的素材或剧本，请分别移入对应的分集目录。'))
 }
 assert(out.length,'没有找到分集素材目录，请检查选择的位置。')
 return out
}
export async function checkSource(source:EpisodeSource,root:string,skipMusic=false):Promise<void>{
 const base=await rootPath(root),folder=path.resolve(localPath(source.folder))
 assert(!source.issue&&source.fingerprint&&source.folder===folder&&(folder===base||path.dirname(folder)===base&&!ignore.test(path.basename(folder))),'分集目录不在本次扫描范围，请重新选择。')
 let shared:string|undefined
 if(!skipMusic&&source.music&&!isWithin(folder,source.music)){
   const file=path.resolve(localPath(source.music)),rel=path.relative(base,file).split(path.sep)
   assert(file===source.music&&isWithin(base,file)&&isMusic(base,file)&&(rel.length===1||musicDir.test(rel[0]))&&!rel.some(p=>p.startsWith('.')),'共享配乐不在扫描目录内。')
   shared=file
 }
 try{
   const b=budget(),head=await list(folder,b)
   assert(!head.project&&(folder!==base||!episodes(head).length),'目录用途已变化。')
   const current=await episode(folder,b,head,shared,skipMusic)
   assert(current.name===source.name&&current.fingerprint===(skipMusic&&source.withoutMusic||source.fingerprint)&&current.script===source.script&&(skipMusic||current.music===source.music)&&
      Array.isArray(source.files)&&source.files.length===current.files.length&&current.files.every((file,i)=>source.files[i]===file),'画面、声音或剧本清单不同。')
 }catch(e){throw Error('本集素材已变化或无法访问，请重新扫描。'+error(e))}
}
