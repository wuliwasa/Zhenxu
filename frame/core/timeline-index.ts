import {type Track,type Clip,type Sequence,findClip,end} from './model'
export type Row={t:Track;clips:Clip[];maxEnds:number[]}
// Only index immutable rows hydrated in the renderer. Clips are stored in stable start order.
const rows=new WeakMap<Track,Row>()
type Entry={track:Track;c:Clip}
const selections=new WeakMap<Sequence,Map<string,Entry>>()
// Preserve the order of selection for the active item. A wide marquee can
// contain thousands of clips and several open panels use the same snapshot.
export function selectedClips(s:Sequence,ids:string[]):Entry[]{
 if(ids.length<8)return ids.map(id=>findClip(s,id)).filter((x):x is Entry=>!!x)
 let index=selections.get(s)
 if(!index){
   index=new Map()
   for(const track of s.tracks)for(const c of track.clips)index.set(c.id,{track,c})
   selections.set(s,index)
 }
 const result:Entry[]=[]
 for(const id of ids){const row=index.get(id);if(row)result.push(row)}
 return result
}
export function idx(t:Track):Row{
 const hit=rows.get(t)
 if(hit)return hit
 const maxEnds:number[]=[]
 let e=0
 for(const c of t.clips){e=Math.max(end(c),e);maxEnds.push(e)}
 const row={t,clips:t.clips,maxEnds};rows.set(t,row)
 return row
}
export function first(row:Row,f:number){
 let l=0,r=row.maxEnds.length
 while(l<r){const m=(l+r)>>>1;if(row.maxEnds[m]<=f)l=m+1;else r=m}
 return l
}
export function viewClips(t:Track,lo:number,hi:number){
 const row=idx(t),clips=row.clips
 const list:Clip[]=[]
 for(let i=first(row,lo);i<clips.length&&clips[i].start<=hi;i++)if(end(clips[i])>lo)list.push(clips[i])
 return list
}
export function hitAt(t:Track,f:number,px:number){
 const radius=1.35/px
 const nearby=viewClips(t,f-radius,f+radius)
 let closest:Clip|undefined,distance=radius
 for(const c of nearby){
   const delta=f<c.start?c.start-f:f>=end(c)?f-end(c)+.01:0
   if(delta<=distance){distance=delta;closest=c}
 }
 return closest
}
