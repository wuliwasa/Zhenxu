import {active,assert,end,lengthOf,type Project,type Sequence,type Track,type Asset,type Clip} from './model'
export type Span={lo:number;hi:number}
export type CacheSpan=Span&{key:string;height:number;bytes:number}
export const stride=(s:Sequence)=>Math.max(1,Math.round(s.fps*6))
export function workRange(s:Sequence,selected:string[],frame:number):Span{
 const len=lengthOf(s),window=stride(s)
 if(s.in!=null||s.out!=null){
   const lo=Math.min(s.in||0,len),hi=Math.min(len,s.out??len)
   if(hi>lo)return {lo,hi}
 }
 if(selected.length){
   const ids=new Set(selected),clips=s.tracks.flatMap(t=>t.clips.filter(c=>ids.has(c.id)))
   if(clips.length)return {lo:Math.min(...clips.map(c=>c.start)),hi:Math.max(...clips.map(c=>end(c)))}
 }
 const center=Math.max(0,Math.min(frame,len-1))
 return {lo:Math.max(0,center-window),hi:Math.min(len,center+window*2)}
}
export function partition(s:Sequence,{lo,hi}:Span){
 assert(Number.isInteger(lo)&&Number.isInteger(hi)&&lo>=0&&hi>lo&&hi<=lengthOf(s),'缓存区间不在时间线内')
 const step=stride(s),parts:Span[]=[]
 while(lo<hi){
  const next=Math.min(hi,(Math.floor(lo/step)+1)*step)
  parts.push({lo,hi:next})
  lo=next
 }
 return parts
}
export type Rows={t:Track;ends:number[]}[]
export function rowIndex(seq:Sequence):Rows{
 return seq.tracks.filter(t=>t.type!=='audio').map(t=>{
   if(t.clips.some((c,i)=>!!i&&c.start<t.clips[i-1].start))t={...t,clips:[...t.clips].sort((a,b)=>a.start-b.start)}
   let m=0
   return {t,ends:t.clips.map(c=>m=Math.max(m,end(c)))}
 })
}
export function intersect(row:Rows[number],lo:number,hi:number){
 const {t,ends}=row
 let i=0,r=ends.length
 while(i<r){const mid=(i+r)>>>1;if(ends[mid]<=lo)i=mid+1;else r=mid}
 const hits:Clip[]=[]
 for(;i<t.clips.length&&t.clips[i].start<hi;i++){
   const c=t.clips[i]
   if(!c.hidden&&end(c)>lo)hits.push(c)
 }
 return hits
}
/** Only visual inputs participate. Source time, derived frames, mattes, control curves and captions stay in the key. */
export function picture(c:Clip){
 const {name,locked,color,note,group,muted,db,denoise,voice,audioIn,audioOut,audioOnly,keys,...visual}=c
 return {...visual,keys:keys.map(({db,...k})=>k)}
}
function published(a:Asset):Asset{
 const {art,compound,stem,layer,portrait,warp,sequenceInfo,selects,figure,...source}=a
 return source
}
export function visualRange(p:Project){
 const s=active(p)
 const rows=rowIndex(s)
 const byId=new Map(p.media.map(a=>[a.id,a]))
 const masks=new Set(rows.map(r=>r.t.matte?.source))
 return ({lo,hi}:Span)=>{
   const used=new Map<string,Asset>()
   const tracks:Track[]=[]
   const renderFields=[]
   let limit=lo,hasContent=false
   for(const row of rows){
     const t=row.t
     const clips=t.hidden&&!masks.has(t.id)?[]:intersect(row,lo,hi)
     for(const c of clips){
       if(c.asset&&!used.has(c.asset)){
         const a=byId.get(c.asset)
         if(!a||a.offline||a.changed)return
         used.set(c.asset,published(a))
       }
       if(!t.hidden){
         hasContent=true
         limit=Math.max(limit,end(c))
       }
     }
     tracks.push({...t,clips,muted:true,dialogue:undefined,spatial:undefined,rack:undefined,mix:undefined,automation:undefined})
     if(clips.length||masks.has(t.id))renderFields.push([t.type,t.id,t.hidden,t.matte,clips.map(picture)])
   }
   if(!hasContent)return
   const media=Array.from(used.values())
   const tokens=media.map(a=>[a.id,a.hash,a.w,a.h,a.fps,a.duration,a.alpha,a.vfr,a.tick,a.colorSpace,a.transfer,a.primaries,a.range,a.hdr])
   const seq={...s,tracks,marks:[],in:undefined,out:undefined}
   const subset:Project={...p,media,board:undefined,brief:undefined,sequences:[seq]}
   return {p:subset,limit:Math.min(hi,limit),tokens,renderFields}
 }
}
/** Highest resolution at each frame, followed by the longer cached span. */
export function bestRanges<T extends CacheSpan>(parts:T[],quality:number){
 const ordered=parts.filter(x=>x.height>=quality).sort((a,b)=>a.lo-b.lo||b.hi-a.hi)
 type Segment={span:T;lo:number;hi:number}
 const result:Segment[]=[]
 const points=Array.from(new Set(ordered.flatMap(x=>[x.lo,x.hi]))).sort((a,b)=>a-b)
 let i=0,active:T[]=[]
 for(const [k,lo] of points.entries()){
    if(k+1===points.length)break
    const hi=points[k+1]
    active=active.filter(x=>x.hi>lo)
    while(i<ordered.length&&ordered[i].lo<=lo)active.push(ordered[i++])
    let first:T|undefined
    for(const x of active)if(!first||x.height>first.height||x.height===first.height&&x.hi>first.hi)first=x
    if(!first)continue
    const last=result.at(-1)
    if(last&&last.span===first&&last.hi===lo)last.hi=hi
    else result.push({span:first,lo,hi})
 }
 return result
}
