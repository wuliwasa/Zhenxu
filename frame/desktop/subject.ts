import {needPack} from './model-packs'
import path from 'node:path'
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process'
import {type Project,assert,findClip,active,mediaBy} from '../core/model'
import {type PickResult,type Seed,seedTime,validSeed,subjectSize,type Treatment,validTreatment} from '../core/subject'
import {type PortraitOptions,portraitPlan,validPortraitOptions} from '../core/portrait'
import {cfg,children,ff,lines,abortError,log,shortHash} from './system'
import {sourceArgs} from './portrait'
import {imageEngine} from './pictures'
import {checkAssets} from './projects'

type Frame={w:number;h:number;key:string;raw:Buffer;url:string;stored?:string;effect?:string}
type Input={frame:Frame;seed:Seed;opts:PortraitOptions;treatment?:Treatment;warm:boolean}
type Item=Input&{resolve:(a:PickResult)=>void;reject:(error:Error)=>void}
/** Single-frame, single-purpose local process. Keep only one encoded image and
 * coalesce drag events so a superseded pointer move cannot block a new frame. */
class Session{
 private child?:ChildProcessWithoutNullStreams
 private stored=''
 private request?:Item
 private last?:Item
 private stopTimer?:NodeJS.Timeout
 private pending?:AbortController
 private plate?:Frame
 private owner=''
 private recent=0
 private pulse(){
   if(this.stopTimer)clearTimeout(this.stopTimer)
   this.stopTimer=setTimeout(()=>this.destroy(),120000)
   this.stopTimer.unref()
 }
 private start(){
   const p=this.child=spawn(path.join(cfg.speech,'python.exe'),['-I','-B','-X','utf8',path.join(cfg.speech,'subject.py'),'preview'],{cwd:cfg.speech,windowsHide:true,shell:false,stdio:['pipe','pipe','pipe']})
   children.add(p)
   let message=''
   const fail=(e:Error)=>{if(p===this.child)this.destroy(e)}
   p.on('error',fail);p.stdin.on('error',fail)
   p.stderr.on('data',d=>{message=(message+String(d)).slice(-900)})
   const read=lines(line=>{
     const item=this.request
     if(!item||p!==this.child)return
     try{
       const x=JSON.parse(line)
       if(x.error)throw Error(x.error)
       assert(item.warm?x.warm:typeof x.url==='string'&&Number.isFinite(x.coverage),'选区响应不完整')
       this.stored=item.frame.key
       if(!this.last&&item.frame.key===this.plate?.key)item.resolve(x)
       else item.reject(abortError())
     }catch(e){item.reject(e as Error)}
     this.request=undefined
     this.pump()
   })
   p.stdout.on('data',read)
   p.on('close',()=>{
     children.delete(p);read()
     fail(Error('物体识别已退出 '+message))
   })
 }
 private pump(){
   if(this.request||!this.last)return
   if(!this.child)this.start()
   const item=this.request=this.last;this.last=undefined
   this.pulse()
   const {frame,seed,opts,warm}=item
   const size=frame.key===this.stored?0:frame.raw.length
   const request={w:frame.w,h:frame.h,size,key:frame.key,seed,margin:opts.margin,feather:opts.feather,invert:opts.invert,smooth:opts.smooth,treatment:item.treatment,warm}
   const buffer=Buffer.from(JSON.stringify(request)+'\n')
   if(buffer.length>=3_900_000){this.destroy(Error('笔画数量过大，请减少笔画'));return}
   this.child!.stdin.write(buffer)
   if(size)this.child!.stdin.write(frame.raw)
 }
 destroy(e=abortError()){
   if(this.stopTimer)clearTimeout(this.stopTimer)
   const proc=this.child
   this.child=undefined;this.stored='';this.owner=''
   if(proc&&proc.exitCode==null&&!proc.killed)try{proc.kill()}catch(err){log('关闭物体识别进程',err)}
   this.request?.reject(e);this.last?.reject(e)
   this.request=this.last=undefined
   this.pending?.abort();this.pending=undefined;this.plate=undefined
   this.recent++
 }
 async source(p:Project,x:SubjectRequest){
   needPack('cutout')
   const {hit,source,options,at,quality}=inspectInput(p,x)
   const key=shortHash([p.id,p.revision,hit.c.asset,source.id,source.hash,at,quality].join('-'))
   const {w,h}=subjectSize(source,quality)
   const stored=mediaBy(p,hit.c.asset)
   const current=++this.recent
   this.pending?.abort()
   this.pulse()
   if(this.plate?.key===key)return this.plate
   const controller=this.pending=new AbortController()
   const {signal}=controller
   const a={...source};await checkAssets([a])
   assert(!a.changed&&!a.offline,'请先重连原片后再抠像')
   if(signal.aborted||current!==this.recent)throw abortError()
   // Start model preparation in parallel with the first source seek. This path
   // is only entered for a visible subject tool, never on application startup.
   if(!this.child)this.start()
   const {input,vf}=sourceArgs(a,{...options,count:1,first:at})
   const {stdout:raw}=await ff([...input,'-map','0:V:0','-frames:v','1','-an','-vf',[...vf,'scale='+w+':'+h+':flags=bicubic','format=rgb24'].join(','),'-threads','2','-pix_fmt','rgb24','-f','rawvideo','pipe:1'],{nice:true,signal,timeout:45000,max:w*h*3+50})
   assert(raw.length===w*h*3,'没有取到对应画面')
   const url='data:image/jpeg;base64,'+(await imageEngine()(raw,{raw:{width:w,height:h,channels:3}}).jpeg({quality:94,chromaSubsampling:'4:4:4'}).toBuffer()).toString('base64')
   let mask:string|undefined,effect:string|undefined
   if(stored?.portrait?.subject&&!stored.offline&&!stored.changed){
      const t=Math.max(0,at-stored.portrait.first)
      const pair=sourceArgs(stored,{...options,first:t,count:1})
      try{
        const dual=stored.portrait.matte
        const out=await ff([...pair.input,'-map',dual?'0:V:1':'0:V:0','-frames:v','1','-an','-vf',[...pair.vf,...(dual?[]:['format=rgba','alphaextract']),'scale='+w+':'+h,'format=gray'].join(','),'-threads','1','-f','image2pipe','-vcodec','png','pipe:1'],{signal,timeout:30000,nice:true})
        if(out.stdout.length)mask='data:image/png;base64,'+out.stdout.toString('base64')
        if(stored.portrait.subject.treatment&&stored.portrait.subject.treatment.op!=='isolate'){
          const pic=await ff([...pair.input,'-map','0:V:0','-frames:v','1','-an','-vf',[...pair.vf,'scale='+w+':'+h,'format=rgba'].join(','),'-threads','2','-f','image2pipe','-vcodec','png','pipe:1'],{signal,timeout:30000,nice:true,max:w*h*6+64000})
          if(pic.stdout.length)effect='data:image/png;base64,'+pic.stdout.toString('base64')
        }
      }catch(e){if(!signal.aborted)log('读取旧遮罩',e)}
   }
   if(current!==this.recent||signal.aborted)throw abortError()
   this.owner=p.id+'/'+p.revision+'/'+hit.c.id+'/'+x.f+'/'+x.opts.quality
   return this.plate={key,w,h,raw,url,stored:mask,effect}
 }
 async predict(p:Project,x:SubjectRequest){
   const {at}=inspectInput(p,x)
   assert(x.seed&&validSeed(x.seed)&&Math.abs(x.seed.time-at)<.00001,'请检查当前帧的点、选框与笔画')
   const key=p.id+'/'+p.revision+'/'+x.clip+'/'+x.f+'/'+x.opts.quality
   const frame=this.plate&&this.plate.key===x.key&&this.owner===key?this.plate:await this.source(p,x)
   if(frame.key!==x.key)throw abortError()
   return await new Promise<PickResult>((resolve,reject)=>{
     this.last?.reject(abortError())
     this.last={resolve,reject,frame,seed:x.seed!,opts:x.opts,treatment:x.treatment,warm:!!x.warm}
     this.pump()
   })
 }
}
export type SubjectRequest={project:string;revision:number;clip:string;opts:PortraitOptions;f:number;seed?:Seed;key?:string;treatment?:Treatment;warm?:boolean}
function inspectInput(p:Project,x:SubjectRequest){
 assert(p.id===x.project&&p.revision===x.revision,'工程已改变，请重新选择片段')
 assert(validPortraitOptions(x.opts)&&!x.opts.subject&&(x.treatment==null||validTreatment(x.treatment)),'未识别的画质和边缘参数')
 const s=active(p),hit=findClip(s,x.clip)
 assert(hit&&!hit.c.locked&&!hit.track.locked,'请选择未锁定片段')
 const {source,options}=portraitPlan(p,hit.c,s.fps,x.opts)
 assert(Number.isInteger(x.f)&&x.f>=0&&x.f<options.count,'预览时间超出范围')
 return {hit,s,source,options,at:seedTime(options,x.f),quality:x.opts.quality}
}
const pipe=new Session()
export const stopSubject=()=>{pipe.destroy();stopTrial()}
export const subjectPick=(p:Project,x:SubjectRequest)=>pipe.predict(p,x)
export async function subjectFrame(p:Project,x:SubjectRequest){
 const {key,w,h,url,stored,effect}=await pipe.source(p,x)
 return {key,w,h,url,stored,effect}
}

