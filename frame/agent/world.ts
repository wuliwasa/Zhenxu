
import {promises as f} from 'node:fs'
import {type Project,type Clip,type Asset,type Sequence,assert,mediaBy,makeClip,track,tc,lengthOf,end} from '../core/model'
import type {World,Resources} from '../core/world'
import {composeScene,gradeScene,reframeScene,type SceneRequest} from './world-command'
import {plateReel,type PlateReel} from '../core/plate-clips'
import {plateInputs,checkScreenGrants} from './plate-command'
import {registerSource} from './registration-command'
import {register} from './registration'
import {reviewRounds} from './review-guard'
import type {Goal} from './intents'
import {moments} from './art'
import {identify} from './scopes'
import {buildWorld} from '../desktop/world'
import {readWorld} from '../desktop/world-data'
import {log} from '../desktop/system'
import type {Projects} from '../desktop/projects'
import type {Job} from '../desktop/jobs'
import type {TimeStaging} from './retime'

type Unit={at:number;len:number;clip?:Clip;old?:Asset;reel?:PlateReel;reference?:Clip}
function scope(p:Project,s:Sequence,goal:Goal,cmd:SceneRequest,selected?:Set<string>):Unit[]{
 const asked=cmd.frames??(cmd.duration?Math.round(cmd.duration*s.fps):undefined)
 if(cmd.registration){
   const {c}=registerSource(p,s,goal,selected||new Set(),cmd.registration)
   return [{at:c.start,len:c.len,reference:c}]
 }
 if(cmd.reel){
    const reel=plateReel(p,s,selected||new Set())
    assert(!asked||asked===reel.len,'按片段时间创建画屏会沿用选择范围，不能同时改变总时长。')
    return [{at:reel.at,len:reel.len,reel}]
 }
 if(cmd.revise){
    const list=s.tracks.flatMap(t=>t.clips.flatMap(c=>{
       const old=mediaBy(p,c.asset)
       return old?.world?[{t,c,old}]:[]
    }))
    const current=goal.frame??0
    const rank=cmd.words.match(/第(\d+)(?:个|段|条)?(?:立体|三维|3d)/i)
    const at=list.filter(o=>o.c.start<=current&&end(o.c)>current)
    const choices=rank?[list[+rank[1]-1]].filter(Boolean):selected?.size?list.filter(o=>selected.has(o.c.id)):at.length?at:list
    assert(choices.length===1,'请只选中一个要修改的三维片段，或者指明第几个三维片段。')
    const {t,c,old}=choices[0]
    const d=old.world!.world
    assert(!t.locked&&!c.locked&&!old.changed&&!old.offline,'该三维片段锁定、已变动或离线。')
    assert(!goal.ids?.length||goal.ids.includes(old.id),'请授权修改对应的三维素材。')
    assert(!asked||Math.abs(asked-Math.round(d.frames*s.fps/d.fps))<=1,'修改三维参数时保留原时长。需要重排时间，请另加三维合成。')
    return [{at:c.start,len:c.len,clip:c,old}]
 }
 const n=lengthOf(s)
 if(!n){
    assert(!/(?:选中|第\d+镜|这段画面|最后一镜|最后1镜)/.test(cmd.words),'空时间线没有可供叠加的镜头')
    const len=asked??Math.max(1,Math.round((goal.target||3)*s.fps))
    return [{at:0,len}]
 }
 const target=identify(cmd.words,s.fps,true)?.target
 const text=cmd.words
 return moments(p,s,{text,kinds:[],target},goal,selected).map(a=>({at:a.start,len:a.len}))
}
export async function addScene(p:Project,seqs:Sequence[],goal:Goal,request:SceneRequest,repo:Projects,work:TimeStaging,job:Job,notes:string[],selected?:Set<string>){
 const checkEpoch=repo.epoch,file=repo.file
 const check=()=>{
    job.check()
    assert(repo.epoch===checkEpoch&&repo.p?.id===p.id,'三维工作期间切换了工程，未覆盖当前版本。')
 }
 const inputs=request.reel||request.gallery==null?[]:plateInputs(p.media,goal.ids,request.words)
 const list=seqs.map(s=>({s,units:scope(p,s,goal,request,selected)}))
 const total=list.reduce((count,e)=>count+e.units.reduce((n,item)=>n+(item.old?.world?.world.frames||item.len),0),0)
 const limit=reviewRounds(goal)
 assert(total>0&&total<=36000,'请分段处理，每次三维任务合计最多 36000 帧。')
 const added=new Set<string>()
 let done=0
 const ready=new Map<string,Asset>()
 for(const {s,units} of list){
    const layer=track('video','三维合成')
    for(const {at,len,clip,old,reel,reference} of units){
       await job.checkpoint()
       check()
       if(old)work.dependencies.add(old.id)
       const key=[s.w,s.h,s.fps,len,old?.id,reference?.id].join('-')
       let asset=ready.get(key)
       const size=old?.world?.world.frames||len
       if(!asset){
          if(reference?.asset)work.dependencies.add(reference.asset)
          const matched=reference&&request.registration?await register(p,s,reference,request.registration,request.phrase,job,notes,limit):undefined
          check()
          let world=composeScene(request,s.w,s.h,s.fps,len,matched??old?.world?.world,reel?reel.items.map(v=>v.a):inputs,reel)
          if(matched){world.camera=matched.camera;world.transparent=true}
          const linked=checkScreenGrants(world,goal.ids,!!goal.externalRequest)
          for(const id of linked)work.dependencies.add(id)
          if(linked.length)notes.push('画屏引用 '+linked.length+' 份素材，只投放影像，原声由时间线单独处理。')
          const files:Resources=old?await readWorld(old):new Map()
          for(let i=0;i<=limit;i++){
             job.say((i?'返工 '+i+' · ':'')+'三维合成 · '+world.name+' · '+world.frames+' 帧')
             const made=await buildWorld(file,world,files,job.signal,n=>job.update(.45+.20*(done+size*(i+n/world.frames)/(limit+1))/total,'绘制三维场景 · '+n+' / '+world.frames+' 帧'),check,p)
             let accepted=false
             try{
               const report=gradeScene(world,made.result,request)
               const summary='三维复检'+(i?' · 返工 '+i:'')+' · '+report.summary
               job.say(summary);notes.push(summary)
               if(report.fix&&i<limit){
                  world=reframeScene(made.asset.world!.world,report,i)
                  if(matched)world.camera=matched.camera
                  notes.push(report.low?'调整反射和曝光，重新检查文字亮度。':'调整主体占比，重绘后重新抽查画边。')
                  continue
               }
               assert(!report.blank,'三维主体在样帧中均不可见，未提交空白成片。请检查机位、透明度和灯光。')
               if(report.fix)notes.push('已保留最后一版三维合成，仍有疑点，请逐帧验收。')
               asset=made.asset
               accepted=true;work.added.push(asset);p.media.push(asset);ready.set(key,asset)
               break
             }finally{if(!accepted)await f.unlink(made.asset.path).catch(log)}
          }
       }
       assert(asset,'三维合成没有生成可用版本。')
       done+=size
       if(clip){
          clip.asset=asset.id;clip.name=asset.name;added.add(clip.id)
       }else{
          const c=makeClip(asset,at,s.fps,{len,muted:true,fit:'stretch'})
          layer.name='三维 · '+asset.name.slice(0,52)
          layer.clips.push(c);added.add(c.id)
       }
       notes.push(s.name+' · '+tc(at,s.fps)+' 到 '+tc(at+len,s.fps)+' · '+asset.name+'，保留可编辑的材质、相机和灯光。')
    }
    if(layer.clips.length){
       assert(s.tracks.length<128,'时间线轨道已满，未覆盖其他画面。')
       const at=s.tracks.findIndex(t=>t.type!=='text')
       s.tracks.splice(at<0?s.tracks.length:at,0,layer)
    }
 }
 return added
}
