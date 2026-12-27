import {promises as f} from 'node:fs'
import path from 'node:path'
import {type Project,type Asset,uid,assert,lengthOf,clamp,frameAt,isCovering,audition} from '../core/model'
import {validate} from '../core/edit'
import {type Recipe,type ShelfEntry,type Choices,type RecipeOptions,type RecipeSlot,describeRecipe,checkRecipe,bindRecipe,visuals,captureRecipe,userSlots,embedded,statusRecipe} from '../core/templates'
import {builtins,builtinRecipe} from '../core/template-styles'
import {Sight} from './sight'
import {buildVisual} from './stage'
import {cfg,uniquePath,log,makeTemp,discardTemp,publish,Serial} from './system'
import {safeFolder} from './guard'
import {type Projects,checkAssets} from './projects'
import {type Media,probe} from './media'
import {type Job} from './jobs'
import {processTask} from './tracking'
import {frame} from './render'

const shelf=()=>path.join(cfg.data,'时间线模板')
const lock=new Serial()
const ext='.zxtpl',cap=12*1024*1024
const fileId=/^[a-f0-9]{16}$/
function recipeFor(id:string){
 assert(fileId.test(id),'本机模板编号错误')
 return path.join(shelf(),id+ext)
}
function parseStyle(text:string){
 assert(Buffer.byteLength(text)<=cap,'每份模板上限 12 MB，请拆分长时间线后保存')
 let d:Recipe
 try{d=JSON.parse(text.replace(/^\uFEFF/,''),(k,v)=>{
    if(['__proto__','constructor','prototype','pathToFile','filename','url','src','script'].includes(k))throw Error('包含非法字段')
    if(k==='path'&&typeof v==='string')throw Error('不接受文件路径')
    return v
 })}catch{throw Error('模板已损坏或含外部文件引用')}
 try{return checkRecipe(d)}catch(e){throw Error('模板结构异常 · '+(e as Error).message)}
}
async function readStyle(file:string){
 assert(path.extname(file).toLowerCase()===ext,'仅能导入 .zxtpl 模板')
 const st=await f.lstat(file)
 assert(st.isFile()&&!st.isSymbolicLink()&&st.size>0&&st.size<=cap,'请选择小于 12 MB 的模板文件')
 return parseStyle(await f.readFile(file,'utf8'))
}
export async function getRecipe(id:string){
 if(builtins().includes(id))return builtinRecipe(id)
 await safeFolder(shelf());return readStyle(recipeFor(id))
}
const cached=new Map<string,{stamp:string;value:ShelfEntry}>()
export async function listRecipes(){
 const studio=builtins().map(id=>describeRecipe(builtinRecipe(id),id,0,true)),custom:ShelfEntry[]=[],unreadable:string[]=[]
 await safeFolder(shelf())
 const files=await f.readdir(shelf())
 for(const file of files){
    if(!file.endsWith(ext))continue
    const id=file.slice(0,-ext.length)
    if(!fileId.test(id))continue
    try{
       const key=recipeFor(id)
       const st=await f.lstat(key)
       const stamp=st.mtimeMs+':'+st.ctimeMs+':'+st.size
       const prev=cached.get(key)
       if(prev&&prev.stamp===stamp){custom.push(prev.value);continue}
       const d=await readStyle(key),value=describeRecipe(d,id,st.mtimeMs)
       cached.set(key,{stamp,value});custom.push(value)
    }catch(e){unreadable.push(file);log(e)}
 }
 return {items:custom.sort((a,b)=>b.updated-a.updated).concat(studio),unreadable}
}
async function storeRecipe(d:Recipe){
 await safeFolder(shelf())
 const value=JSON.stringify(d),id=uid()
 parseStyle(value)
 const dir=await makeTemp(shelf())
 try{
   const staged=path.join(dir,'clip.zxtpl')
   await f.writeFile(staged,value,{flag:'wx'})
   await publish(staged,recipeFor(id))
 }finally{await discardTemp(dir)}
 return describeRecipe(d,id,Date.now())
}
export async function archiveRecipe(id:string){
 return lock.do(async()=>{
   const d=await getRecipe(id)
   assert(fileId.test(id),'内置模板不能移除')
   const dir=path.join(shelf(),'已移除')
   await safeFolder(dir)
   const file=await uniquePath(dir,id,ext)
   await f.rename(recipeFor(id),file)
   cached.delete(recipeFor(id))
   return {name:d.title}
 })
}
export async function saveRecipe(p:Project,opts:RecipeOptions){
 return lock.do(async()=>{
    const {d,notes}=captureRecipe(p,opts)
    const item=await storeRecipe(d)
    return {item,notes}
 })
}
export async function importRecipe(file:string){
 return lock.do(async()=>storeRecipe(await readStyle(file)))
}
export async function exportRecipe(id:string,dir:string){
 const d=await getRecipe(id),file=await uniquePath(dir,d.title,ext)
 const payload=JSON.stringify(d)
 parseStyle(payload)
 const tmp=await makeTemp(dir)
 try{
    const staged=path.join(tmp,'clip.zxtpl')
    await f.writeFile(staged,payload,{flag:'wx'})
    await publish(staged,file)
    return file
 }finally{await discardTemp(tmp)}
}