import {promises as fs} from 'node:fs'
import {type TrackingTrial,trialSection,selectionBytes} from '../core/subject'
import {makeTemp,discardTemp} from './system'
import {planAt,renderEffect,infer} from './portrait'
let currentTrial:AbortController|undefined
let progress={fraction:0,label:''}
export function stopTrial(){currentTrial?.abort();currentTrial=undefined}
export const trialProgress=()=>progress
export async function trackingTrial(p:Project,x:{project:string;revision:number;clip:string;f:number;options:PortraitOptions}):Promise<TrackingTrial>{
 assert(p.id===x.project&&p.revision===x.revision,'工程已改变，请重新选择片段')
 const {source:a,options}=planAt(p,x)
 assert(options.count>1&&Number.isInteger(x.f)&&x.f>=0&&x.f<options.count,'预览时间超出片段范围')
 const {plan,offset}=trialSection(options,x.f)
 stopTrial()
 const c=currentTrial=new AbortController()
 const {signal}=c
 const check=()=>{if(signal.aborted)throw abortError()}
 const update=(fraction:number,label='')=>{if(currentTrial===c)progress={fraction,label}}
 update(0,'准备试跟踪')
 const tmp=await makeTemp()
 try{
   const ratio=Math.min(1,672/Math.max(a.w,a.h)),w=Math.max(1,Math.round(a.w*ratio)),h=Math.max(1,Math.round(a.h*ratio))
   const source={...a}
   await checkAssets([source])
   assert(!source.changed&&!source.offline,'原片不可用，请先重连')
   const disk=await fs.statfs(tmp)
   assert(disk.bavail*disk.bsize>selectionBytes({...a,w,h},plan)+80*1024**2,'试跟踪的临时空间不足，请先清理缓存')
   const j={signal,update,check}
   const stats=await infer(tmp,a,plan,j)
   check()
   const t=plan.subject?.treatment
   const effect=t&&t.op!=='isolate'?await renderEffect(tmp,a,plan,j,stats,t,{w,h}):undefined
   check()
   update(.84,'准备逐帧校对')
   const {input,vf}=sourceArgs(a,plan)
   const jpg=(select:string,name:string,filters:string[])=>['-map',select,'-an','-vf',filters.join(','),'-frames:v',String(plan.count),'-fps_mode','passthrough','-c:v','mjpeg','-q:v','3','-threads','2','-start_number','0',name+'-%d.jpg']
   await ff([...input,'-i','mask.nut',...(effect?['-i',effect.file]:[]),
     ...jpg('0:V:0','frame',[...vf,'scale='+w+':'+h+':flags=bicubic','format=yuvj444p']),
     '-map','1:v:0','-an','-vf','scale='+w+':'+h+':flags=bicubic,format=gray','-frames:v',String(plan.count),'-fps_mode','passthrough','-c:v','png','-compression_level','2','-threads','2','-start_number','0','mask-%d.png',
     ...(effect?jpg('2:V:0','applied',['format=yuvj444p']):[])
    ],{signal,cwd:tmp,nice:true,timeout:80000})
   const frames:TrackingTrial['frames']=[]
   let bytes=0
   async function read(name:string,idx:number,isPng=false){
     const b=await fs.readFile(path.join(tmp,name+'-'+idx+(isPng?'.png':'.jpg')))
     bytes+=b.length
     assert(bytes<50*1024**2,'预览数据较大，请使用快速分析尺寸')
     return 'data:image/'+(isPng?'png':'jpeg')+';base64,'+b.toString('base64')
   }
   for(let i=0;i<plan.count;i++){
     check()
     frames.push({url:await read('frame',i),stored:await read('mask',i,true),effect:effect?await read('applied',i):undefined})
     if(i%10===0)update(.9+.099*i/plan.count,'读取试跟踪')
   }
   check()
   update(1,'试跟踪完成')
   const weak=(stats.weak||[]).map(r=>({...r,f:r.f+offset,end:r.end+offset}))
   return {first:offset,count:plan.count,frames,reference:stats.reference,weak,recovered:plan.subject?.anchors.filter(k=>k.automatic).map(k=>offset+Math.round((k.time-plan.first)*plan.fps))}
 }finally{
   if(currentTrial===c)currentTrial=undefined
   await discardTemp(tmp)
 }
}
