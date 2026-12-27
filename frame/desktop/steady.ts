import {frameBias} from '../core/pts'
import path from 'node:path'
import {promises as fs} from 'node:fs'
import {assert,active,findClip,mediaBy,clamp,fpsRate,type Clip,type Asset,type Project,type Sequence} from '../core/model'
import {maxTrackFrames,validTrack,type CameraTrack,type MotionSample} from '../core/steady'
import {framePipe} from './frame-pipe'
import {cfg,atomic,mediaDir,shortHash} from './system'
import {inputArgs,ingestColor} from './media'
import {checkAssets} from './projects'
import {Job} from './jobs'
export function steadyKey(a:Asset,c:Clip,fps:number,bg:boolean){
 return shortHash(JSON.stringify(['steady-3',a.hash,c.offset,c.len,c.speed,fps,bg]))
}
const fileFor=(a:Asset,key:string)=>path.join(mediaDir(a.hash),'camera-'+key+'.json')
export async function previous(a:Asset,key:string){
 assert(/^[\da-f]{24}$/.test(key),'稳像编号无效。')
 const file=fileFor(a,key)
 try{
   const stats=await fs.stat(file)
   if(stats.size>8*1024**2)return
   const data=JSON.parse(await fs.readFile(file,'utf-8'))
   if(validTrack(data,a.sample||a.hash))return data as CameraTrack
 }catch{}
}
type Reporter=Pick<Job,'signal'|'check'|'update'>
export async function traceCamera(a:Asset,c:Clip,fps:number,bg:boolean,j:Reporter){
 j.check()
 assert(c.type==='video'&&a.kind==='video'&&!c.freeze&&c.len>=3,'稳像需要至少 3 帧的动态视频。')
 assert(!a.offline&&!a.changed,'请先重连原片。')
 const key=steadyKey(a,c,fps,bg)
 const old=await previous(a,key)
 if(old)return {key,path:old}
 const step=Math.max(1,Math.ceil(Math.min(fps,a.fps*c.speed||fps)/60),Math.ceil(c.len/maxTrackFrames)),count=Math.ceil(c.len/step)
 assert(step/fps<=1/3&&count>=2,'镜头时间过长，请先切成较短的连续镜头。')
 const edge=Math.min(1,704/Math.max(a.w,a.h))
 const w=Math.max(24,Math.round(a.w*edge/2)*2),h=Math.max(24,Math.round(a.h*edge/2)*2)
 const rate=fps/(c.speed*step)
 const at=c.offset,seek=Math.floor(Math.max(0,at-.3)*4)/4,pre=at-seek
 const head=['-hide_banner','-nostdin','-v','error','-nostats']
 const seconds=count/rate
 const input=[...(seek?['-ss',seek.toFixed(7)]:[]),'-t',(seconds+pre+.35).toFixed(7),...inputArgs(a.path,a)]
 const bias=frameBias(a)
 const vf=['settb=AVTB','setpts=PTS-'+(Math.round(pre*1000000)+bias),'fps='+rate.toFixed(8)+':round=up:start_time=0','tpad=stop_mode=clone:stop_duration='+Math.max(.32,seconds).toFixed(7),'trim=end_frame='+count,...ingestColor(a),`scale=${w}:${h}:flags=bicubic`,'format=gray'].join(',')
 const decoder=[...head,...input,'-map','0:V:0','-an','-vf',vf,'-threads','2','-pix_fmt','gray','-fps_mode','passthrough','-f','rawvideo','pipe:1']
 const worker=['-I','-B','-X','utf8',path.join(cfg.speech,'steady.py'),JSON.stringify({w,h,count,background:bg})]
 const rows:MotionSample[]=[]
 j.update(.01,'测量镜头运动 · '+a.name)
 await framePipe<{samples:MotionSample[];end:number}>(cfg.speech,[
   {bin:cfg.ff,args:decoder,name:'读取视频'},
   {bin:path.join(cfg.speech,'python.exe'),args:worker,name:'分析镜头运动'}
 ],1,j.signal,({samples,end})=>{
   assert(samples.length<=25&&end<=count&&end===rows.length+samples.length,'运动分析数据异常。')
   rows.push(...samples)
   j.update(.02+.96*end/count,'运动估计 · '+end+' / '+count+' 帧')
 })
 j.check()
 const track:CameraTrack={hash:a.sample||a.hash,first:c.offset,rate,aspect:a.w/a.h,rows,background:bg}
 assert(rows.length===count&&validTrack(track,a.sample||a.hash),'分析帧与片段无法对应，请检查原片。')
 await atomic(fileFor(a,key),JSON.stringify(track))
 return {key,path:track}
}
export async function analyzeSteady(p:Project,id:string,bg:boolean,j:Job){
 const s=active(p),c=findClip(s,id)?.c,a=mediaBy(p,c?.asset)
 assert(a&&c,'画面片段已移除。')
 const item={...a}
 await checkAssets([item])
 const out=await traceCamera(item,c,s.fps,bg,j)
 return {message:'已分析 '+out.path.rows.length+' 帧',key:out.key}
}
