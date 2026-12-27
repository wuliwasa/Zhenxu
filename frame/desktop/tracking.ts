
import {frameBias} from '../core/pts'
import path from 'node:path'
import {Worker} from 'node:worker_threads'
import {type Project,type Clip,active,findClip,mediaBy,assert,clamp,frameAt} from '../core/model'
import {type Region,type AnalysisPath,type Sample} from '../core/trackpoint'
import {cfg,ff,log,abortError,exists} from './system'
import {inputArgs,mediaFile,extractJPEG,ingestColor} from './media'
import {Job} from './jobs'
import {checkAssets} from './projects'
export function processTask<T>(data:Record<string,any>,signal?:AbortSignal,progress?:(v:number)=>void){
 return new Promise<T>((resolve,reject)=>{
   if(signal?.aborted){reject(abortError());return}
   const worker=new Worker(path.join(__dirname,data.mode==='psd'?'psd-worker.js':'worker.js'),{workerData:data,transferList:data.bytes?[data.bytes]:[]})
   let done=false
   const finish=()=>{if(!done){done=true;signal?.removeEventListener('abort',abort);void worker.terminate().catch(log)}}
   const abort=()=>{finish();reject(abortError())}
   signal?.addEventListener('abort',abort,{once:true})
   worker.on('message',m=>{
     if(done)return
     if(m.v!==undefined){progress?.(m.v);return}
     finish()
     if(m.error)reject(Error(m.error));else resolve(m.result)
   })
   worker.once('error',e=>{finish();reject(e)})
   worker.once('exit',code=>{if(!done){finish();reject(Error('计算进程已停止 '+code))}})
 })
}
export async function trackPoster(p:Project,id:string,at:number,signal?:AbortSignal){
 const s=active(p),c=findClip(s,id)?.c,a=mediaBy(p,c?.asset)
 if(!a||!c||a.kind==='audio'||c.type!=='video'||a.offline||a.changed)throw Error('请选择可用的视频片段')
 assert(Number.isInteger(at)&&at>=0&&at<c.len,'请在片段内取帧')
 return 'data:image/jpeg;base64,'+(await extractJPEG(a,frameAt(c,c.start+at,s.fps),1280,800,signal)).toString('base64')
}
export async function analyzePath(p:Project,id:string,ref:number,box:Region,hz:number,job:Job){
 const s=active(p),hit=findClip(s,id),c=hit?.c,a=mediaBy(p,c?.asset)
 if(!c||!a||a.kind!=='video'||c.type!=='video'||c.freeze||c.len<2)throw Error('请选择含有运动的视频镜头')
 assert([box.x,box.y,box.w,box.h].every(v=>Number.isFinite(v)&&v>=0&&v<=1)&&box.w>.01&&box.h>.01,'请先在画面中框选目标')
 const checked={...a};await checkAssets([checked]);assert(!checked.offline&&!checked.changed,'原片不在原来的位置，请重连')
 const anchor=clamp(Math.round(ref),0,c.len-1)
 const scale=Math.min(368/Math.max(a.w,a.h),1)
 const w=clamp(Math.round(a.w*scale/2)*2,64,368),h=clamp(Math.round(a.h*scale/2)*2,64,368)
 const maxSteps=Math.min(920,Math.floor((115*1024**2)/(w*h)))
 const step=Math.max(1,Math.round(s.fps/clamp(hz,2,60)),Math.ceil(c.len/maxSteps))
 const first=anchor%step
 const frames:number[]=[]
 for(let f=first;f<c.len;f+=step)frames.push(f)
 assert(frames.length>=2,'片段太短，请提高采样率')
 const expected=w*h*frames.length
 const bytes=new ArrayBuffer(expected),out=new Uint8Array(bytes)
 let cursor=0
 const from=c.offset+first*c.speed/s.fps
 const seek=Math.floor(Math.max(0,from-.25)*4)/4
 const src=await exists(mediaFile(a,'proxy'))?mediaFile(a,'proxy'):a.path
 const fps=s.fps/(step*c.speed)
 const vf=['settb=1/1000000','setpts=PTS-'+Math.round((from-seek)*1e6)+'-'+frameBias(a),'fps='+fps.toFixed(8)+':round=up:start_time=0','tpad=stop_mode=clone:stop_duration='+Math.max(1,step*c.speed/s.fps*2).toFixed(6),...ingestColor(a,src===a.path),'scale='+w+':'+h+':flags=bilinear','format=gray']
 job.update(.01,'读取跟踪画面')
 await ff([...(seek>0?['-ss',seek.toFixed(6)]:[]),...inputArgs(src),'-an','-map','0:V:0','-vf',vf.join(','),'-frames:v',String(frames.length),'-c:v','rawvideo','-threads','1','-f','rawvideo','pipe:1'],{signal:job.signal,nice:true,chunk:data=>{
   if(cursor+data.length>out.length)throw Error('跟踪帧数异常')
   out.set(data,cursor);cursor+=data.length
   job.update(.04+.45*cursor/expected,'解码跟踪帧 · '+Math.floor(cursor/(w*h))+' / '+frames.length)
 }})
 assert(expected===cursor,'原片时长不足，无法跟踪完整镜头。请检查素材或缩短片段。')
 job.check()
 job.say('在本机双向跟踪选区')
 const points=await processTask<Sample[]>({mode:'track',bytes,w,h,frames,anchor,region:box},job.signal,v=>job.update(.5+v*.49,'跟踪运动 · '+Math.round(v*frames.length)+' / '+frames.length))
 job.check()
 const missed=points.filter(q=>q.confidence<.6).length
 const path:AnalysisPath={source:id,sequence:s.id,revision:p.revision,anchor,step,points,box,missed,width:w,height:h}
 return {path,message:'已分析 '+points.length+' 个采样位置'+(missed?'，'+missed+' 个位置请复核':'')}
}

