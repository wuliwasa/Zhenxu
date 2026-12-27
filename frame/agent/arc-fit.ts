
import {type Asset,type Transcript,type Word,clamp,assert} from '../core/model'
import {type Part,type Arc,amount,arcTimeline} from '../core/direction'
import type {SceneFeature} from '../core/scenes'
import type {Shot} from './analyze'

export type Span={offset:number;len:number;cost:number;broken:number;motion:number;weak:number}
export type Directed={shot:Shot;span:Span;stage:number}
export const maximum=(x:Shot,a:Asset,fps:number)=>a.kind==='image'?1e8:Math.max(0,Math.floor((Math.min(x.end,a.duration)-x.start)*fps+.00005))
export function seekNear<T>(rows:T[],at:number,read:(v:T)=>number){
 let lo=0,hi=rows.length
 while(lo<hi){const i=(lo+hi)>>>1;if(read(rows[i])<at-.000001)lo=i+1;else hi=i}
 return lo
}
const moment=(row:SceneFeature)=>row[0]
const onset=(row:Word)=>row.s

/** A bounded local search on a single source interval. Compact prefix
 * tables keep long shots cheap when testing alternative cut boundaries. */
export function framing(x:Shot,a:Asset,fps:number,part:Part,profile?:SceneFeature[],text?:Transcript){
 const hi=Math.min(a.duration,x.end),lo=x.start
 if(a.kind==='image')return (len:number):Span=>({offset:0,len,cost:0,broken:0,motion:0,weak:0})
 const rows=profile?.slice(seekNear(profile,lo,moment),seekNear(profile,hi,moment))??[]
 const n=rows.length
 const detail=[0],movement=[0],dark=[0]
 const nearest=(at:number)=>clamp(seekNear(rows,at,moment),0,n-1)
 for(const [k,v] of rows.entries()){
    detail.push(detail[k]+clamp(v[1],0,1))
    movement.push(movement[k]+clamp(v[3]*10,0,1))
    dark.push(dark[k]+(v[4]?1:0))
 }
 const cap=maximum(x,a,fps)
 const words=text?.words||[]
 const cues=words.slice(Math.max(0,seekNear(words,lo,onset)-2),seekNear(words,hi,onset)+2)
 const clipWord=(at:number)=>{
    const i=seekNear(cues,at,onset)
    const prev=cues[i-1],next=cues[i]
    if(prev&&prev.s<at-.012&&prev.e>at+.012)return 1
    if(next&&next.s<at-.012&&next.e>at+.012)return 1
    return 0
 }
 const cost=(start:number,len:number)=>{
    const offset=lo+start/fps,end=offset+len/fps
    const broken=clipWord(offset)+clipWord(end)
    const point=(x.point-offset)*fps/len
    const pointCost=Math.min(1,Math.abs(point-(.42+part.motion*.16)))*.62+clamp(Math.abs(point-.5)-.5,0,1)*.79
    let loss=pointCost+broken*6
    let motion=x.motion,weak=0
    if(n>1){
       const l=nearest(offset),r=clamp(seekNear(rows,end,moment),l+1,n)
       const size=r-l
       const edgeA=rows[l],edgeB=rows[r-1]
       const black=(dark[r]-dark[l])/size
       const info=(detail[r]-detail[l])/size
       motion=(movement[r]-movement[l])/size
       weak=+edgeA[4]+ +edgeB[4]
       const edge=clamp(1-(edgeA[1]+edgeB[1])*.5,0,1)
       loss+=black*3.1+weak*1.35+edge*.6+Math.abs(motion-part.motion)*.5-info*.42
    }
    return {offset,len,broken,cost:loss,motion,weak}
 }
 const cache=new Map<number,Span>()
 return (len:number)=>{
    if(cache.has(len))return cache.get(len)!
    const width=cap-len
    assert(len>0&&width>=0,'取景区间短于所需镜长。')
    const ideal=clamp(Math.round((x.point-x.start)*fps-len*(.42+part.motion*.16)),0,width)
    let best=cost(ideal,len)
    const test=(v:number)=>{
       if(v<0||v>width||v===ideal)return
       const q=cost(v,len)
       if(q.cost<best.cost-1e-8)best=q
    }
    if(width){
       const step=Math.max(1,Math.floor(width/52))
       for(let f=0;f<width;f+=step)test(f)
       test(width)
       // Additional word and punctuation anchors survive coarse sampling.
       const skip=Math.max(1,Math.ceil(cues.length/42))
       for(let k=0;k<cues.length;k+=skip){
          test(Math.floor((cues[k].s-lo)*fps+.00001))
          test(Math.ceil((cues[k].e-lo)*fps-.00001)-len)
       }
       if(step>1){
          const f=Math.round((best.offset-lo)*fps)
          for(let j=-8;j<=8;j++)test(f+j)
       }
    }
    cache.set(len,best)
    return best
 }
}

