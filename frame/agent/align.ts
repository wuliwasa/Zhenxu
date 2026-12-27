import {type Project,type Asset,type Sequence,active,lengthOf,clamp,assert,end,uid,stepSec} from '../core/model'
import {byStart} from './voice-request'
import {type SourceSet,alignItems,buildAligned,startingTogether} from '../core/align'
import {type Goal,instructions} from './intents'
import {type Job} from '../desktop/jobs'
import {type Media} from '../desktop/media'
import {measureAlignment} from '../desktop/align'
import {createCaptions,transcript} from '../desktop/speech'
import {mapWords} from '../core/paper'
import {audioPatch,visualPatch} from './style'
export function wantsSync(goal:Goal){
 return byStart(goal.prompt)&&/同步|相机|机位|录音|对齐/.test(instructions(goal.prompt))||/多机位|切换机位|自动导播|双机位|同步(?:相机|机位|同期声|录音|外录|音轨|声音|音频)|波形(?:自动)?(?:同步|对齐)|(?:同期声|录音|话筒|音频|原声|外录|相机|机位)(?:按波形)?(?:同步|对齐)|按(?:声音|原声|录音|音频)对齐/.test(instructions(goal.prompt))
}
export async function autoSync(p:Project,assets:Asset[],goal:Goal,j:Job,notes:string[],media:Media,language:string,dialogue=false){
 const src=active(p)
 const clips=goal.selected||[]
 const text=instructions(goal.prompt)
 const together=byStart(goal.prompt)
 const valid=assets.filter(a=>(together||a.audio)&&a.kind!=='image'&&!a.warp&&!a.compound&&!/配乐|BGM/i.test(a.name))
 const input:SourceSet=clips.length>=2&&!goal.ids.length?{source:'clips',ids:clips}:{source:'assets',ids:valid.map(x=>x.id)}
 const source=alignItems(p,input,together)
 const n=Number(text.match(/第\s*(\d+)\s*(?:路|轨|份|个|段)(?:声源|声音|音频|录音|素材)?(?:作|做|用)?(?:为|当作)?(?:主音轨|主录音|参考|主声)/)?.[1]||0)
 const master=n?source[n-1]:source.find(x=>x.c.type==='audio')||source.find(x=>x.a.audio)
 if(!master?.a.audio)throw Error('指定的主录音编号超出可用素材范围。')
 j.say((together?'按共同起点建立 ':'按波形同步 ')+input.ids.length+' 路，保留「'+master.c.name+'」为主录音。')
 const result=together?startingTogether(p,input,master.id):await measureAlignment(p,input,master.id,j,(v,d)=>j.update(.02+v*.35,d))
 const bad=result.lines.filter(x=>!x.good)
 if(!together&&bad.length)throw Error('同期声缺少可靠匹配「'+bad.map(x=>x.name).join('、')+'」。请在素材库选中各路录音，右键「波形同步」查看偏移并校对。')
 const drift=!/不校正偏差|不要校正偏差/.test(goal.prompt)
 const opts={common:!/保留全长|全长同步|保留全部/.test(text),drift,audio:master.id}
 let s=buildAligned(p,result,opts)
 const program=()=>s.tracks.find(x=>x.cam===0)
 const video=s.tracks.filter(t=>t.cam).length
 const seconds=Number(text.match(/(?:每|间隔)\s*([\d.]+)\s*秒/)?.[1]||0)
 const direct=!dialogue&&video>1&&(seconds||/导播|机位切换|交替|轮换|切换机位|自动切|切镜头|自动换机位|多机位剪辑/.test(text))&&!/不(?:要|需|需要)?(?:自动)?(?:切换|切|导播|轮换)|只对齐|只同步/.test(goal.prompt)
 const tr=new Map()
 let cuts:number[]=[]
 if(!dialogue&&(goal.captions||direct&&!seconds)){
    await j.checkpoint()
    const words=await transcript(master.a,goal.language||language,j.signal,(v,d)=>j.update(.38+.15*v,d))
    media.update(master.a,{words:true});tr.set(master.a.id,words)
    if(direct&&!seconds){
     const c=s.tracks.find(t=>t.type==='audio'&&!t.muted&&t.clips.length)!.clips[0]
     const lines=mapWords(c,words.words,s.fps)
     const boundaries=lines.flatMap((w,i)=>{
       const gap=lines[i+1]?.s-w.e
       if(gap>=.22||/[？。？！!?，,.;；]$/.test(w.t))return [Math.round((w.e+Math.max(0,Math.min(.12,gap||0)*.5))*s.fps)]
       return []
     })
     const length=lengthOf(s),goal=clamp(/快切|快节奏/.test(text)?3:/舒缓|慢节奏/.test(text)?9:5.5,1,30)*s.fps
     let start=0,k=0
     while(length-start>1.46*goal){
       const min=start+goal*.62,aim=start+goal
       while(k<boundaries.length&&boundaries[k]<min)k++
       let next=0
       for(let i=k;i<boundaries.length&&boundaries[i]<aim+.4*goal&&boundaries[i]<length-goal*.46;i++){
         const f=boundaries[i];if(!next||Math.abs(f-aim)<Math.abs(next-aim))next=f
       }
       start=next||Math.round(aim);cuts.push(start)
     }
    }
 }
 if(direct){
    s=buildAligned(p,result,{...opts,every:seconds||undefined,cuts})
    notes.push((seconds?'按 '+seconds+' 秒间隔轮换机位':'优先在句尾或停顿切换机位')+'，建立 '+program()!.clips.length+' 段节目画面。')
 }
 if(!dialogue)for(const c of program()?.clips||[])Object.assign(c,visualPatch(c,goal.prompt,s.fps))
 if(!dialogue)for(const t of s.tracks)if(t.type==='audio'&&!t.muted)for(const c of t.clips)Object.assign(c,audioPatch(c,text,goal.protect))
 if(goal.captions&&tr.size){
   const t=createCaptions(s,tr)
   if(t.clips.length)s.tracks.unshift(t)
 }
 notes.push('主录音「'+master.c.name+'」，其余录音分轨静音。'+(opts.common?'截取共同录制区间。':'保留各路全长。'))
 if(together)notes.push('按指定的共同起点对齐，未用波形测量开录时差。')
 else for(const x of result.lines)if(x.id!==master.id)notes.push(x.name+' 相对主录音 '+stepSec(x.delta)+' 秒 · '+x.mode+(x.inverted?'，极性反向':''))
 return s
}