function canReuse(v:RecipeSlot,a:Asset){
 return !a.offline&&!a.changed&&!!(v.figure&&a.figure||v.art&&a.art)&&JSON.stringify(v.figure||v.art)===JSON.stringify(a.figure||a.art)
}
async function checkFiles(p:Project,d:Recipe,x:Choices,extras:Map<string,Asset>){
 const ids=new Set(userSlots(d).map(v=>x.picks[v.id]?.asset))
 const list=[...p.media.filter(a=>ids.has(a.id)),...extras.values()].map(a=>({...a}))
 await checkAssets(list)
 const gone=list.find(a=>a.changed||a.offline)
 assert(!gone,'素材已变化或离线 · '+gone?.name)
}
async function image(v:RecipeSlot,folder:string,key:number,signal:AbortSignal,poster=false){
 const scale=Math.min(1,900/Math.max(1,v.w,v.h)),w=Math.max(2,Math.round(v.w*scale)),h=Math.max(2,Math.round(v.h*scale))
 const make=v.figure?{mode:'figure',size:poster?1024:2048,figure:v.figure}:{mode:'art-still',art:v.art,w,h,f:Math.round(clamp(key,0,v.art!.frames-1))}
 const bytes=await processTask<Uint8Array>(make,signal)
 const file=path.join(folder,'图层 '+uid()+'.png')
 await f.writeFile(file,bytes,{flag:'wx'})
 try{
    const asset=await probe(file,signal)
    asset.figure=v.figure;asset.name=v.name;asset.tag='图形'
    return asset
 }catch(e){await f.unlink(file).catch(log);throw e}
}
export async function focusRecipe(p:Project,d:Recipe,x:Choices,job:Pick<Job,'signal'|'check'>,progress?:(v:number)=>void){
 const network=new Sight(job)
 const slots=userSlots(d).filter(v=>v.kind!=='audio')
 const result:Record<string,number>={}
 try{
    const ref=new Map(d.items.filter(embedded).map(v=>[v.id,{...v,id:uid()} as Asset]))
    const s=bindRecipe(d,p,x,ref).s
    const names=new Map(slots.map(v=>[v.id,x.picks[v.id].asset]))
    const cells=d.seq.tracks.flatMap(t=>t.clips.filter(c=>!!c.asset&&c.type==='video'))
    for(const [i,v] of slots.entries()){
       job.check()
       const a=p.media.find(a=>a.id===names.get(v.id)),cell=cells.find(c=>c.asset===v.id)
       if(!a||!cell||!v.window&&cell.fit!=='cover'||x.picks[v.id].fit)continue
       const [w,h]=v.window||[1,1],ratio=w*s.w/(h*s.h),raw=a.w/a.h,idx=raw>ratio?0:1
       const window=idx===0?ratio/raw:raw/ratio
       if(window>.995)continue
       const media=s.tracks.flatMap(t=>t.clips).find(q=>q.asset===a.id&&q.type==='video'&&q.start===cell.start&&q.len===cell.len)
       if(!media)continue
       const list=await network.inspect(s,{...media,crop:{l:0,t:0,r:0,b:0}},a,14,2)
       const tests=list.flatMap(r=>r.boxes.filter(q=>q[4]>.74))
       if(tests.length){
         const weights=tests.map(q=>q[2]*q[3]*q[4])
         const center=tests.reduce((sum,q,j)=>sum+(q[idx]+q[idx+2]*.48)*weights[j],0)/weights.reduce((s,x)=>s+x,0)
         const l=clamp(center-window*(idx===0?.5:.39),0,1-window)
         const total=(left:number)=>tests.reduce((sum,q,j)=>{
             const len=q[idx+2]
             const pad=len*.18,u=q[idx]-pad,b=q[idx]+len+pad
             return sum+weights[j]*(Math.max(0,left-u)+Math.max(0,b-left-window))
         },0)
         const half=(1-window)*.5
         let best=l,score=total(l)
         for(const u of [half,0,1-window,...tests.flatMap(q=>[q[idx]-q[idx+2]*.18,q[idx]+q[idx+2]*1.18-window])]){
            const t=clamp(u,0,1-window),value=total(t)
            if(value+1e-8<score){score=value;best=t}
         }
         result[v.id]=clamp(best/(1-window),0,1)
       }
       progress?.((i+1)/slots.length)
    }
    return result
 }finally{network.close()}
}
export async function previewRecipe(p:Project,d:Recipe,x:Choices,at:number,signal:AbortSignal){
 const {errors}=statusRecipe(d,x,p.media)
 if(errors.length)throw Error(errors[0])
 const dir=await makeTemp(),extras=new Map<string,Asset>()
 try{
   const t=clamp(Math.round(at)||0,0,lengthOf(d.seq)-1)
   const lookup=new Map(visuals(d,x).map(v=>[v.id,v]))
   for(const v of lookup.values()){
      const found=p.media.find(a=>canReuse(v,a))
      const placeholder=found||{...v,id:uid(),kind:'image',duration:0,hash:'0'.repeat(16),path:'',art:undefined,codec:'png',acodec:'',size:0,stamp:0,fps:0,rate:0} as Asset
      extras.set(v.id,placeholder)
   }
   const {s,luts}=bindRecipe(d,p,x,extras)
   const issued=new Map<string,Asset>()
   const added:Asset[]=[]
   const source=new Map([...extras].map(([id,a])=>[a.id,id]))
   for(const c of s.tracks.flatMap(v=>v.clips)){
     if(!c.asset||!isCovering(c,t))continue
     const id=source.get(c.asset)
     if(!id||extras.get(id)!.path)continue
     const v=lookup.get(id)!
     const f=v.art?Math.round(frameAt(c,t,s.fps)*v.art.fps):0
     const tag=id+':'+f
     if(!issued.has(tag)){const a=await image(v,dir,f,signal,true);issued.set(tag,a);added.push(a)}
     c.asset=issued.get(tag)!.id;c.offset=0
   }
   const q=audition({...p,media:[...p.media,...added],luts:{...p.luts,...luts}},s)
   const short=Math.max(16,Math.round(Math.min(470,880*Math.min(s.w,s.h)/Math.max(s.w,s.h))))
   const jpeg=await frame(q,t,short,signal,s)
   return 'data:image/jpeg;base64,'+jpeg.toString('base64')
 }finally{await discardTemp(dir)}
}
export function clearGenerated(added:Asset[]){return Promise.all(added.map(a=>f.unlink(a.path).catch(log)))}
export async function generateRecipe(p:Project,file:string,d:Recipe,x:Choices,job:Job,ensure:()=>void,progress:(v:number,str:string)=>void){
 const needed=visuals(d,x),extras=new Map<string,Asset>(),added:Asset[]=[]
 const check=()=>{job.check();ensure()}
 try{
   check()
   const {errors}=statusRecipe(d,x,p.media)
   if(errors.length)throw Error(errors.slice(0,3).join('。'))
   for(const [i,v] of needed.entries()){
      await job.checkpoint();check()
      let item=[...p.media,...added].find(a=>canReuse(v,a))
      if(!item){
         const tell=(n:number)=>progress((i+n)/needed.length,'生成可编辑图形 · '+(i+1)+' / '+needed.length+' · '+v.name)
         tell(0)
         if(v.figure){
            const folder=path.join(path.dirname(file),'图形素材')
            await safeFolder(folder)
            item=await image(v,folder,0,job.signal)
         }else item=await buildVisual(file,v.art!,job.signal,n=>tell(n/v.art!.frames),check)
         added.push(item)
      }
      extras.set(v.id,item)
   }
   await checkFiles(p,d,x,extras);check()
   const {s,notes,luts}=bindRecipe(d,p,x,extras)
   const q=audition({...p,media:[...p.media,...added],luts:{...p.luts,...luts}},s)
   validate(q)
   return {s,notes,luts,added}
 }catch(e){await clearGenerated(added);throw e}
}
export async function useRecipe(repo:Projects,media:Media,p:Project,id:string,choices:Choices[],job:Job){
 assert(choices.length>0&&choices.length<=50,'一次可创建 1–50 条时间线')
 const epoch=repo.epoch
 const check=()=>assert(repo.epoch===epoch&&repo.p===p,'当前工程已发生变更，未提交模板。请重新打开。')
 const d=await getRecipe(id)
 check()
 const complete:Asset[]=[],ops:any[]=[],seqs:Recipe['seq'][]=[]
 let saved=false
 try{
    let working=p
    for(const [i,x] of choices.entries()){
       const mark=(v:number,msg:string)=>job.update(.96*(i+v)/choices.length,'第 '+(i+1)+' 条 · '+msg)
       mark(0,'检查素材')
       const {s,notes,luts,added}=await generateRecipe(working,repo.file,d,x,job,check,mark)
       complete.push(...added);seqs.push(s)
       for(const [key,data] of Object.entries(luts))ops.push({op:'lut',key,data})
       working={...working,sequences:[...working.sequences,s],media:[...working.media,...added],luts:{...working.luts,...luts}}
       for(const note of notes.slice(0,6))job.say(note)
    }
    check();job.check()
    if(complete.length)ops.push({op:'import',media:complete})
    ops.push({op:'addSequences',sequences:seqs})
    const result=await repo.edit(ops,'套用模板 · '+d.title,p.revision,'本机',true,p.id,()=>!job.signal.aborted&&repo.epoch===epoch)
    saved=true
    if(complete.length)void media.ensure(complete)
    return {sequences:seqs.map(s=>s.id),revision:result.revision,message:'已创建 '+seqs.length+' 条可编辑时间线，原版本保留。'}
 }catch(e){if(!saved)await clearGenerated(complete);throw e}
}
