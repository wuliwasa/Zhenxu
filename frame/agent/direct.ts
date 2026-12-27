
import {type Project,type Asset,type Transcript,type Mark,stepSec,active,mainTrack,uid,tc,assert} from '../core/model'
import {readArc,type Arc} from '../core/direction'
import type {SceneFeature} from '../core/scenes'
import type {Shot} from './analyze'
import {type StageVote,type CastScope,cast} from './arc-select'
import {distribute} from './arc-fit'
import {assemble} from './cutter'
import {type Goal,instructions,cleanPrompt} from './intents'
import {reviewRounds} from './review-guard'
import {requestedShots,wantsOriginal} from './selection'
import {savedScenes} from '../desktop/scenes'
import {processTask} from '../desktop/tracking'
import type {Job} from '../desktop/jobs'

export function sceneArc(goal:Goal){
 if(!['story','mix','auto'].includes(goal.mode)||goal.pace)return
 return readArc(instructions(goal.prompt))
}
export function wholeAssembly(goal:Goal){
 if(!sceneArc(goal))return /原样|顺序拼接|不剪|全部素材|每段完整|依次拼接/.test(goal.prompt)
 const picture=cleanPrompt(goal.prompt).replace(/\s+/g,'').replace(/(?:原声|声音|音频|同期声|对白|字幕|配音|旁白|录音)(?:保留|保持)?原样|原样(?:保留|保持)?(?:原声|声音|音频|同期声|对白|字幕|配音|旁白|录音)/g,'')
 return /不(?:要)?剪(?:掉|短|开|切)?(?:任何|全部|各段)?(?:镜头|视频|原片|画面)|[，。,:：]不剪[，。,！!]|不剪$/.test(picture)||/原样|顺序拼接|完整拼接|每段完整|依次拼接|原片完整|全长拼接/.test(instructions(picture))
}
export function describeArc(q:Arc){
 const sum=q.weight.reduce((m,x)=>m+x,0)
 return q.beats.map((v,i)=>v+' '+Math.round(q.weight[i]*100/sum)+'%').join(' · ')
}
type DirectPlan={arc:Arc;votes:Map<Shot,StageVote>;pool:Shot[];initial:Shot[];ranked:Shot[];required:Set<Shot>;boosts:Map<Shot,number>;ordered:boolean;desired:number;bed?:Asset}
export async function direct(p:Project,plan:DirectPlan,goal:Goal,notes:string[],job:Job,tr:Map<string,Transcript>){
 const {arc,pool,initial,votes,desired,bed,ranked,ordered,required,boosts}=plan
 const fps=active(p).fps,frames=Math.max(1,Math.round(desired*fps))
 const selected=new Set(pool.map(v=>v.a))
 const assets=new Map(p.media.filter(v=>selected.has(v.id)).map(v=>[v.id,v]))
 const text=instructions(goal.prompt)
 const ask=requestedShots(goal),original=wantsOriginal(goal)
 const silent=!goal.protect&&/静音|关闭原声|去掉(?:原声|声音)|无声版|仅(?:保留|要)画面|舍弃原声|原声关闭/.test(text)
 const allowShuffle=/(?:允许|可以|需要)(?:重排|打乱|倒叙)/.test(text)
 const input:CastScope={arc,pool,initial,votes,assets,ranked,required,boosts,ordered,goal,frames,fps,ask,original,allowShuffle,notes:[]}
 job.update(.60,'导演剪辑 · 套入节奏并检查素材余量')
 const arranged=await processTask<ReturnType<typeof cast>>({mode:'arc-select',input},job.signal)
 const chosen=arranged.indexes.map(i=>pool[i])
 notes.push(...arranged.notes)
 const profiles=new Map<string,SceneFeature[]>()
 const speech=new Map<string,Transcript>()
 const used=new Set(chosen.map(q=>q.a))
 let total=0
 for(const id of used){
    await job.checkpoint()
    const a=assets.get(id)!
    if(a.kind!=='video')continue
    if(total<300000){
       const index=await savedScenes(a)
       if(index?.profile?.length&&index.profile.length+total<=450000){
          profiles.set(id,index.profile);total+=index.profile.length
       }
    }
    const t=tr.get(id)
    if(t&&!silent&&a.audio)speech.set(id,t)
 }
 job.update(.615,'导演剪辑 · 复查画面边界和逐词时间码')
 const review=reviewRounds(goal)>0
 const pack=[arc,chosen,assets,profiles,speech,fps,frames,review] as const
 const shaped=await processTask<ReturnType<typeof distribute>>({mode:'arc-fit',pack},job.signal)
 const {edits,before,after,moved,target}=shaped
 const sec=stepSec(target/fps)
 const seq=assemble(p,goal,chosen,tr,arc.name,notes,{duration:target/fps,bed,layout:edits.map(x=>x.span)})
 const v=mainTrack(seq,'video').clips
 assert(v.length===edits.length&&v.every((x,i)=>edits[i].span.len===x.len),'画面时间与导演剪辑计划不一致，未提交。')
 const report='导演剪辑 · '+arc.name+' · '+sec+' 秒 · '+v.length+' 镜，'+profiles.size+' 份画面有逐帧检测，'+speech.size+' 份录音有逐词时间码。'
 notes.push(report);job.say(report)
 if(target+1<frames)notes.push('可用内容和镜数限制只允许 '+sec+' 秒，目标 '+stepSec(frames/fps)+' 秒。保留原速，未重复取材或补静帧。')
 if(review)notes.push('切点复核 · 改动 '+moved+' 镜时长。'+(speech.size?'词内边界 '+before.broken+' → '+after.broken+'。':'')+(profiles.size?'近黑或过曝端点 '+before.weak+' → '+after.weak+'。':'')+'保持总长。')
 if(after.broken)notes.push('仍有 '+after.broken+' 个端点可能在词内，请复听切点。')
 const markers:Mark[]=[]
 const breaks:string[]=[]
 const cues:string[]=[]
 for(const [i,c] of v.entries()){
    const q=edits[i],source=chosen[i]
    const stage=arc.beats[q.stage]
    const vote=votes.get(source)
    const name=stage+(vote&&vote.stage===q.stage&&vote.description?' · '+vote.description:'')
    c.note=[name,c.note].filter(Boolean).join(' · ').slice(0,220)
    if(i===0||edits[i-1].stage!==q.stage){
       const stamp=tc(c.start,fps)
       breaks.push(stamp+' '+stage)
       if(arc.marks)markers.push({id:uid(),frame:c.start,kind:'note',text:'段落 '+(q.stage+1)+' · '+stage+' · '+arc.name,source:{asset:source.a,t:c.offset}})
    }
    if(q.span.broken&&cues.length<8)cues.push(tc(c.start,fps)+' 第 '+(i+1)+' 镜')
 }
 seq.marks.push(...markers)
 notes.push('时间线段落 · '+breaks.join(' / '))
 if(cues.length)notes.push('建议复听 · '+cues.join(' / '))
 if(arc.marks)notes.push('每段起点已添加时间线标记。按 Ctrl K 搜索「镜头节奏」可对照各镜头，调整切点。')
 return seq
}