import {type Quad,validPins} from '../core/pin'
import type {TrackedPlane} from '../core/plane-flow'
import {trackingReference,bakePlane} from '../core/plane'
import {end} from '../core/model'
import {makeClip} from '../core/model'
import {surface} from '../core/layers'
/** Track the selected original and return screen-space corners without ever
 * inserting or altering a timeline layer. */
export async function cameraTrack(p:Project,id:string,local:number,q:Quad,job:Job,s:Sequence=active(p)){
 const bg=findClip(s,id),b=mediaBy(p,bg?.c.asset)
 assert(bg&&b&&bg.c.type==='video'&&b.kind==='video'&&!bg.c.freeze&&!bg.c.hidden&&!bg.track.hidden,'请显示目标视频，选择动态镜头。')
 const back=bg.c
 assert(!back.steady&&(!back.rig||back.rig.off)&&back.len<=18000&&back.len>=2,'请先关闭运镜和稳像，选择 2 到 18000 帧的镜头。')
 const anchor=back.start+local
 assert(Number.isInteger(local)&&local>=0&&local<back.len&&validPins([{f:0,q}],1),'请核对跟踪帧和目标的四角。')
 const checked={...b};await checkAssets([checked]);assert(!checked.offline&&!checked.changed,'视频原片不可用，请重连。')
 const a=surface(s.w,s.h),front=makeClip(a,back.start,s.fps,{len:back.len,fit:'stretch'})
 const quad=trackingReference(s,front,a,back,b,anchor,q)
 const {samples,step}=await trackSurface(s,back,b,back.start,end(back),anchor,quad,job)
 const plane=bakePlane(s,front,a,back,b,samples,anchor,p.revision,step)
 plane.target=back.id
 return {plane,message:'平面跟踪完成 · '+plane.keys.length+' 个标记'+(plane.missed.length?'，请查看 '+plane.missed.length+' 处定位':'')}
}
export async function analyzePlane(p:Project,id:string,background:string,local:number,q:Quad,job:Job){
 const s=active(p),fg=findClip(s,id),bg=findClip(s,background),a=mediaBy(p,fg?.c.asset),b=mediaBy(p,bg?.c.asset)
 assert(fg&&bg&&a&&b&&fg.c.type==='video'&&bg.c.type==='video'&&b.kind==='video'&&!bg.c.freeze&&fg.c!==bg.c,'请选择与上层画面重合的动态背景')
 assert(!fg.c.locked&&!fg.track.locked&&s.tracks.indexOf(fg.track)<s.tracks.indexOf(bg.track),'请解锁上层画面，并把背景轨放在其下方')
 const front=fg.c,back=bg.c
 const lo=Math.max(front.start,back.start),hi=Math.min(end(front),end(back)),anchor=local+front.start
 assert(Number.isInteger(local)&&anchor>=lo&&anchor<hi&&hi-lo>=2&&validPins([{f:0,q}],1),'请选择两层画面重合的帧，摆好四个角点')
 const checked={...b};await checkAssets([checked]);assert(!checked.offline&&!checked.changed,'背景原片不可用，请重连')
 const quad=trackingReference(s,front,a,back,b,anchor,q)
 const {samples,step}=await trackSurface(s,back,b,lo,hi,anchor,quad,job)
 const plane=bakePlane(s,front,a,back,b,samples,anchor,p.revision,step)
 return {plane,message:'分析完成 · '+plane.keys.length+' 个透视关键帧'+(plane.missed.length?'，'+plane.missed.length+' 个采样位置建议复核':'')}
}
import type {Sequence,Asset} from '../core/model'
import {type Roto,contour,validRoto} from '../core/roto'
import {localContour,contourBounds,type OutlineSeed,buildOutlineTrack} from '../core/outline-flow'
export async function analyzeRoto(p:Project,s:Sequence,id:string,local:number,m:Roto,side:string,flex:boolean,job:Job){
 const row=findClip(s,id),a=mediaBy(p,row?.c.asset),c=row?.c
 assert(c&&row&&a&&c.type==='video'&&a.kind==='video'&&!c.freeze&&!row.track.locked&&!c.locked,'请选择未锁定的视频片段')
 assert(validRoto([m],c.len)&&Number.isInteger(local)&&local>=0&&local<c.len,'蒙版或跟踪参考帧无效')
 const entry={...a}
 await checkAssets([entry]);assert(!entry.changed&&!entry.offline,'原始素材已变化，请重连')
 const nodes=localContour(c,contour(m.keys,local)),quad=contourBounds(nodes)
 const anchor=c.start+local,lo=side==='after'?anchor:c.start,hi=side==='before'?anchor+1:end(c)
 assert(hi-lo>=2,'跟踪范围至少要包含两帧')
 const {samples,step}=await trackSurface(s,c,a,lo,hi,anchor,quad,job,{nodes,flex})
 const outline=buildOutlineTrack(c,samples,local,step,a.w,a.h,flex,lo-c.start,hi-c.start)
 return {outline,message:'跟踪完成 · '+outline.keys.length+' 个轮廓关键帧'+(outline.warnings.length?'，'+outline.warnings.length+' 个位置需复核':'')}
}
async function trackSurface(s:Sequence,back:Clip,b:Asset,lo:number,hi:number,anchor:number,quad:Quad,job:Job,shape?:OutlineSeed){
 const scale=Math.min(608/Math.max(b.w,b.h),1)
 const w=clamp(Math.round(b.w*scale/2)*2,64,608),h=clamp(Math.round(b.h*scale/2)*2,64,608)
 const limit=Math.min(900,Math.floor(158*1024**2/(w*h)))
 const step=Math.max(1,Math.ceil((hi-lo)/limit))
 const first=lo+(anchor-lo)%step
 const frames:number[]=[]
 for(let i=first;i<hi;i+=step)frames.push(i)
 const n=w*h*frames.length,data=new ArrayBuffer(n),bytes=new Uint8Array(data)
 const from=frameAt(back,first,s.fps),seek=Math.floor(Math.max(0,from-.25)*4)/4
 const rate=s.fps/(step*back.speed)
 const vf=['settb=1/1000000','setpts=PTS-'+Math.round((from-seek)*1e6)+'-'+(frameBias(b)),'fps='+rate.toFixed(8)+':round=up:start_time=0','tpad=stop_mode=clone:stop_duration='+Math.max(.4,step*back.speed/s.fps).toFixed(6),...ingestColor(b),'scale='+w+':'+h+':flags=bicubic','format=gray']
 let cursor=0
 job.say(shape?'从原片读取蒙版内的纹理':'在本机解码背景原片')
 await ff([...(seek>0?['-ss',seek.toFixed(6)]:[]),...inputArgs(b.path),'-an','-map','0:V:0','-vf',vf.join(','),'-frames:v',String(frames.length),'-c:v','rawvideo','-threads','1','-f','rawvideo','pipe:1'],{signal:job.signal,nice:true,chunk:buf=>{
   assert(cursor+buf.length<=n,'平面跟踪解码帧数异常');bytes.set(buf,cursor);cursor+=buf.length
   job.update(.03+.24*cursor/n,(shape?'读取轮廓画面 · ':'读取背景画面 · ')+Math.floor(cursor/(w*h))+' / '+frames.length)
 }})
 job.check()
 assert(cursor===n,'背景镜头画面不足，请重连或缩短范围')
 const samples=await processTask<TrackedPlane[]>({mode:'plane',w,h,frames,anchor,quad,shape,bytes:data},job.signal,v=>job.update(.27+.71*v,(shape?'跟踪蒙版轮廓 · ':'双向跟踪平面 · ')+Math.round(v*frames.length)+' / '+frames.length))
 job.check()
 return {samples,step}
}
