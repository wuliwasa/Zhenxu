import {type Clip,type Asset,type Sequence,type Project,active,assert,mediaBy,audition,mainTrack,sequence,lengthOf,makeClip,end} from '../core/model'
import {scenePoints,sceneOperations,scenePolicy,scenesRequest} from '../core/scenes'
import {apply,type Op} from '../core/edit'
import {Job} from '../desktop/jobs'
import {detectScenes} from '../desktop/scenes'
import {instructions,cleanPrompt,type Goal} from './intents'

export function pureScenePass(text:string){
 const x=instructions(text)
 return scenesRequest.test(x)&&!/(剪成|剪一|混剪|新剪|集锦|预告片|剪出|做成|精选|压缩为|剪辑成|切片|成\s*\d+\s*条)/.test(x)
}
export async function splitDetected(p:Project,s:Sequence,selected:Clip[],g:Goal,notes:string[],job=new Job('scenes','镜头检测',()=>{})){
 const raw=cleanPrompt(g.prompt)
 const mark=/标记|打标|标出|标注|只标|不(?:要)?拆|不要切开|不切开|不要分割/.test(raw)&&!/(?:不要|不用|不需要)(?:添加|打)?标记/.test(raw)
 const retain=g.protect||!/(?:原声|音频|声音|音画)(?:也|跟着|同步|一起|同时|分段|分开)*(?:一起|同步|跟随|拆|分割|分切|切)|音画一起/.test(raw)
 const opt=scenePolicy(raw,s.fps)
 const targets=selected.filter(c=>c.type==='video'&&!c.freeze&&!c.locked&&c.len>1&&mediaBy(p,c.asset)?.kind==='video')
 assert(targets.length,'没有可检测的动态视频片段，请核对所选范围。')
 const ops:Op[]=[],protect:string[]=[]
 let detected=0,soft=0
 const sum=targets.reduce((n,c)=>n+c.len,0)
 let done=0
 const hits=new Set(targets.map(c=>c.id))
 for(const [i,c] of targets.entries()){
   const a=mediaBy(p,c.asset)!
   await job.checkpoint()
   const src=await detectScenes(a,{signal:job.signal,check:()=>job.check(),update:(v,m)=>job.update(.32+.24*(done+c.len*v)/sum,'镜头检测 '+(i+1)+' / '+targets.length+' · '+m)},c,s.fps)
   done+=c.len
   const points=scenePoints(src,c,s.fps,opt)
   if(!points.length)continue
   detected+=points.length;soft+=points.filter(x=>x.kind!=='cut').length
   assert(detected<=8000,'本次镜头数量较多，请提高最短镜头时长或分段处理。')
   if(!mark&&retain&&a.audio&&!c.muted)protect.push(c.id)
   ops.push(...sceneOperations(c,a,s,points,mark?'mark':'split',false))
 }
 if(protect.length)ops.unshift({op:'keepAudio',ids:protect})
 if(!ops.length){
   notes.push('逐帧检查了 '+targets.length+' 段画面，未检出达到阈值的切点，保留现有镜头。')
   return {s,notes,picked:hits}
 }
 const next=apply(audition(p,s),ops,'剪辑助手','按场景检测切镜',true)
 const result=active(next.p)
 if(!mark)for(const id of next.ids)hits.add(id)
 notes.push('逐帧检查 '+targets.length+' 个片段，'+(mark?'添加 ':'拆出 ')+detected+' 处切点，其中渐变 '+soft+' 处。'+(protect.length?'原声保存在独立的连续音轨。':'')+(mark?'画面与声音保持原样。':'时间线总长不变。'))
 assert(lengthOf(result)===lengthOf(s),'拆分镜头时总时长发生变化，已取消。')
 return {s:result,notes,picked:hits}
}

export async function sceneSequence(p:Project,assets:Asset[],g:Goal,job:Job,notes:string[]){
 const base=active(p)
 const videos=assets.filter(a=>a.kind==='video')
 assert(videos.length,'先导入需要按镜头拆分的视频。')
 const s=sequence('镜头拆分',base.w,base.h,base.fps)
 const track=mainTrack(s,'video')
 for(const a of videos){
   const prev=track.clips.at(-1)
   track.clips.push(makeClip(a,prev?end(prev):0,s.fps))
 }
 const result=await splitDetected(p,s,track.clips,g,notes,job)
 return result.s
}
