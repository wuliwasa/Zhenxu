import {assert,type Asset} from '../core/model'
import {arcSlots,pinLabels,resolvePin,type Part} from '../core/direction'
import {instructions} from './intents'
import type {Shot} from './analyze'
import type {CastScope} from './arc-select'

export function pinsFor(prompt:string,values:Asset[]){
 const pictures=values.filter(a=>a.kind!=='audio'&&!a.reference)
 return pinLabels.map(key=>resolvePin(prompt,key,pictures))
}
const signs=[
 /(?:开场|起笔|开头|片头|开始|第一镜|首镜|第1镜|优先亮相)(?:先|想|请|要|用|给|放|留|的|是|安排|展示|呈现|保留|选择|出现|从|以)*(.{1,42})|^先(?:用|给|放|保留|展示|呈现|切到)(.{1,42})/,
 /(?:结尾|收尾|片尾|末尾|最后一镜|尾镜|最后1镜|落幅|结束|最后)(?:想|请|要|用|给|放|留|的|是|安排|展示|呈现|保留|选择|出现|以|回到|停在)*(.{1,42})|(?:用|以|选择)(.{1,36})(?:收尾|结尾|结束)$/
]
function describe(prompt:string,index:number){
 for(const row of instructions(prompt).split(/[，,。；;！!、\n]/)){
    const m=row.trim().match(signs[index])
    if(m){
       const cue=String(m[1]||m[2]||'').replace(/[\s「」]/g,'')
       if(cue&&!/标题|字幕|淡入|渐隐|转场|淡出|黑场|黑帧|片名|转黑|音乐|原声|音量|调色|文字|加字|标记|镜头特效|\d+秒/.test(cue))return cue
    }
 }
 return ''
}
const synonym=(v:string)=>v.normalize('NFKC').toLowerCase().replace(/远景|全景|全貌|整体|大景|全身/g,'全貌').replace(/特写|微距|近景|细部|大特/g,'特写').replace(/暗部|暗场|暗处|黑暗/g,'暗部').replace(/人物|人像|人脸/g,'人物')
function common(a:string,b:string){
 const words=new Set<string>()
 for(let i=0;i+1<a.length;i++){
    const bi=a.slice(i,i+2)
    if(!/画面|镜头|素材|视频|一个|一段|展示|切到|使用/.test(bi)&&b.includes(bi))words.add(bi)
 }
 return Math.min(4,words.size)
}
export function edges(input:CastScope,source:Shot[],fixed:boolean){
 const {ranked,goal,assets,votes,boosts,required,ask,frames}=input
 const names=pinsFor(goal.prompt,[...assets.values()])
 const cues=signs.map((_,i)=>fixed?'':describe(goal.prompt,i))
 const edge:(Shot|undefined)[]=[undefined,undefined]
 const modelOrder=new Map(ranked.map((q,i)=>[q,i]))
 for(const [i,name] of names.entries()){
    if(!name)continue
    const opts=source.filter(q=>q.a===name.id)
    assert(opts.length,pinLabels[i]+'没有满足要求且长度足够的选段。')
    const score=(q:Shot)=>+(required.has(q))*9+q.score+(boosts.get(q)||0)+ +(modelOrder.has(q))*.7+ +(votes.get(q)?.stage===i*4)
    const choice=opts.filter(q=>!edge.includes(q)).sort((a,b)=>score(b)-score(a))[0]
    if(!choice){
       if(ask===1||frames===1||source.length===1)edge[i]=edge[0]
       else throw Error('首尾使用同一份素材时需要两个可用选段，请多选一段或取消其中一个固定。')
    }else edge[i]=choice
 }
 assert(!edge[0]||!edge[1]||edge[0]===edge[1]||ask!==1&&frames!==1,'单镜不能固定两份不同的素材。')
 if(fixed&&edge[0]&&edge[1])assert(source.indexOf(edge[0])<=source.indexOf(edge[1]),'固定首尾与要求的素材顺序冲突。')
 const hard=edge.slice()
 const locked=new Set([...required,...hard.filter(Boolean)])
 for(const [i,cue] of cues.entries()){
    if(hard[i]||!cue||ask&&locked.size>=ask||locked.size>=frames)continue
    const wanted=synonym(cue)
    let top=0,candidate:Shot|undefined
    for(const q of source){
       if(edge.includes(q))continue
       const item=assets.get(q.a)!,hint=votes.get(q),rank=modelOrder.get(q)
       const role=hint?.stage===i*4
       const synopsis=synonym([hint?.description||'',item.name,item.notes||'',q.line].join(' '))
       const match=common(wanted,synopsis)
       if(!match&&!role)continue
       const score=match*1.45+ +role*4+(rank==null?0:1.6-Math.abs(rank/Math.max(1,ranked.length-1)-i))+.18*q.score
       if(score>top){top=score;candidate=q}
    }
    if(candidate){edge[i]=candidate;locked.add(candidate)}
 }
 return {head:edge[0],end:edge[1],hard,cues}
}

/** The first selection is local. Check exchanges over the complete cut so
 * a strongly ranked late action is not consumed by an earlier generic shot. */
export function arrange(input:CastScope,chosen:Shot[],head?:Shot,end?:Shot){
 const {votes,ranked,arc,notes,goal,assets}=input
 const n=chosen.length
 if(head&&chosen.includes(head))chosen.unshift(...chosen.splice(chosen.indexOf(head),1))
 if(end&&end!==head&&chosen.includes(end))chosen.push(...chosen.splice(chosen.indexOf(end),1))
 if(goal.mode==='story'||!votes.size||n<3)return
 const parts=arcSlots(arc,n)
 const rank=new Map(ranked.map((q,i)=>[q,i]))
 const worth=(q:Shot,i:number,part:Part)=>{
   const vote=votes.get(q),order=rank.get(q)
   const point=vote?part.stage===vote.stage?4:-Math.abs(part.stage-vote.stage)*.66:0
   const penalty=order===undefined?0:Math.abs(order/Math.max(1,ranked.length-1)-i/(n-1))*.7
   const length=assets.get(q.a)?.kind==='image'?1:Math.min(1,(q.end-q.start)*input.fps/Math.max(1,input.frames*part.weight))
   return point-penalty+(length-1)*1.05
 }
 const quality=(q:Shot,i:number)=>worth(q,i,parts[i])
 let moved=0
 for(let pass=0;pass<2;pass++){
   let exchanges=0
   for(const [q,vote] of [...votes].slice(0,16)){
      const i=chosen.indexOf(q)
      if(i<0||q===head||q===end||parts[i].stage===vote.stage)continue
      let other=-1,best=.01
      for(const [j,b] of chosen.entries()){
         if(i===j||b===head||b===end||parts[j].stage!==vote.stage)continue
         const diff=quality(q,j)+quality(b,i)-quality(q,i)-quality(b,j)
         if(diff>best){best=diff;other=j}
      }
      if(other>=0){
         chosen[i]=chosen[other];chosen[other]=q;exchanges++;moved++
      }
   }
   if(!exchanges)break
 }
 if(moved)notes.push('段落复核 · 调整 '+moved+' 对镜头的先后，保留首尾和已选素材。')
}