type State={shift:number;loss:number;from?:State;span?:Span}
export function distribute(arc:Arc,chosen:Shot[],media:Map<string,Asset>,profiles:Map<string,SceneFeature[]>,transcripts:Map<string,Transcript>,fps:number,frames:number,review=true){
 const caps=chosen.map(x=>maximum(x,media.get(x.a)!,fps))
 assert(chosen.length>0&&caps.every(n=>n>0)&&frames>=caps.length,'可用片段不足，请检查素材或放宽时长和镜数限制。')
 const target=Math.min(amount(caps),frames)
 const parts=arcTimeline(arc,chosen.length,target,fps,caps)
 // The state after cut k is the absolute shift from its nominal boundary.
 // Coupling adjacent offsets prevents tiny clips from stealing time twice.
 const total=chosen.length
 const radius=review?Math.max(1,Math.round(fps*.32)):0
 const step=Math.max(1,Math.ceil(radius/(total>180?3:total>90?5:10)))
 let states:State[]=[{shift:0,loss:0}]
 const base:Span[]=[]
 for(const [i,x] of chosen.entries()){
    const part=parts[i],a=media.get(x.a)!
    const fit=framing(x,a,fps,part,profiles.get(a.id),a.audio?transcripts.get(a.id):undefined)
    const preferred=fit(part.len)
    base.push(preferred)
    const shifts=[0]
    if(i!==total-1)for(let j=step;j<=radius;j+=step)shifts.push(j,-j)
    const accepted:State[]=[]
    const minimum=Math.min(part.len,Math.max(1,Math.round(.26*fps),Math.floor(part.len*.65)))
    for(const shift of shifts){
       let pick:State|undefined
       for(const from of states){
          const len=part.len+shift-from.shift
          if(len<minimum||len>caps[i])continue
          const span=fit(len)
          const deviation=(len-part.len)/Math.max(.38*fps,part.len)
          const penalty=Math.abs(deviation)*.56+deviation**2*1.9+Math.abs(shift)/fps*.48
          const loss=from.loss+span.cost+penalty
          if(!pick||loss<pick.loss-1e-8)pick={shift,loss,from,span}
       }
       if(pick)accepted.push(pick)
    }
    states=accepted
 }
 assert(states.length===1&&states[0].shift===0,'未能在允许的时长内校正切点。')
 const edits:Directed[]=[]
 let cur=states[0]
 for(let i=total-1;i>=0;i--){
    edits.push({shot:chosen[i],span:cur.span!,stage:parts[i].stage})
    cur=cur.from!
 }
 edits.reverse()
 const result=edits.map(x=>x.span)
 const sum=(spans:Span[],k:keyof Span)=>amount(spans.map(q=>q[k]))
 assert(sum(result,'len')===target,'剪辑总帧数不匹配。')
 const moved=base.reduce((k,v,i)=>k+ +(result[i].len!==v.len),0)
 return {edits,parts,base,target,moved,before:{broken:sum(base,'broken'),weak:sum(base,'weak')},after:{broken:sum(result,'broken'),weak:sum(result,'weak')}}
}
