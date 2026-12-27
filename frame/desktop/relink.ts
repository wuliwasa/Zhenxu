import {promises as f} from 'node:fs'
import path from 'node:path'
import {type Asset,type Project,assert} from '../core/model'
import {type Job} from './jobs'
import {Projects,checkAssets} from './projects'
import {sampleId,fileDigest} from './integrity'
import {listFiles,probe} from './media'
import {localPath,isWithin,reportError} from './system'
export type RelinkResult={id:string;name:string;source:string;match?:string;reason:string;signature?:boolean}
export type RelinkPlan={revision:number;project:string;folder:string;rows:RelinkResult[];message:string}
export async function scanRelinks(p:Project,folder:string,j:Job):Promise<RelinkPlan>{
 const media=p.media.map(a=>({...a}))
 j.update(.01,'检查工程当前引用')
 await checkAssets(media)
 const lost=media.filter((a,i)=>a.offline||a.changed||p.media[i].offline||p.media[i].changed)
 if(!lost.length)return {project:p.id,revision:p.revision,folder,rows:[],message:'全部素材均可访问，无需重新链接。'}
 const dir=localPath(folder)
 assert(path.parse(dir).root!==dir,'请选择具体的素材文件夹')
 const index=new Map<string,string[]>()
 const files=await listFiles([dir],j.signal)
 for(const file of files){
   const leaf=path.basename(file).toLowerCase()
   let group=index.get(leaf)
   if(!group)index.set(leaf,group=[])
   group.push(file)
 }
 const rows:RelinkResult[]=[]
 const cache=new Map<string,{size:number;sample?:string}>()
 const used=new Map<string,string>()
 let i=0
 for(const a of lost){
   j.check();j.update(.1+.87*i++/lost.length,'核对原片  '+i+' / '+lost.length+'    '+a.name)
   const paths=index.get(path.basename(a.path).toLowerCase())||[]
   const row:RelinkResult={id:a.id,name:a.name,source:a.path,reason:'未找到同名文件'}
   rows.push(row)
   const matches:string[]=[]
   for(const file of paths){
     j.check()
     try{
      let entry=cache.get(file)
      if(!entry){entry={size:(await f.stat(file)).size};cache.set(file,entry)}
      if(entry.size!==a.size){row.reason='文件大小不同';continue}
      if(a.sample){
       entry.sample??=await sampleId(file,entry.size)
       if(a.sample!==entry.sample){row.reason='采样内容不同';continue}
      }
      matches.push(file)
     }catch(e){j.check();row.reason='无法读取'}
   }
   if(matches.length>1){row.reason='多个相同候选，请单独重连';continue}
   if(!matches.length)continue
   const file=matches[0],prior=used.get(file)
   if(prior&&prior!==a.path.toLowerCase()){
     for(const r of rows)if(r.match===file){r.match=undefined;r.reason='多份原片指向同一文件'}
     row.reason='多份原片指向同一文件';continue
   }
   if(!a.sample&&dependent(p,a)){row.reason='衍生素材缺少指纹，请单独确认';continue}
   used.set(file,a.path.toLowerCase())
   row.match=file;row.signature=!!a.sample;row.reason=a.sample?'采样匹配':'仅同名同大小'
 }
 const count=rows.filter(r=>r.match).length
 return {project:p.id,revision:p.revision,folder:dir,rows,message:'发现 '+rows.length+' 份异常引用，匹配 '+count+' 份'}
}
import {usesPlate} from '../core/plates'
export const dependent=(p:Project,a:Asset)=>!!(a.world||a.art||a.figure||a.portrait||a.deform||a.separated||a.restored||a.warp||a.compound||a.sequenceInfo||p.media.some(x=>usesPlate(x,a.id)||x.warp?.source===a.id||x.portrait?.source===a.id||x.deform?.source===a.id||x.separated?.source===a.id||x.restored?.source===a.id))
export function compatible(a:Asset,b:Asset){
 return a.kind===b.kind&&a.w===b.w&&a.h===b.h&&a.audio===b.audio&&a.codec===b.codec&&a.acodec===b.acodec&&a.rate===b.rate&&Math.abs(a.duration-b.duration)<.06&&Math.abs(a.fps-b.fps)<.1
}
export async function applyRelinks(repo:Projects,plan:RelinkPlan,ids:string[],j:Job){
 const p=repo.require()
 assert(p.id===plan.project&&p.revision===plan.revision,'工程已有变动，请重新匹配')
 const selected=new Set(ids),rows=plan.rows.filter(row=>row.match&&selected.has(row.id))
 assert(rows.length>0&&rows.length===selected.size,'请选择有匹配结果的素材')
 const assets=new Map(p.media.map(a=>[a.id,a]))
 const ops=[]
 for(const [i,row] of rows.entries()){
  j.check();j.update(i/rows.length,'验证媒体参数  '+(i+1)+' / '+rows.length+'    '+row.name)
  const old=assets.get(row.id)!,file=localPath(row.match!)
  assert(isWithin(plan.folder,file),'文件超出选定目录')
  const a=await probe(file,j.signal)
  assert(compatible(old,a)&&old.size===a.size&&(!old.sample||old.sample===a.sample),'原片与「'+row.name+'」不符，未改动工程。')
  ops.push({op:'relink',id:old.id,value:a,same:true})
 }
 j.check()
 const result=await repo.edit(ops,'批量重连 '+rows.length+' 份原片',p.revision,'本机',true,p.id,()=>!j.signal.aborted)
 return {revision:result.revision,message:'已重新链接 '+rows.length+' 份原片，可以撤销。'}
}
export async function verifyCollection(project:string,j:Job){
 const dir=path.dirname(project),list=path.join(dir,'素材校验.json')
 const st=await f.stat(list).catch(()=>null)
 if(!st?.isFile())throw Error('工程目录内没有「素材校验.json」。请在已打包的工程里使用此项。')
 assert(st.size<16*1024*1024,'校验记录过大')
 const records=JSON.parse(await f.readFile(list,'utf8')).files as {file:string;sha256:string;bytes:number}[]
 assert(Array.isArray(records)&&records.length<=50000&&records.every(x=>typeof x?.file==='string'&&/^[0-9a-f]{64}$/.test(x.sha256)&&Number.isSafeInteger(x.bytes)&&x.bytes>0),'校验记录无效')
 const total=records.reduce((n,r)=>n+r.bytes,0)
 const issues:string[]=[]
 let done=0
 const media=path.resolve(dir,'素材')
 if(records.length)assert(!(await f.lstat(media)).isSymbolicLink(),'请使用打包时生成的原始素材文件夹')
 for(const [i,r] of records.entries()){
   j.check()
   const file=localPath(path.resolve(dir,r.file))
   assert(path.dirname(file)===media,'无效的校验路径')
   const start=done
   try{
     const info=await f.lstat(file)
     if(!info.isFile()||info.isSymbolicLink()||info.size!==r.bytes)throw Error('文件大小或类型有变')
     if(r.sha256!==await fileDigest(file,j,n=>{
       done+=n;j.update(done/total,'校验原片  '+(i+1)+' / '+records.length+'   '+r.file)
     }))throw Error('文件内容有变')
   }catch(e){j.check();issues.push(r.file+'  '+reportError(e).slice(0,160))}
   done=start+r.bytes
 }
 return {message:issues.length?'发现 '+issues.length+' 份素材缺失或变化':'已核对 '+records.length+' 份原片，内容与打包时一致。',issues}
}
