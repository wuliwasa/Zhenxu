import {active,type Project} from './model'
import {plateSources} from './plates'

/** Follow only resources actually in the active cut. Keep the direct inputs
 * separate from the dependencies required to deliver a working copy. */
export function cutSources(p:Project){
 const assets=new Map(p.media.map(a=>[a.id,a]))
 const sequences=new Map(p.sequences.map(s=>[s.id,s]))
 const take=new Set<string>(),timelines=new Set<string>(),luts=new Set<string>()
 const direct=new Set<string>(),missing=new Set<string>()
 const pending=[active(p).id],inputs:string[]=[]
 let text=false
 while(pending.length){
   const sid=pending.pop()!
   if(timelines.has(sid))continue
   timelines.add(sid)
   const s=sequences.get(sid)
   if(!s){missing.add(sid);continue}
   for(const t of s.tracks)for(const c of t.clips){
      if(c.asset){
        if(sid===p.active)direct.add(c.asset)
        inputs.push(c.asset)
      }
      if(sid===p.active&&(c.type==='text'||c.adjustment))text=true
      if(c.grade?.lut)luts.add(c.grade.lut)
   }
   while(inputs.length){
     const id=inputs.pop()!
     if(take.has(id))continue
     take.add(id)
     const a=assets.get(id)
     if(!a){missing.add(id);continue}
     if(a.compound)pending.push(a.compound.sequence)
     for(const item of [a.separated,a.restored,a.stem,a.deform,a.portrait,a.warp])if(item?.source)inputs.push(item.source)
     for(const source of plateSources(a.world?.world))inputs.push(source)
   }
 }
 const used=p.media.filter(a=>take.has(a.id))
 return {take,timelines,luts,direct,missing,used,text}
}
