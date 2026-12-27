import {clamp,end,type Track} from './model'
import {idx,first} from './timeline-index'

export type MarqueePoint={x:number;y:number}
export type MarqueeMode='replace'|'add'|'toggle'

// Coordinates are in the scrollable timeline, relative to frame zero and the
// top of the first lane. The pointer can cross a frozen header or leave the view.
export function marqueeRect(a:MarqueePoint,b:MarqueePoint){
 const left=Math.min(a.x,b.x),top=Math.min(a.y,b.y)
 return {left,top,right:Math.max(a.x,b.x,left+1),bottom:Math.max(a.y,b.y,top+1)}
}

// Speed in CSS pixels per 60 Hz frame. Stay still on the edge where the drag
// began until the user actually pulls towards it.
export function edgeSpeed(cursor:number,origin:number,lo:number,hi:number){
 const edge=Math.min(24,(hi-lo)/4)
 if(edge<=0)return 0
 const distance=cursor<origin-3?lo+edge-cursor:cursor>origin+3?cursor-(hi-edge):0
 return distance>0?(cursor<origin?-1:1)*Math.max(1,18*clamp(distance/edge,0,1)**2):0
}

export function marqueeQuery(tracks:Track[],heightOf:(t:Track)=>number,px:number,
 initial:string[],mode:MarqueeMode,individual:boolean){
 const groups=new Map<string,string[]>()
 let y=0
 const lanes=tracks.map(t=>{
   const top=y
   y+=heightOf(t)
   if(!individual&&!t.locked)for(const c of t.clips){
     if(!c.group||c.locked)continue
     let ids=groups.get(c.group)
     if(!ids)groups.set(c.group,ids=[])
     ids.push(c.id)
   }
   // Match the 3 px gutters and 1 px row divider in timeline.css.
   return {t,top:top+3,bottom:y-4}
 })
 const base=new Set(mode==='replace'?[]:initial)
 return ({left,right,top,bottom}:ReturnType<typeof marqueeRect>)=>{
   const next=new Set(base),seen=new Set<string>()
   const lo=left/px,hi=right/px
   function select(id:string){
     if(mode==='toggle'&&base.has(id))next.delete(id)
     else next.add(id)
   }
   for(const lane of lanes){
     if(lane.top>=bottom)break
     if(lane.bottom<=top||lane.t.locked)continue
     const row=idx(lane.t)
     for(let i=first(row,lo);i<row.clips.length;i++){
       const c=row.clips[i]
       if(c.start>=hi)break
       if(c.locked||end(c)<=lo)continue
       if(individual||!c.group)select(c.id)
       else if(!seen.has(c.group)){
         seen.add(c.group)
         for(const id of groups.get(c.group)!)select(id)
       }
     }
   }
   return next
 }
}
