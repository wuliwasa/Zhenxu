import {assert,mediaBy,type Project,type Clip,type Sequence} from '../core/model'
import type {Effect} from '../core/looks'
import {faceIntent} from '../core/face-intent'
import {instructions} from './intents'
import {facePaths} from '../desktop/facepaths'
import {Job} from '../desktop/jobs'
import {Sight} from '../desktop/sight'
export async function maskFaces(p:Project,s:Sequence,clips:Clip[],prompt:string,notes:string[],job=new Job('face','人脸区域',()=>{})){
 const spec=faceIntent(instructions(prompt))
 if(!spec)return false
 assert(!spec.specific,'局部处理按每段活动范围跟踪。仅需其中一人时，请打开「局部特效」选取所需轨迹。')
 const eligible=clips.filter(c=>!c.locked&&!c.hidden&&c.type==='video'&&c.asset&&!c.adjustment)
 assert(eligible.length,'请选择可见且未锁定的画面片段')
 let areas=0,missed=0,frames=0
 const detector=new Sight(job)
 try{
  for(const [i,c] of eligible.entries()){
    await job.checkpoint()
    const src=mediaBy(p,c.asset)
    if(!src)continue
    const fx=c.effects??[]
    const next:Effect[]=fx.filter(e=>!e.regions?.areas.some(a=>a.method==='face'))
    if(spec.remove){areas+=fx.length-next.length;c.effects=next;continue}
    assert(next.length<12,c.name+' 的效果列表已满，请先移除一个效果')
    const show='本机逐帧检测人脸 '+(i+1)+' / '+eligible.length
    job.say(show)
    const result=await facePaths(s,c,src,job,0,detector,x=>job.update(job.state.progress,show+' · '+Math.round(x*100)+'%'))
    frames+=result.frames
    if(!result.regions.areas.length){missed++;continue}
    areas+=result.regions.areas.length
    next.push({kind:spec.kind,amount:spec.amount,regions:result.regions})
    c.effects=next
  }
 }finally{detector.close()}
 assert(areas>0,spec.remove?'选区内没有可以移除的自动人脸区域':'未检测到可用的人脸区域。请在局部特效中手动框选并跟踪。')
 notes.push(spec.remove?'移除 '+areas+' 项自动人脸效果。':'已在本机检测 '+frames+' 帧，添加 '+areas+' 段人脸区域。'+(missed?missed+' 个片段未检出人脸。':'')+'请在局部特效中复核，尤其是小目标、遮挡和侧脸。')
 return true
}
