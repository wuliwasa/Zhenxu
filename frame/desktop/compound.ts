
import path from 'node:path'
import {promises as f} from 'node:fs'
import {type Project,type Asset,lengthOf,assert,active,sizeLabel,now,uid,mediaBy} from '../core/model'
import {prepareComposite,instances,type CompositeRequest} from '../core/compound'
import {validate} from '../core/edit'
import {Job} from './jobs'
import {Projects,checkAssets} from './projects'
import {probe,proxy,Media} from './media'
import {discardTemp,makeTemp,publish,uniquePath} from './system'
import {render} from './render'
export async function commitComposite(repo:Projects,p:Project,request:CompositeRequest,job:Job){
 const {seq,old,start,layer,alpha,audioOnly}=prepareComposite(p,request)
 const input=old?{...p,active:seq.id}:{...p,sequences:[...p.sequences,seq],active:seq.id}
 validate(input)
 const epoch=repo.epoch
 const checked=async()=>{
   job.check()
   assert(repo.epoch===epoch&&repo.p?.id===p.id&&repo.p.revision===p.revision,'处理期间工程有更改，未覆盖已有操作。请重新执行。')
   const sourceIds=new Set(seq.tracks.flatMap(t=>t.clips.map(c=>c.asset)))
   const files=p.media.filter(a=>sourceIds.has(a.id)).map(a=>({...a}))
   if(files.some(a=>a.compound?.dirty))throw Error('内部还有修改未发布的复合素材，请从最内层更新')
   await checkAssets(files)
   assert(files.every(a=>!a.changed&&!a.offline),'合成中的原片不可用，请检查素材')
 }
 await checked()
 const dir=path.join(path.dirname(repo.file),'复合素材')
 await f.mkdir(dir,{recursive:true})
 const disk=await f.statfs(dir)
 const estimated=(audioOnly?290000:seq.w*seq.h*(alpha?.85:.5)*seq.fps)*lengthOf(seq)/seq.fps
 assert(disk.bavail*disk.bsize>estimated+134217728,'请为复合素材预留 '+sizeLabel(estimated+134217728)+' 磁盘空间')
 const tmp=await makeTemp(dir)
 let file:string|undefined,committed=false
 try{
   job.say('合成 '+seq.name+' · '+lengthOf(seq)+' 帧')
   const result=await render(input,{name:'compound',format:audioOnly?'wav':'mov',quality:'master',codec:audioOnly?'auto':alpha?'prores4444':'prores',subs:true,qc:false,sidecar:false,alpha},tmp,job,(v,d)=>job.update(v*.67,d))
   await checked()
   const target=await uniquePath(dir,seq.name.slice(0,64)+' v'+(p.revision+1),audioOnly?'.wav':'.mov')
   await publish(result.file,target);file=target
   const asset=await probe(target,job.signal)
   if(old)asset.id=old.id
   asset.name=seq.name
   asset.compound={sequence:seq.id,alpha,built:now()}
   assert(!alpha||asset.alpha,'透明通道校验未通过')
   if(!audioOnly)await proxy(asset,v=>job.update(.68+.31*v,'准备复合预览 · '+Math.round(100*v)+'%'),job.signal)
   await checked()
   const op=old?{op:'compound',refresh:true,asset,parent:request.parent}:{op:'compound',seq,start,layer,ids:request.ids,asset}
   const resultIds=await repo.edit([op],old?'更新复合片段':'创建复合片段',p.revision,'本机',true,p.id,()=>!job.signal.aborted)
   committed=true
   const count=instances(repo.require(),asset.id).length
   return {asset:asset.id,sequence:seq.id,ids:resultIds.ids,message:old?'已同步 '+count+' 处复合片段引用':'已创建复合片段 · '+seq.name}
 }finally{
   if(file&&!committed)await f.unlink(file).catch(()=>{})
   await discardTemp(tmp)
 }
}
