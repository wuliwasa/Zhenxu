import {type Sequence,clamp} from './model'
import {type Shot,type VoiceSet,voiceSheetValid,pickCamera,clipBound} from './voice-cut'

export type TakeAction=
  {kind:'split';frame:number}|{kind:'take';angle:number}|{kind:'merge'}|{kind:'roll';frame:number}
export function shotAt(cuts:Shot[],frame:number){
 let lo=0,hi=cuts.length
 while(lo<hi){
    const i=(lo+hi)>>>1
    if(cuts[i].to<=frame)lo=i+1
    else hi=i
 }
 return Math.min(lo,cuts.length-1)
}
export function rollRange(s:Sequence,cuts:Shot[],idx:number){
 const a=cuts[idx-1],b=cuts[idx]
 if(!a||!b||a.reason==='fixed'||b.reason==='fixed')return
 const x=clipBound(s,a),y=clipBound(s,b)
 if(!x||!y)return
 const from=Math.max(a.from+1,y.start),to=Math.min(b.to-1,x.start+x.len)
 if(from>=to)return
 return {from,to}
}
const withEdit=(v:Shot,patch:Partial<Shot>):Shot=>({...v,...patch,score:0,reason:'override'})
/** Manual adjustments preserve exact program coverage. Store only the
 * edited decisions so a history stack can share the untouched objects. */
export function adjustTakes(s:Sequence,q:VoiceSet,cuts:Shot[],index:number,action:TakeAction){
 const item=cuts[index],prev=cuts[index-1]
 if(!item||item.reason==='fixed')return cuts
 const next=cuts.slice()
 if(action.kind==='take'){
    if(action.angle===item.angle||!pickCamera(s,item,action.angle))return cuts
    next[index]=withEdit(item,{angle:action.angle})
 }else if(action.kind==='split'){
    const frame=action.frame
    if(!Number.isInteger(frame)||frame<=item.from||frame>=item.to||cuts.length>=49999)return cuts
    next.splice(index,1,withEdit(item,{to:frame}),withEdit(item,{from:frame}))
 }else if(action.kind==='roll'){
    const span=rollRange(s,cuts,index)
    if(!span)return cuts
    const t=clamp(Math.round(action.frame),span.from,span.to)
    if(item.from===t)return cuts
    next.splice(index-1,2,withEdit(prev,{to:t}),withEdit(item,{from:t}))
 }else{
    if(!prev||prev.reason==='fixed'||!pickCamera(s,{...item,from:prev.from},prev.angle))return cuts
    next.splice(index-1,2,withEdit(prev,{to:item.to}))
 }
 voiceSheetValid(s,q,next)
 return next
}
