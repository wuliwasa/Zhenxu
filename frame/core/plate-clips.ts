
import {type Project,type Sequence,mediaBy,type Asset,assert,end} from './model'
import {type World,key3d,checkWorld} from './world'
import {gallery,gridMode} from './plate-kit'
import {plateReady} from './plates'

export type ScreenCut={a:Asset;first:number;last:number;start:number;speed:number;still:boolean}
export type PlateReel={items:ScreenCut[];at:number;len:number;layout:number}
/** Read source time, not the rendered timeline. This keeps a shot trim
 * non-destructive and preserves independently editable original audio. */
export function plateReel(p:Project,s:Sequence,ids:Set<string>,layout?:number):PlateReel{
 const clips=s.tracks.flatMap(t=>t.clips.filter(c=>ids.has(c.id)&&c.type==='video'&&!c.adjustment))
   .sort((a,b)=>a.start-b.start)
 assert(clips.length&&clips.length<=8,'请在时间线上选中 1 至 8 段视频或图片。')
 const at=clips[0].start,last=Math.max(...clips.map(end)),len=last-at
 assert(len<=18000,'画屏从首镜起点到末镜终点最多 18,000 帧，请缩小选择范围。')
 const items=clips.map(c=>{
   const a=mediaBy(p,c.asset)
   assert(plateReady(a),'「'+c.name+'」不支持转成画屏，请选择在线的原始视频、照片或透明图层。')
   const moving=a.kind==='video'&&!c.freeze
   assert(!moving||c.speed>=.1&&c.speed<=8,'画屏支持 0.1 至 8 倍速，请调整片段速度。')
   return {a,first:c.start-at,last:end(c)-at-1,start:a.kind==='image'?0:c.offset,speed:moving?c.speed:1,still:!moving}
 })
 const overlap=items.some((v,i)=>i>0&&v.first<=items[i-1].last)
 return {at,len,items,layout:layout??(items.length===1?0:overlap?3:2)}
}
export function fromReel(d:World,src:PlateReel,layout=src.layout){
 const {items,len}=src
 assert(d.frames===len,'按片段时间建立画屏时沿用原时长。')
 const slots=items.map(v=>v.a)
 // Overlapping clips keep their relative track order. Disjoint clips
 // follow their own cuts even when the preset usually divides time evenly.
 const timeline=gallery(d,slots,layout)
 if(!gridMode(layout)&&slots.length>1){
    timeline.nodes=slots.map(a=>gallery(d,[a],layout).nodes[0])
    if(slots.length>=3)for(const q of timeline.nodes)q.plate!.quality=slots.length<6?1280:720
 }
 for(const [i,q] of timeline.nodes.entries()){
    const {first,last,start,speed,still}=items[i]
    const map=(f:number)=>first+Math.round(Math.max(0,Math.min(1,(f-q.first)/Math.max(1,q.last-q.first)))*(last-first))
    const keys=q.keys
    q.keys=[]
    for(const k of keys)q.keys=key3d(q.keys,{...k,f:map(k.f)})
    q.first=first;q.last=last
    Object.assign(q.plate!,{start,speed,play:still?'still':'hold'})
 }
 checkWorld(timeline)
 return timeline
}
