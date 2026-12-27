import {promises as f} from 'node:fs'
import path from 'node:path'
import {active,assert,makeClip,track,sequence,uid,usableName,clamp,sizeLabel,type Project,type Asset,type Sequence,type Track} from '../core/model'
import type {LayerInfo,LayerOptions,LayerResult} from '../core/psd'
import {makeTemp,discardTemp,publish,localPath,uniquePath,log} from './system'
import {processTask} from './tracking'
import type {Projects} from './projects'
import {probe} from './media'
import type {Job} from './jobs'
import {sampleId} from './integrity'
type Current={file:string;stamp:number;size:number;sample:string;info:LayerInfo}
let current:Current|undefined,pending:AbortController|undefined
export function cancelPSD(token?:string){
 if(!token||current?.info.token===token)current=undefined
 if(!token){pending?.abort();pending=undefined}
}
export async function scanPSD(input:string){
 cancelPSD()
 const abort=pending=new AbortController(),file=localPath(input)
 const st=await f.stat(file)
 assert(/\.(?:psd|psb)$/i.test(file)&&st.isFile()&&st.size>26&&st.size<=550*1024**2,'请选择不超过 550 MB 的 PSD 或 PSB 文件')
 const handle=await f.open(file,'r'),header=Buffer.alloc(26)
 try{await handle.read(header,0,26,0)}finally{await handle.close()}
 const h=header.readUInt32BE(14),w=header.readUInt32BE(18)
 assert(header.toString('ascii',0,4)==='8BPS'&&[1,2].includes(header.readUInt16BE(4)),'不是有效的 PSD / PSB')
 assert(header.readUInt16BE(22)===8&&header.readUInt16BE(24)===3,'目前支持 RGB 每通道 8 位。请在设计软件中另存为该格式，并启用兼容合并图。')
 assert(w>0&&h>0&&w<=8192&&h<=8192,'画布支持到每边 8192 像素')
 const sample=await sampleId(file,st.size)
 const info=await processTask<LayerInfo>({mode:'psd',file},abort.signal)
 assert(!abort.signal.aborted,'已取消读取')
 info.token=uid()
 current={file,stamp:st.mtimeMs,size:st.size,info,sample}
 if(pending===abort)pending=undefined
 return info
}
export function importPSD(repo:Projects,p:Project,opts:LayerOptions,j:Job){
 const source=current
 assert(source&&source.info.token===opts.token,'设计稿选择已失效，请重新打开')
 current=undefined
 return commitPSD(source,repo,p,opts,j)
}
async function commitPSD(source:Current,repo:Projects,p:Project,x:LayerOptions,j:Job){
 const {info,file,size,stamp,sample}=source,epoch=repo.epoch
 const verify=async()=>{
   j.check()
   assert(epoch===repo.epoch&&repo.p?.id===p.id&&repo.p.revision===p.revision,'处理期间工程已变化，未覆盖现有时间线。')
   const stat=await f.stat(file)
   assert(stat.size===size&&stat.mtimeMs===stamp&&(await sampleId(file,size))===sample,'源设计稿发生修改，请重新导入')
 }
 assert(['layers','image'].includes(x.mode)&&Number.isFinite(x.seconds)&&x.seconds>=.1&&x.seconds<=3600,'请选择正确的导入方式和时长')
 const ids=x.mode==='image'?[]:x.ids
 assert(Array.isArray(ids)&&ids.length<=122&&ids.every(id=>Number.isSafeInteger(id)&&info.layers[id]?.usable),'每次最多选择 122 份有效图层，可分批导入大型稿件。')
 const data=info.layers.filter(l=>ids.includes(l.index))
 if(x.mode==='layers')assert(data.length>0,'至少勾选一个图层')
 if(x.reference||x.mode==='image')assert(info.merged,'原文件未保存合并图')
 await verify()
 const root=path.join(path.dirname(repo.file),'分层素材')
 await f.mkdir(root,{recursive:true})
 const disk=await f.statfs(root)
 const needed=80*1024**2+4*(data.reduce((n,x)=>n+x.w*x.h,0)+info.w*info.h)
 assert(disk.bavail*disk.bsize>needed,'空间不足，拆分前请至少预留 '+sizeLabel(needed))
 const tmp=await makeTemp(root),title=usableName(path.parse(file).name).slice(0,50)
 const dir=await uniquePath(root,title)
 let made=false,done=false
 const owned:string[]=[]
 try{
   j.update(.01,'读取原稿与图层像素')
   const layers=await processTask<LayerResult[]>({mode:'psd',file,options:x,dir:tmp},j.signal,v=>j.update(.05+v*.63,'解码图层 · '+Math.round(v*100)+'%'))
   await verify()
   await f.mkdir(dir);made=true
   const fps=active(p).fps,len=Math.max(1,Math.round(x.seconds*fps)),even=(n:number)=>Math.max(16,Math.ceil(n/2)*2)
   const s=sequence(title+' · '+(x.mode==='image'?'原稿':'分层'),even(info.w),even(info.h),fps)
   const assets:Asset[]=[],video:Track[]=[],groups=new Map<string,string>(),set=uid()
   let reference:Track|undefined
   for(const [i,row] of layers.entries()){
      j.check()
      const orig=info.layers[row.index]
      const flat=row.index===-1
      const name=flat?'原稿合并图':orig.name
      const filename=String(row.index+1).padStart(3,'0')+' '+usableName(name).slice(0,50)+'.png'
      const dst=path.join(dir,filename)
      await publish(row.file,dst);owned.push(dst)
      const a=await probe(dst,j.signal)
      a.name=title+' · '+name;a.tag='PSD'+(flat?' 合并图':' 图层');a.layer={source:set,role:flat?'image':'layer',index:row.index}
      a.notes=(info.name+(orig?.group?'\n'+orig.group:'')+(orig?.sourceText?'\n'+orig.sourceText:'')).slice(0,1900)
      assets.push(a)
      const x0=row.x+(s.w-info.w)*.5,y0=row.y+(s.h-info.h)*.5
      const cx=(x0+a.w/2)/s.w,cy=(y0+a.h/2)/s.h
      assert(cx>=-3&&cx<=4&&cy>=-3&&cy<=4,'图层「'+name+'」偏离画布过远，请取消该层或先整理原文件')
      const factor=Math.max(a.w/s.w,a.h/s.h)
      assert(factor>=.02&&factor<=12,'图层「'+name+'」与画布的比例超出范围')
      const t=track('video',name)
      const c=makeClip(a,0,fps,{name,len,x:cx,y:cy,scale:factor,opacity:orig?.opacity??1,blend:orig?.blend||'normal'})
      t.hidden=flat?x.mode!=='image':orig.hidden
      if(x.groups&&orig?.groupKey){
        if(!groups.has(orig.groupKey))groups.set(orig.groupKey,uid())
        c.group=groups.get(orig.groupKey)
      }
      t.clips=[c]
      if(flat)reference=t;else video.unshift(t)
      j.update(.69+.26*(i+1)/layers.length,'配置图层 · '+name)
   }
   s.tracks=[track('text','字幕'),...(reference?[reference]:[]),...video,track('audio','声音'),track('audio','配乐')]
   assert(s.tracks.some(t=>t.type==='video'&&t.clips.length),'没有可用的设计稿图层')
   if(x.mode==='layers'&&!video.some(t=>!t.hidden))j.say('当前选择的图层都在原稿中隐藏，可点击轨道眼睛查看')
   await verify()
   await repo.edit([{op:'import',media:assets},{op:'addSequences',sequences:[s]}],'导入 PSD · '+title,p.revision,'本机',true,p.id,()=>!j.signal.aborted&&epoch===repo.epoch)
   done=true
   return {sequence:s.id,assets:assets.map(a=>a.id),message:x.mode==='image'?'已导入原稿合并图':'已在新时间线拆出 '+video.length+' 个图层'+(reference?'，原稿合并图在上方隐藏轨。':''),notes:info.warnings}
 }finally{
   if(made&&!done){
     for(const file of owned)await f.unlink(file).catch(log)
     await f.rmdir(dir).catch(log)
   }
   await discardTemp(tmp)
 }
}
