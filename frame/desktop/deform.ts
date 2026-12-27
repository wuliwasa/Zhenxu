import path from 'node:path'
import os from 'node:os'
import {promises as f} from 'node:fs'
import {isDeepStrictEqual} from 'node:util'
import {spawn} from 'node:child_process'
import {pipeline} from 'node:stream/promises'
import {type Asset,type Project,assert,sizeLabel,active,findClip} from '../core/model'
import {type Deform,type MeshRequest,type MeshCheck,meshPlan,meshReport,deformBytes} from '../core/deform'
import type {Job} from './jobs'
import {sourceArgs,alignedAudio} from './portrait'
import {checkAssets,type Projects} from './projects'
import {inputArgs,ingestColor,probe,proxy,type Media} from './media'
import {processTask} from './tracking'
import {log,cfg,ff,run,makeTemp,discardTemp,uniquePath,publish,abortError,lines,children} from './system'
type Work=Pick<Job,'signal'|'check'|'update'>
let pending:AbortController|undefined
export function stopMeshFrame(){pending?.abort();pending=undefined}
export async function meshPreview(p:Project,x:{clip:string;asset:string;time:number}){
 const s=active(p),hit=findClip(s,x.clip)
 assert(hit,'请重新打开网格变形')
 const {source:a,options:o}=meshPlan(p,hit.c,s.fps)
 assert(a.id===x.asset&&Number.isFinite(x.time)&&x.time>=0&&x.time<=1e7,'源画面已变动')
 stopMeshFrame()
 const controller=pending=new AbortController()
 try{
   const {input,vf}=sourceArgs(a,{first:Math.max(0,Math.min(a.duration-1e-5,o.held??x.time)),fps:o.fps,count:1})
   const still=a.kind==='image'
   const k=Math.min(1,2048/Math.max(a.w,a.h))
   const filter=[...(still?ingestColor(a):vf),'scale='+Math.max(1,Math.round(a.w*k))+':'+Math.max(1,Math.round(a.h*k))+':flags=bicubic','format=rgba']
   const {stdout}=await ff([...(still?inputArgs(a.path,a):input),'-map','0:V:0','-an','-frames:v','1','-threads','2','-vf',filter.join(','),'-f','image2pipe','-c:v','png','pipe:1'],{timeout:40000,nice:true,signal:controller.signal,max:32*1024**2})
   assert(stdout.length>20,'未找到该位置的原片画面')
   return stdout
 }finally{if(pending===controller)pending=undefined}
}
function surfaceExe(){
 const dir=path.basename(__dirname)==='app.asar'?path.dirname(__dirname):__dirname
 return path.join(dir,'surface.exe')
}
/** Lossless straight RGBA64 in both directions. The renderer samples in
 * premultiplied space. A still or freeze sends the source only once. */
