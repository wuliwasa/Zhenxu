
import {amount,arcSlots,cutCount,type Arc} from '../core/direction'
import {assert,clamp,type Asset} from '../core/model'
import type {Goal} from './intents'
import {edges,arrange} from './arc-placement'
import {maximum} from './arc-fit'
import type {Shot} from './analyze'

export type StageVote={stage:number;description:string}
function delta(a:string,b:string){
 if(a===b)return 0
 if(a.length!==24||b.length!==24||!/^[a-f0-9]+$/i.test(a+b))return 1
 let n=0
 for(let i=0;i<24;i++)n+=Math.abs(parseInt(a[i],16)-parseInt(b[i],16))
 return Math.min(1,n/35)
}
export type CastScope={ask:number;original:boolean;allowShuffle:boolean;arc:Arc;pool:Shot[];initial:Shot[];assets:Map<string,Asset>;ranked:Shot[];votes:Map<Shot,StageVote>;goal:Goal;frames:number;fps:number;required:Set<Shot>;boosts:Map<Shot,number>;ordered:boolean;notes:string[]}
/** Pick against the intended rhythm before computing exact in/out points.
 * A model can nominate shot numbers and phases, never operations or paths. */
export function cast(input:CastScope){
 const {arc,pool,assets,initial,ranked,votes,goal,frames,fps,required,boosts,notes}=input
 const source=pool.filter(q=>assets.has(q.a)&&assets.get(q.a)!.kind!=='audio'&&maximum(q,assets.get(q.a)!,fps)>0)
 assert(source.length,'导演剪辑需要至少一段可用的视频或图片。')
 const index=new Map(source.map((q,i)=>[q,i]))
 const cap=new Map(source.map(q=>[q,maximum(q,assets.get(q.a)!,fps)]))
 const prefer=new Map(initial.map((q,i)=>[q,i]))
 const order=new Map(ranked.map((q,i)=>[q,i]))
 const length=(x:Shot)=>cap.get(x)!
 const {ask,original,allowShuffle}=input
 const protectedSet=new Set([...required].filter(x=>index.has(x)))
 if(original){
    const first=initial.find(x=>assets.get(x.a)?.audio&&index.has(x))
    if(first)protectedSet.add(first)
 }
 const fixed=input.ordered||!allowShuffle&&
     (goal.mode==='story'&&!ranked.length||source.some(x=>x.line)&&original)
 const {head,end,hard,cues}=edges(input,source,fixed)
 for(const [k,v] of [head,end].entries()){
    if(!v)continue
    protectedSet.add(v)
    notes.push((k?'尾镜':'首镜')+(hard[k]?'固定素材':'选材建议「'+cues[k]+'」')+' · '+assets.get(v.a)!.name)
 }
 const desired=ask||Math.min(1200,Math.max(1,cutCount(arc,frames/fps)))
 const limit=Math.min(source.length,frames,ask?frames:Math.max(1,Math.floor(frames/Math.max(1,fps*.28))))
 assert(protectedSet.size<=frames,'必留镜头超过成片帧数，请增加时长。')
 let n=Math.max(protectedSet.size,Math.min(limit,desired))
 const byCapacity=[...source].sort((a,b)=>length(b)-length(a)||b.score-a.score)
 if(!ask){
   let combined=amount(byCapacity.slice(0,n).map(length))
   while(n<Math.min(limit,1200)&&combined<frames)combined+=length(byCapacity[n++])
 }
 if(ask&&ask!==n)notes.push('指定 '+ask+' 镜，考虑可用片段、必留镜头和总帧数后计划 '+n+' 镜。')
 const parts=arcSlots(arc,n)
 const candidates=new Set<Shot>([...protectedSet,...ranked.filter(v=>index.has(v)),...initial.filter(v=>index.has(v)).slice(0,1800)])
 const max=Math.max(420,n*3)
 for(const q of [...source].sort((a,b)=>((boosts.get(b)||0)+b.score)-((boosts.get(a)||0)+a.score)).slice(0,max))candidates.add(q)
 for(const q of byCapacity.slice(0,Math.min(max,n+36)))candidates.add(q)
 for(let i=0;i<Math.min(max,source.length);i++)candidates.add(source[Math.floor(i*source.length/Math.min(max,source.length))])
 const histogram=[...candidates].map(v=>v.motion).sort((a,b)=>a-b)
 const energy=Math.max(.006,histogram[Math.floor(histogram.length*.92)])
 const scores=new Map([...candidates].map(q=>{
    const rn=order.get(q),pn=prefer.get(q)
    return [q,q.score*1.4+clamp(boosts.get(q)||0,-1,3)+(rn==null?0:1.65-rn/Math.max(1,order.size))+(pn==null?0:.75-.5*pn/initial.length)]
 }))
 const used=new Set<string>(),taken=new Set<Shot>(),chosen:Shot[]=[]
 const requiredLeft=new Set(protectedSet)
 let previous:Shot|undefined
 const sources=new Map<string,number>()
 let total=0
 for(const [i,slot] of parts.entries()){
    const remaining=n-i
    const want=Math.min(frames,frames*slot.weight)
    const pool=requiredLeft.size===remaining?requiredLeft:candidates
    let best:Shot|undefined,score=-Infinity
    for(const q of pool){
       if(taken.has(q))continue
       const hint=votes.get(q),k=order.get(q),framesAvailable=length(q)
       const placement=i===0&&q===head||i===n-1&&q===end?50:q===end&&i<n-1?-50:0
       const action=clamp(q.motion/energy,0,1)
       const variation=previous?delta(previous.sig,q.sig):1
       const required=requiredLeft.has(q)
       const penalty=(used.has(q.sig)?1.2:0)+.92*(1-variation)+(previous?.a===q.a ? .52 : 0)+Math.min(.6,(sources.get(q.a)||0)*.12)
       const size=Math.max(0,1-framesAvailable/Math.max(1,want))
       const t=scores.get(q)!+placement-penalty+ +required*.8-size*1.65-Math.abs(action-slot.motion)*.86
         +(hint?(hint.stage===slot.stage?1.15:Math.abs(hint.stage-slot.stage)*-.39):0)
         -(k===undefined?0:Math.abs(i/Math.max(1,n-1)-k/Math.max(1,order.size-1))*.95)
       if(t>score){score=t;best=q}
    }
    assert(best,'导演剪辑没有找到符合范围的下一镜。')
    chosen.push(best);used.add(best.sig);taken.add(best);requiredLeft.delete(best)
    total+=length(best);sources.set(best.a,(sources.get(best.a)||0)+1);previous=best
 }
 assert(!requiredLeft.size,'未能排入全部必留素材。')
 // Prefer exchanging the shortest interchangeable shot to padding,
 // freezing or borrowing from the next scene. Never replace required ones.
 if(total<frames){
    const ranked=chosen.map((x,i)=>({x,i})).filter(v=>!protectedSet.has(v.x)).sort((a,b)=>length(a.x)-length(b.x))
    let cursor=0
    for(const q of byCapacity){
       if(total>=frames||cursor>=ranked.length)break
       if(taken.has(q))continue
       const {x,i}=ranked[cursor++]
       if(length(x)>=length(q))break
       chosen[i]=q;total+=length(q)-length(x);taken.add(q);taken.delete(x)
    }
 }
 if(total<frames&&!ask){
    for(const q of byCapacity){
       if(total>=frames||chosen.length>=Math.min(1200,frames))break
       if(taken.has(q))continue
       chosen.push(q);taken.add(q);total+=length(q)
    }
 }
 if(fixed)chosen.sort((a,b)=>index.get(a)!-index.get(b)!)
 else if(goal.mode==='story'&&ranked.length){
    const indices=chosen.map((v,i)=>order.has(v)?i:-1).filter(i=>i>=0)
    const narrative=indices.map(i=>chosen[i]).sort((a,b)=>order.get(a)!-order.get(b)!)
    indices.forEach((slot,i)=>{chosen[slot]=narrative[i]})
 }
 if(!fixed)arrange(input,chosen,head,end)
 if(fixed&&(head&&chosen[0]!==head||end&&chosen.at(-1)!==end))throw Error('固定首尾与素材顺序冲突，请调整范围、素材排列或取消固定。')
 notes.push('导演选镜 · '+source.length+' 个候选 → '+chosen.length+' 镜，来自 '+new Set(chosen.map(q=>q.a)).size+' 份素材。'+(fixed?'按素材时间先后排列。':goal.mode==='story'?'沿用入选叙事镜头的相对顺序。':'按段落、运动强弱和画面差异排列。'))
 return {notes,indexes:chosen.map(x=>pool.indexOf(x))}
}