async function meshStream(dir:string,source:Asset,o:Deform,j:Work){
 j.check()
 const still=source.kind==='image'||o.held!=null
 const audio=!still&&source.audio
 const params={...o,first:source.kind==='image'?0:o.held??o.first,count:still?1:o.count}
 const {fps,input,vf,pre,duration}=sourceArgs(source,params,audio)
 const base=['-hide_banner','-v','error','-nostdin','-nostats','-filter_threads','3']
 const raw=['-pix_fmt','rgba64le']
 const src=source.kind==='image'?inputArgs(source.path,source):input
 const filters=[...(source.kind==='image'?ingestColor(source):vf),'scale=iw:ih:flags=bicubic','format=rgba64le']
 const decoder=[...base,...src,'-map','0:V:0','-an','-sn','-dn','-vf',filters.join(','),'-frames:v',String(params.count),'-threads:v','2',...raw,'-fps_mode','passthrough','-f','rawvideo','pipe:1']
 const encoder=[...base,'-f','rawvideo',...raw,'-s',source.w+'x'+source.h,'-framerate',fps,'-i','pipe:0',...(audio?input:[]),'-map','0:v:0','-map_metadata','-1','-map_chapters','-1','-c:v','ffv1','-level:v','3','-g:v','1','-slicecrc:v','1','-threads:v','5',...raw,'-fps_mode','passthrough',...(audio?alignedAudio(source,1,pre,duration,o.first):['-an']),'-progress','pipe:1','surface.mkv']
 const cmds=[{exe:cfg.ff,args:decoder},{exe:surfaceExe(),args:still?['--still']:[]},{exe:cfg.ff,args:encoder}]
 const procs=cmds.map(x=>spawn(x.exe,x.args,{cwd:dir,windowsHide:true,shell:false,stdio:['pipe','pipe','pipe']}))
 const stop=()=>{for(const p of procs)if(!p.killed&&p.exitCode==null)try{p.kill()}catch{}}
 let reason:Error|undefined
 const fail=(e:Error)=>{reason??=e;stop()}
 const timer=setTimeout(()=>fail(Error('等待变形处理超时，请缩短片段后重试')),180000)
 const waits=procs.map((p,i)=>new Promise<void>(resolve=>{
   children.add(p)
   if(p.pid)try{os.setPriority(p.pid,os.constants.priority.PRIORITY_BELOW_NORMAL)}catch{}
   let error=''
   const receive=lines(line=>{error=(error+'\n'+line).slice(-1200)})
   p.stderr.on('data',receive)
   p.on('error',fail)
   p.on('close',code=>{
      receive();children.delete(p)
      if(code!==0&&!p.killed)fail(Error(['解码','网格变形','副本编码'][i]+'未完成 '+error.trim()))
      resolve()
   })
 }))
 procs[0].stdin.on('error',()=>{});procs[0].stdin.end()
 procs[2].stdout.on('data',lines(line=>{
    if(!line.startsWith('frame='))return
    const n=parseInt(line.slice(6))
    if(!Number.isFinite(n))return
    timer.refresh()
    j.update(.12+.69*Math.min(1,n/o.count),'渲染网格 · '+n+' / '+o.count+' 帧')
 }))
 j.signal.addEventListener('abort',stop,{once:true})
 try{
   const results=await Promise.allSettled([...waits,pipeline(procs[0].stdout,procs[1].stdin),pipeline(procs[1].stdout,procs[2].stdin)])
   if(j.signal.aborted)throw abortError()
   if(reason)throw reason
   for(const r of results)if(r.status==='rejected')throw r.reason
   return path.join(dir,'surface.mkv')
 }finally{
   clearTimeout(timer);stop();j.signal.removeEventListener('abort',stop)
 }
}
export function sameDeform(a:Asset,o:Deform){
 if(a.offline||a.changed||!a.deform)return false
 const {report,...known}=a.deform
 const {report:unused,...requested}=o
 return isDeepStrictEqual(known,requested)
}
export class MeshConflict extends Error{
 constructor(readonly plan:Deform){super('这组位置造成翻折或控制点偏移。请增加间距或减小位移。'+meshReport(plan))}
}
export async function bakeMesh(project:string,source:Asset,o:Deform,j:Work,check:()=>Promise<void>,automatic:boolean|'fold'=false){
 j.check()
 const dir=path.join(path.dirname(project),'网格动画')
 await f.mkdir(dir,{recursive:true})
 const disk=await f.statfs(dir)
 const estimate=deformBytes(source,o)+128*1024**2
 assert(disk.bavail*disk.bsize>estimate,'网格动画空间不足，请缩短片段或至少预留 '+sizeLabel(estimate))
 const tmp=await makeTemp(dir)
 let dst:string|undefined,done=false
 try{
   const file=path.join(tmp,'pose.zxm')
   const report=await processTask<MeshCheck>({mode:'mesh',input:{o,w:source.w,h:source.h,file}},j.signal,v=>j.update(.01+.1*v,'检查姿势 · '+Math.round(o.count*v)+' / '+o.count+' 帧'))
   const plan={...o,report}
   if(automatic&&(automatic!=='fold'&&report.flipped||report.miss>1))throw new MeshConflict(plan)
   await check()
   const movie=await meshStream(tmp,source,o,j)
   await check()
   const final=await uniquePath(dir,path.parse(source.name).name.slice(0,44)+' · 网格动画','.mkv')
   await publish(movie,final);dst=final
   const asset=await probe(dst,j.signal)
   assert(asset.alpha&&asset.kind==='video'&&asset.w===source.w&&asset.h===source.h&&/^(?:rgba64le|gbrap16le)$/.test(asset.pixelFormat||''),'网格副本缺少原尺寸或 16 位透明通道')
   assert(asset.audio===(o.held==null&&source.audio),'网格副本原声校验失败')
   if(asset.audio&&source.streams?.length)assert(source.streams.length===asset.streams?.length&&source.streams.every((v,i)=>asset.streams?.[i]?.channels===v.channels),'内嵌音轨数量或声道布局发生变化，已保留原片')
   const {stdout}=await run(cfg.probe,['-v','error','-select_streams','V:0','-count_packets','-show_entries','stream=nb_read_packets','-of','csv=p=0',dst],{signal:j.signal})
   assert(+stdout.toString().trim()===o.count&&Math.abs(asset.duration-o.count/o.fps)<.006,'网格副本帧数或时长有误，已保留原片')
   asset.deform=plan
   const note=meshReport(plan)
   if(note)asset.notes=note
   await proxy(asset,n=>j.update(.83+.16*n,'准备透明预览 · '+Math.round(n*100)+'%'),j.signal)
   await check()
   done=true
   return asset
 }finally{
   if(dst&&!done)await f.unlink(dst).catch(log)
   await discardTemp(tmp)
 }
}
export function meshOp(c:{id:string;asset?:string},out:Asset,options:Deform,reset=false){
 return {op:'deform',id:c.id,before:c.asset,asset:out.id,reset,offset:reset?(out.kind==='image'?0:options.held??options.first):0}
}
export async function commitMesh(projects:Projects,media:Media,p:Project,x:MeshRequest,j:Job){
 assert(x.project===p.id&&x.revision===p.revision,'工程已变化，请重新打开网格动画')
 const s=active(p),hit=findClip(s,x.clip)
 assert(hit&&!hit.c.locked&&!hit.track.locked,'请选择未锁定的画面片段')
 const c=hit.c,{source,options,prior}=meshPlan(p,c,s.fps,x.reset?undefined:x.mesh)
 if(x.reset)assert(prior,'当前片段没有可撤下的网格变形')
 const epoch=projects.epoch
 const check=async()=>{
   j.check()
   assert(projects.p?.id===p.id&&epoch===projects.epoch&&projects.p.revision===p.revision,'剪辑已变化，未覆盖当前时间线')
   const copy={...source};await checkAssets([copy]);assert(!copy.changed&&!copy.offline,'请先重新连接原片')
 }
 await check()
 const known=x.reset?source:p.media.find(a=>sameDeform(a,options))
 if(known){const copy={...known};await checkAssets([copy]);assert(!copy.changed&&!copy.offline,'请先重新连接已有副本')}
 const a=known||await bakeMesh(projects.file,source,options,j,check)
 const title=x.reset?'撤下网格变形':'应用网格动画'
 try{
   const op=meshOp(c,a,options,!!x.reset)
   await projects.edit(known?[op]:[{op:'import',media:[a]},op],title,p.revision,'本机',true,p.id,()=>!j.signal.aborted)
 }catch(e){if(!known)await f.unlink(a.path).catch(log);throw e}
 void media.ensure([a])
 return {clip:c.id,message:title+' · '+(x.reset?'已恢复原片':a.notes||'已检查 '+options.count+' 帧，保留可编辑控制点')}
}
